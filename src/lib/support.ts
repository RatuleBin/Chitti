import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members, supportSessions, type Member, type SupportSession } from "@/db/schema";
import { firstName, logActivity, sendToMember, sendToOwner } from "./data";
import { getSettings } from "./settings";

/**
 * Remote support works the way AnyDesk does, with RustDesk as the thing that actually moves
 * the mouse: Chitti only brokers it. The owner asks for a PC, the teammate gets a WhatsApp
 * link, and the page asks for the ID + password RustDesk already shows them. The owner then
 * connects from the RustDesk app and has full control — no screen sharing, no browser limits.
 */

/** A request is only worth honouring while the person is still sitting at the PC. */
export const SUPPORT_TTL_MS = 2 * 60 * 60_000;

export const RUSTDESK_DOWNLOAD = "https://rustdesk.com/download";

function token(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export type SupportStatus = "pending" | "opened" | "ready" | "ended" | "expired";

/** Stored status plus the clock: an untouched request quietly stops being valid. */
export function effectiveStatus(s: Pick<SupportSession, "status" | "createdAt" | "readyAt" | "endedAt">): SupportStatus {
  if (s.status === "ended") return "ended";
  const anchor = s.readyAt ?? s.createdAt;
  if (anchor && Date.now() - new Date(anchor).getTime() > SUPPORT_TTL_MS) return "expired";
  if (s.status === "ready") return "ready";
  if (s.status === "opened") return "opened";
  return "pending";
}

export function supportLink(t: string, baseUrl?: string): string {
  const base = (baseUrl || process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  return `${base}/s/${t}`;
}

const STATUS_COPY: Record<SupportStatus, string> = {
  pending: "Waiting for them to open the link",
  opened: "Link opened, waiting for the ID",
  ready: "Ready — connect now",
  ended: "Finished",
  expired: "Expired (nobody answered)",
};

export const supportStatusLabel = (s: SupportStatus) => STATUS_COPY[s];

export async function createSupportRequest(opts: {
  member: Member;
  note?: string;
  baseUrl?: string;
}): Promise<{ session: SupportSession; url: string; delivered: boolean; error?: string }> {
  await ensureDb();
  const s = await getSettings();
  const owner = s.ownerName || s.companyName || "Your manager";
  const note = (opts.note ?? "").trim().slice(0, 200);
  const t = token();
  const [row] = await db
    .insert(supportSessions)
    .values({
      token: t,
      memberId: opts.member.id,
      memberName: opts.member.name,
      phone: opts.member.phone,
      note,
    })
    .returning();

  const url = supportLink(t, opts.baseUrl || s.publicUrl || "");
  const text = [
    `Hi ${firstName(opts.member.name)}, ${owner} needs to look at your computer${note ? ` for ${note}` : ""}.`,
    "Tap this link and follow the two steps: it takes a minute.",
    url,
    "You stay in control — nothing is shared until you send the code.",
  ].join("\n\n");

  const msg = await sendToMember(opts.member, text, "manual", { support: url }).catch((err) => {
    console.error("[chitti] support link failed to send:", err instanceof Error ? err.message : err);
    return null;
  });

  await logActivity("support", `Asked ${opts.member.name} for remote access${note ? ` (${note})` : ""}`);
  return {
    session: row,
    url,
    delivered: msg?.delivery === "sent" || msg?.delivery === "simulated",
    error: msg ? undefined : "Couldn't send the WhatsApp message",
  };
}

export async function markSupportOpened(t: string): Promise<void> {
  await ensureDb();
  const [row] = await db.select().from(supportSessions).where(eq(supportSessions.token, t)).limit(1);
  if (!row || row.openedAt || row.status !== "pending") return;
  await db
    .update(supportSessions)
    .set({ openedAt: new Date(), status: "opened" })
    .where(eq(supportSessions.id, row.id));
}

export async function submitSupportCode(
  t: string,
  input: { id: string; password: string; permanent?: boolean },
): Promise<{ ok: boolean; error?: string; status?: SupportStatus }> {
  await ensureDb();
  const [row] = await db.select().from(supportSessions).where(eq(supportSessions.token, t)).limit(1);
  if (!row) return { ok: false, error: "This link is not active any more." };
  const status = effectiveStatus(row);
  if (status === "expired") return { ok: false, error: "This request expired. Ask for a new link." };
  if (status === "ended") return { ok: false, error: "This request was already closed." };

  // RustDesk IDs are numeric (9-10 digits); be forgiving about spaces and dashes.
  const id = input.id.replace(/[^\d]/g, "").slice(0, 15);
  const password = input.password.trim().slice(0, 64);
  if (id.length < 6) return { ok: false, error: "That ID looks too short — copy it from RustDesk again." };
  if (password.length < 4) return { ok: false, error: "Add the password RustDesk shows under your ID." };

  const [updated] = await db
    .update(supportSessions)
    .set({
      rustdeskId: id,
      rustdeskPassword: password,
      permanent: input.permanent === true,
      status: "ready",
      readyAt: new Date(),
      openedAt: row.openedAt ?? new Date(),
    })
    .where(eq(supportSessions.id, row.id))
    .returning();

  const s = await getSettings();
  const owner = s.ownerName || s.companyName || "the owner";
  await sendToOwner(
    s,
    [
      `${row.memberName} is ready for remote support${row.note ? ` (${row.note})` : ""}.`,
      `RustDesk ID: ${id}`,
      input.permanent ? `Permanent password: ${password}` : `One-time password: ${password}`,
      "Open RustDesk, paste the ID and connect — you will have full control of that PC.",
    ].join("\n"),
    "manual",
  ).catch((err) => {
    console.error("[chitti] support ready notice failed:", err instanceof Error ? err.message : err);
  });
  await logActivity("support", `${row.memberName} shared their RustDesk ID (${id}) with ${owner}`);
  return { ok: true, status: effectiveStatus(updated) };
}

export async function endSupportRequest(idOrToken: number | string): Promise<boolean> {
  await ensureDb();
  const where =
    typeof idOrToken === "number" ? eq(supportSessions.id, idOrToken) : eq(supportSessions.token, idOrToken);
  const [row] = await db.select().from(supportSessions).where(where).limit(1);
  if (!row) return false;
  if (row.status !== "ended") {
    await db.update(supportSessions).set({ status: "ended", endedAt: new Date() }).where(eq(supportSessions.id, row.id));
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
  rustdeskId: string;
  permanent: boolean;
  download: string;
  expiresAt: string | null;
};

/** What the teammate's page is allowed to know. Never includes a password. */
export async function loadSupportView(t: string): Promise<SupportView | null> {
  await ensureDb();
  const [row] = await db.select().from(supportSessions).where(eq(supportSessions.token, t)).limit(1);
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
    rustdeskId: row.rustdeskId,
    permanent: row.permanent,
    download: RUSTDESK_DOWNLOAD,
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
  rustdeskId: string;
  rustdeskPassword: string;
  permanent: boolean;
  url: string;
  createdAt: string;
  readyAt: string | null;
};

export async function listSupportRequests(limit = 20): Promise<SupportRow[]> {
  await ensureDb();
  const rows = await db
    .select()
    .from(supportSessions)
    .where(inArray(supportSessions.status, ["pending", "opened", "ready", "ended"]))
    .orderBy(desc(supportSessions.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    token: r.token,
    memberId: r.memberId,
    memberName: r.memberName,
    note: r.note,
    status: effectiveStatus(r),
    rustdeskId: r.rustdeskId,
    rustdeskPassword: r.rustdeskPassword,
    permanent: r.permanent,
    url: `/s/${r.token}`,
    createdAt: r.createdAt.toISOString(),
    readyAt: r.readyAt ? r.readyAt.toISOString() : null,
  }));
}

/** Support targets: active teammates who have a phone number Chitti can reach. */
export async function supportTargets() {
  await ensureDb();
  const rows = await db
    .select({ id: members.id, name: members.name, role: members.role, phone: members.phone })
    .from(members)
    .where(and(eq(members.active, true)))
    .orderBy(members.name);
  return rows;
}
