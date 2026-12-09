import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { callInvites, members, type Member } from "@/db/schema";
import { firstName, logActivity, sendToMember } from "./data";
import { ensurePortalToken, portalCallRoom } from "./portal";
import { getSettings } from "./settings";

/** An invitation is good for the rest of the day; after that ask again. */
export const INVITE_TTL_MS = 12 * 60 * 60_000;

export type CallInviteView = {
  token: string;
  memberName: string;
  owner: string;
  room: string;
  expired: boolean;
};

export async function createCallInvite(opts: {
  member: Member;
  baseUrl?: string;
}): Promise<{ url: string; room: string; delivered: boolean; error?: string }> {
  await ensureDb();
  const s = await getSettings();
  const portalToken = await ensurePortalToken(opts.member.id);
  const room = portalCallRoom(portalToken ?? String(opts.member.id));
  const token = crypto.randomBytes(16).toString("base64url");
  await db.insert(callInvites).values({
    token,
    memberId: opts.member.id,
    expiresAt: new Date(Date.now() + INVITE_TTL_MS),
  });

  const base = (opts.baseUrl || s.publicUrl || process.env.APP_URL || "").replace(/\/+$/, "");
  const url = `${base}/j/${token}`;
  const owner = s.ownerName || s.companyName || "Your manager";
  const text = [
    `Hi ${firstName(opts.member.name)}, ${owner} is calling you now.`,
    "Tap this link to join. It opens in your browser and switches the camera on with one tap.",
    `Join the call:\n${url}`,
    "If it says waiting, keep the page open. The room connects as soon as both of you are in.",
  ].join("\n\n");

  const msg = await sendToMember(opts.member, text, "manual", { call: url }).catch((err) => {
    console.error("[chitti] call invite failed to send:", err instanceof Error ? err.message : err);
    return null;
  });
  await logActivity("call", `Invited ${opts.member.name} to a video call`);

  return {
    url,
    room,
    delivered: msg?.delivery === "sent" || msg?.delivery === "simulated",
    error: msg ? undefined : "The WhatsApp message could not be sent",
  };
}

export async function loadCallInvite(token: string): Promise<CallInviteView | null> {
  await ensureDb();
  const [row] = await db.select().from(callInvites).where(eq(callInvites.token, token)).limit(1);
  if (!row || !row.memberId) return null;
  const [member] = await db.select().from(members).where(eq(members.id, row.memberId)).limit(1);
  if (!member) return null;
  const s = await getSettings();
  const portalToken = await ensurePortalToken(member.id);
  const expired = row.expiresAt ? row.expiresAt.getTime() < Date.now() : false;
  if (!expired && !row.openedAt) {
    await db.update(callInvites).set({ openedAt: new Date() }).where(eq(callInvites.id, row.id));
  }
  return {
    token: row.token,
    memberName: firstName(member.name),
    owner: s.ownerName || s.companyName || "Your manager",
    room: portalCallRoom(portalToken ?? String(member.id)),
    expired,
  };
}

/** The most recent unexpired invite for a teammate, so a reload still shows the same link. */
export async function latestInviteToken(memberId: number): Promise<string | null> {
  await ensureDb();
  const rows = await db.select().from(callInvites).where(eq(callInvites.memberId, memberId)).limit(20);
  const now = Date.now();
  const valid = rows
    .filter((r) => !r.expiresAt || r.expiresAt.getTime() > now)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return valid?.token ?? null;
}
