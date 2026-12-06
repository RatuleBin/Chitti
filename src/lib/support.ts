import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members, supportSessions, type Member, type SupportSession } from "@/db/schema";
import { firstName, logActivity, sendToMember, sendToOwner } from "./data";
import { getSettings } from "./settings";
import { roomPresence } from "./callSignaling";

/**
 * Remote support, entirely inside the browser:
 *
 *   1. The owner asks for a teammate's PC from the dashboard.
 *   2. The teammate opens a WhatsApp link and presses one button — the browser offers its own
 *      "share this screen" picker. Nothing is downloaded and nothing is installed.
 *   3. The owner watches live at /support/view/<token>, points at things and sends one-line
 *      notes; the teammate keeps their own mouse and keyboard.
 *
 * The link is single-purpose, expires in two hours and can be closed at any moment.
 */

export const SUPPORT_TTL_MS = 2 * 60 * 60_000;

function token(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export type SupportStatus = "pending" | "opened" | "live" | "ended" | "expired";

/** Stored status plus the clock: an untouched request quietly stops being valid. */
export function effectiveStatus(
  s: Pick<SupportSession, "status" | "createdAt" | "readyAt" | "endedAt" | "token">,
): SupportStatus {
  if (s.status === "ended") return "ended";
  const anchor = s.readyAt ?? s.createdAt;
  if (anchor && Date.now() - new Date(anchor).getTime() > SUPPORT_TTL_MS) return "expired";
  if (s.status === "ready") return "live";
  if (s.status === "opened") return "opened";
  return "pending";
}

export function supportLink(t: string, baseUrl?: string): string {
  const base = (baseUrl || process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  return `${base}/s/${t}`;
}

export const supportStatusLabel = (status: SupportStatus): string =>
  ({
    pending: "Waiting for them",
    opened: "Link opened",
    live: "Live — you are in",
    ended: "Finished",
    expired: "Expired (nobody answered)",
  })[status];

export async function createSupportRequest(opts: {
  member: Member;
  note?: string;
  baseUrl?: string;
}): Promise<{ session: SupportSession; url: string; delivered: boolean; error?: string }> {
  await ensureDb();
  const s = await getSettings();
  const owner = s.ownerName || s.companyName || "Your manager";
  const noteText = (opts.note ?? "").trim().slice(0, 200);
  const t = token();
  const [row] = await db
    .insert(supportSessions)
    .values({
      token: t,
      memberId: opts.member.id,
      memberName: opts.member.name,
      phone: opts.member.phone,
      note: noteText,
    })
    .returning();

  const url = supportLink(t, opts.baseUrl || s.publicUrl || "");
  const text = [
    `Hi ${firstName(opts.member.name)}, ${owner} needs to look at your computer${noteText ? ` for ${noteText}` : ""}.`,
    "Tap this link and press the green button. It opens in your browser — there is nothing to install.",
    url,
    "You can stop it any time by closing the helper window (or pressing Stop on that page).",
  ].join("\n\n");

  const msg = await sendToMember(opts.member, text, "manual", { support: url }).catch((err) => {
    console.error("[chitti] support link failed to send:", err instanceof Error ? err.message : err);
    return null;
  });

  await logActivity("support", `Asked ${opts.member.name} for remote access${noteText ? ` (${noteText})` : ""}`);
  return {
    session: row,
    url,
    delivered: msg?.delivery === "sent" || msg?.delivery === "simulated",
    error: msg ? undefined : "Couldn't send the WhatsApp message",
  };
}

/**
 * Full control, without anything to install: Windows ships Quick Assist.
 *
 * The owner opens Quick Assist on their own PC, takes the 6-digit security code Microsoft
 * generates, and pastes it here. Chitti relays the code plus the four clicks to the teammate on
 * WhatsApp. The code is one-shot and dies after ten minutes, so it is cleared from the row as
 * soon as that window passes.
 */
export const ASSIST_TTL_MS = 10 * 60_000;

export function normaliseAssistCode(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  return digits.length === 6 ? digits : null;
}

export function assistCodeLive(helpCodeAt: Date | string | null): boolean {
  if (!helpCodeAt) return false;
  const at = typeof helpCodeAt === "string" ? new Date(helpCodeAt) : helpCodeAt;
  return Date.now() - at.getTime() < ASSIST_TTL_MS;
}

export async function sendAssistCode(opts: {
  member: Member;
  code: string;
  baseUrl?: string;
}): Promise<{ sessionId: number; delivered: boolean; error?: string; sentAt: string }> {
  await ensureDb();
  const code = normaliseAssistCode(opts.code);
  if (!code) throw new Error("A Quick Assist code is six digits");

  const s = await getSettings();
  const owner = s.ownerName || s.companyName || "Your manager";

  const existing = await db
    .select()
    .from(supportSessions)
    .where(eq(supportSessions.memberId, opts.member.id))
    .orderBy(desc(supportSessions.createdAt))
    .limit(10);
  const open = existing.find((r) => {
    const st = effectiveStatus(r);
    return st !== "ended" && st !== "expired";
  });

  const session =
    open ??
    (
      await db
        .insert(supportSessions)
        .values({
          token: token(),
          memberId: opts.member.id,
          memberName: opts.member.name,
          phone: opts.member.phone,
          note: "Full control (Quick Assist)",
        })
        .returning()
    )[0];

  const sentAt = new Date();
  await db
    .update(supportSessions)
    .set({ helpCode: code, helpCodeAt: sentAt })
    .where(eq(supportSessions.id, session.id));

  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  const text = [
    `Hi ${firstName(opts.member.name)}, ${owner} is taking control of your PC for a few minutes. Four clicks:`,
    `1. On your PC press the Windows key, type Quick Assist, press Enter.`,
    `2. Click "Get assistance", then type this code: ${spaced}`,
    `3. Click "Share screen", then "Allow" (choose full control if it asks).`,
    `4. Leave the window open until ${owner} says it is done.`,
    "The code works once and expires in 10 minutes. Close Quick Assist any time to stop sharing.",
  ].join("\n");

  const msg = await sendToMember(opts.member, text, "manual", { assist: true }).catch((err) => {
    console.error("[chitti] assist code failed to send:", err instanceof Error ? err.message : err);
    return null;
  });
  // The code itself never reaches the activity log.
  await logActivity("support", `Sent ${opts.member.name} a Quick Assist code for full control`);

  return {
    sessionId: session.id,
    delivered: msg?.delivery === "sent" || msg?.delivery === "simulated",
    error: msg ? undefined : "Couldn't send the WhatsApp message",
    sentAt: sentAt.toISOString(),
  };
}

export async function clearAssistCode(memberId: number): Promise<void> {
  await ensureDb();
  await db
    .update(supportSessions)
    .set({ helpCode: "", helpCodeAt: null })
    .where(eq(supportSessions.memberId, memberId));
}

export async function getSupportSession(t: string): Promise<SupportSession | null> {
  await ensureDb();
  const [row] = await db.select().from(supportSessions).where(eq(supportSessions.token, t)).limit(1);
  return row ?? null;
}

export async function markSupportOpened(t: string): Promise<void> {
  const row = await getSupportSession(t);
  if (!row || row.openedAt || row.status !== "pending") return;
  await db.update(supportSessions).set({ openedAt: new Date(), status: "opened" }).where(eq(supportSessions.id, row.id));
}

/** The helper uploaded its first frame: the session is live and the owner gets told once. */
export async function markAgentLive(t: string, agent: { os?: string; host?: string }): Promise<void> {
  const row = await getSupportSession(t);
  if (!row) return;
  const os = (agent.os ?? "").slice(0, 40);
  const host = (agent.host ?? "").slice(0, 80);
  const firstFrame = !row.readyAt || row.status !== "ready";
  await db
    .update(supportSessions)
    .set({
      status: "ready",
      readyAt: row.readyAt ?? new Date(),
      openedAt: row.openedAt ?? new Date(),
      agentOs: os,
      agentHost: host,
    })
    .where(eq(supportSessions.id, row.id));
  if (!firstFrame) return;

  const s = await getSettings();
  const owner = s.ownerName || s.companyName || "the owner";
  await sendToOwner(
    s,
    [
      `${row.memberName}'s screen is live${row.note ? ` (${row.note})` : ""}${os || host ? ` · ${[os, host].filter(Boolean).join(" · ")}` : ""}.`,
      "Open Remote support in the dashboard to watch and control it.",
    ].join("\n"),
    "manual",
  ).catch((err) => {
    console.error("[chitti] support live notice failed:", err instanceof Error ? err.message : err);
  });
  await logActivity("support", `${row.memberName} shared their screen with ${owner}`);
}

export async function endSupportRequest(idOrToken: number | string): Promise<boolean> {
  await ensureDb();
  const where =
    typeof idOrToken === "number" ? eq(supportSessions.id, idOrToken) : eq(supportSessions.token, idOrToken);
  const [row] = await db.select().from(supportSessions).where(where).limit(1);
  if (!row) return false;
  if (row.status !== "ended") {
    await db
      .update(supportSessions)
      .set({ status: "ended", endedAt: new Date(), helpCode: "", helpCodeAt: null })
      .where(eq(supportSessions.id, row.id));
  }
  return true;
}

export type SupportView = {
  token: string;
  name: string;
  owner: string;
  company: string;
  note: string;
  status: SupportStatus;
  live: boolean;
  expiresAt: string | null;
};

/** What the teammate's page is allowed to know. */
export async function loadSupportView(t: string): Promise<SupportView | null> {
  const row = await getSupportSession(t);
  if (!row) return null;
  const s = await getSettings();
  const status = effectiveStatus(row);
  const anchor = row.readyAt ?? row.createdAt;
  return {
    token: row.token,
    name: firstName(row.memberName),
    owner: s.ownerName || "Your manager",
    company: s.companyName || s.assistantName,
    note: row.note,
    status,
    live: roomPresence(`sup-${row.token}`).host && roomPresence(`sup-${row.token}`).viewer,
    expiresAt: anchor ? new Date(new Date(anchor).getTime() + SUPPORT_TTL_MS).toISOString() : null,
  };
}

export type SupportRow = {
  id: number;
  token: string;
  memberId: number | null;
  memberName: string;
  note: string;
  status: SupportStatus;
  live: boolean;
  agentOs: string;
  agentHost: string;
  /** Windows Quick Assist code waiting for them, and when it was sent (it dies after 10 minutes). */
  helpCode: string;
  helpCodeAt: string | null;
  url: string;
  viewerUrl: string;
  createdAt: string;
  readyAt: string | null;
};

export async function listSupportRequests(limit = 20): Promise<SupportRow[]> {
  await ensureDb();
  const rows = await db.select().from(supportSessions).orderBy(desc(supportSessions.createdAt)).limit(limit);
  return rows.map((r) => {
    const status = effectiveStatus(r);
    return {
      id: r.id,
      token: r.token,
      memberId: r.memberId,
      memberName: r.memberName,
      note: r.note,
      status,
      live: roomPresence(`sup-${r.token}`).host,
      agentOs: r.agentOs,
      agentHost: r.agentHost,
      helpCode: r.helpCode,
      helpCodeAt: r.helpCodeAt ? r.helpCodeAt.toISOString() : null,
      url: `/s/${r.token}`,
      viewerUrl: `/support/view/${r.token}`,
      createdAt: r.createdAt.toISOString(),
      readyAt: r.readyAt ? r.readyAt.toISOString() : null,
    };
  });
}

/** Support targets: active teammates who have a phone number Chitti can reach. */
export async function supportTargets() {
  await ensureDb();
  return db
    .select({ id: members.id, name: members.name, role: members.role, phone: members.phone })
    .from(members)
    .where(eq(members.active, true))
    .orderBy(members.name);
}
