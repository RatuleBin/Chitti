import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { and, desc, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { chatMessages, chatReactions, members, type Member } from "@/db/schema";
import { dismissNotesForMessage, dismissChatNote, dismissAllChatNotes, openChatNotes, rememberChatMessage, type ChatNoteView } from "./chat-brain";
import { jobTitleOf } from "./job-title";
import { getSettings } from "./settings";
import { zonedNow } from "./time";

/**
 * The team chat: one conversation for the whole agency, open on the dashboard and in every
 * teammate's portal. Chitti is not a speaker here. It reads every line (see chat-brain.ts)
 * and remembers what matters, and it carries out what people do to their own messages:
 * reply, edit, delete, react, attach a photo; the owner can pin one line for everyone.
 */

export type ChatMessage = typeof chatMessages.$inferSelect;
export type ChatAuthor = "member" | "owner" | "chitti";
export type ChatRoster = { id: number | null; kind: ChatAuthor; name: string; role: string; avatar: string | null };
export type ChatActor = { kind: "owner"; name: string } | { kind: "member"; id: number; name: string; role: string };
export type ChatReactionKind = "thumbs_up" | "heart" | "laugh" | "check";
export const CHAT_REACTIONS: ChatReactionKind[] = ["thumbs_up", "heart", "laugh", "check"];

export type ChatReaction = { kind: ChatReactionKind; count: number; mine: boolean };
export type ChatMessageView = {
  id: number;
  authorKind: ChatAuthor;
  memberId: number | null;
  name: string;
  role: string;
  content: string;
  kind: "chat" | "note";
  createdAt: string;
  replyTo: { id: number; name: string; content: string; hasImage: boolean } | null;
  hasImage: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  pinnedAt: string | null;
  reactions: ChatReaction[];
};

const MAX_CONTENT = 2000;
/** How long after writing someone may edit their own line. */
export const EDIT_WINDOW_MS = 15 * 60_000;
/** Photos are resized in the browser; this is the ceiling for what arrives. */
const MAX_IMAGE_CHARS = 4_000_000;
const CHAT_IMAGE_DIR = path.join(process.cwd(), "data", "chat");

/** The text of a message, trimmed and checked; null when it is too long or (without a photo) empty. */
export function validChatText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\r\n/g, "\n").trim();
  if (text.length > MAX_CONTENT) return null;
  return text;
}

const actorKey = (actor: ChatActor) => (actor.kind === "owner" ? "owner" : `m:${actor.id}`);

export async function chatRoster(s: { ownerName: string }): Promise<ChatRoster[]> {
  await ensureDb();
  const team = await db
    .select({ id: members.id, name: members.name, role: members.role, department: members.department, avatar: members.avatar })
    .from(members)
    .where(eq(members.active, true))
    .orderBy(members.name);
  return [
    { id: null, kind: "owner", name: s.ownerName.trim() || "Owner", role: "Owner", avatar: null },
    ...team.map((m) => ({ id: m.id, kind: "member" as const, name: m.name, role: jobTitleOf(m), avatar: m.avatar })),
  ];
}

/** The latest lines, or only the ones after `sinceId` (what the open chat polls for). */
export async function listChat(sinceId = 0, limit = 200): Promise<ChatMessage[]> {
  await ensureDb();
  const rows = await db
    .select()
    .from(chatMessages)
    .where(sinceId > 0 ? gt(chatMessages.id, sinceId) : undefined)
    .orderBy(desc(chatMessages.id))
    .limit(Math.min(Math.max(limit, 1), 500));
  rows.reverse();
  return rows;
}

/** Rows as the browser sees them: replies carry the line they answer, reactions are counted, "mine" is the viewer's. */
export async function chatViews(rows: ChatMessage[], actor: ChatActor): Promise<ChatMessageView[]> {
  if (!rows.length) return [];
  await ensureDb();
  const ids = rows.map((r) => r.id);
  const replyIds = [...new Set(rows.map((r) => r.replyToId).filter((x): x is number => x !== null))];
  const [reactions, replied] = await Promise.all([
    ids.length ? db.select().from(chatReactions).where(inArray(chatReactions.messageId, ids)) : [],
    replyIds.length ? db.select().from(chatMessages).where(inArray(chatMessages.id, replyIds)) : [],
  ]);
  const me = actorKey(actor);
  const byMessage = new Map<number, Map<string, { count: number; mine: boolean }>>();
  for (const r of reactions) {
    const map = byMessage.get(r.messageId) ?? new Map();
    const cur = map.get(r.kind) ?? { count: 0, mine: false };
    map.set(r.kind, { count: cur.count + 1, mine: cur.mine || r.actorKey === me });
    byMessage.set(r.messageId, map);
  }
  const repliedById = new Map(replied.map((r) => [r.id, r]));
  const order = CHAT_REACTIONS;
  return rows.map((r) => {
    const map = byMessage.get(r.id);
    const reactionsFor = [...(map?.keys() ?? [])].sort((a, b) => order.indexOf(a as ChatReactionKind) - order.indexOf(b as ChatReactionKind));
    const q = r.replyToId ? repliedById.get(r.replyToId) : undefined;
    return {
      id: r.id,
      authorKind: r.authorKind,
      memberId: r.memberId,
      name: r.name,
      role: r.role,
      content: r.content,
      kind: r.kind,
      createdAt: r.createdAt.toISOString(),
      replyTo: q ? { id: q.id, name: q.name, content: q.deletedAt ? "" : q.content, hasImage: Boolean(q.imagePath) } : null,
      hasImage: Boolean(r.imagePath),
      editedAt: r.editedAt ? r.editedAt.toISOString() : null,
      deletedAt: r.deletedAt ? r.deletedAt.toISOString() : null,
      pinnedAt: r.pinnedAt ? r.pinnedAt.toISOString() : null,
      reactions: reactionsFor.map((kind) => ({ kind: kind as ChatReactionKind, ...(map?.get(kind) ?? { count: 0, mine: false }) })),
    };
  });
}

const IMAGE_DATA_URL = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/;

/** A photo as the browser sends it (already resized): checked, decoded and written under data/chat. */
export async function saveChatImage(dataUrl: unknown): Promise<string | null> {
  if (typeof dataUrl !== "string" || dataUrl.length > MAX_IMAGE_CHARS) return null;
  const m = IMAGE_DATA_URL.exec(dataUrl);
  if (!m) return null;
  const buf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if (buf.length < 16 || buf.length > 3 * 1024 * 1024) return null;
  const ext = m[1] === "png" ? "png" : m[1] === "webp" ? "webp" : "jpg";
  await fs.mkdir(CHAT_IMAGE_DIR, { recursive: true });
  const name = `${crypto.randomBytes(12).toString("hex")}.${ext}`;
  await fs.writeFile(path.join(CHAT_IMAGE_DIR, name), buf);
  return name;
}

export async function readChatImage(file: string): Promise<{ data: Buffer; mime: string } | null> {
  if (!/^[a-f0-9]{24}\.(jpg|png|webp)$/.test(file)) return null;
  try {
    const data = await fs.readFile(path.join(CHAT_IMAGE_DIR, file));
    const mime = file.endsWith("png") ? "image/png" : file.endsWith("webp") ? "image/webp" : "image/jpeg";
    return { data, mime };
  } catch {
    return null;
  }
}

export async function postChatMessage(input: { actor: ChatActor; text: string; replyToId?: number | null; image?: string | null }): Promise<ChatMessage> {
  await ensureDb();
  const s = await getSettings();
  let replyToId: number | null = null;
  if (input.replyToId) {
    const [q] = await db.select({ id: chatMessages.id }).from(chatMessages).where(eq(chatMessages.id, input.replyToId)).limit(1);
    replyToId = q ? q.id : null;
  }
  const [row] = await db
    .insert(chatMessages)
    .values({
      authorKind: input.actor.kind,
      memberId: input.actor.kind === "member" ? input.actor.id : null,
      name: input.actor.name.trim().slice(0, 80),
      role: (input.actor.kind === "owner" ? "Owner" : input.actor.role).trim().slice(0, 60),
      content: input.text.slice(0, MAX_CONTENT),
      kind: "chat",
      replyToId,
      imagePath: input.image ?? null,
    })
    .returning();
  await rememberChatMessage(row, s.ownerName, s.timezone);
  return row;
}

async function messageById(id: number): Promise<ChatMessage | null> {
  const [row] = await db.select().from(chatMessages).where(eq(chatMessages.id, id)).limit(1);
  return row ?? null;
}

/** Who may change a line: the owner anything; a teammate only their own, not yet deleted. */
const owns = (row: ChatMessage, actor: ChatActor) =>
  actor.kind === "owner" || (actor.kind === "member" && row.authorKind === "member" && row.memberId === actor.id);

export async function editChatMessage(id: number, actor: ChatActor, rawText: unknown): Promise<{ error: string; status: number } | { row: ChatMessage }> {
  const row = await messageById(id);
  if (!row || row.deletedAt) return { error: "That message is gone.", status: 404 };
  if (!owns(row, actor)) return { error: "You can only edit your own messages.", status: 403 };
  const text = validChatText(rawText);
  if (!text) return { error: "Type something first.", status: 400 };
  // The owner edits any time; a teammate gets a quarter of an hour, like every chat app.
  if (actor.kind === "member" && Date.now() - row.createdAt.getTime() > EDIT_WINDOW_MS) return { error: "Messages can be edited for 15 minutes after sending.", status: 403 };
  const [updated] = await db.update(chatMessages).set({ content: text, editedAt: new Date() }).where(eq(chatMessages.id, id)).returning();
  const s = await getSettings();
  await rememberChatMessage(updated, s.ownerName, s.timezone);
  return { row: updated };
}

export async function deleteChatMessage(id: number, actor: ChatActor): Promise<{ error: string; status: number } | { ok: true }> {
  const row = await messageById(id);
  if (!row || row.deletedAt) return { error: "That message is already gone.", status: 404 };
  if (!owns(row, actor)) return { error: "You can only delete your own messages.", status: 403 };
  await db.update(chatMessages).set({ deletedAt: new Date(), content: "", imagePath: null, pinnedAt: null }).where(eq(chatMessages.id, id));
  await db.delete(chatReactions).where(eq(chatReactions.messageId, id));
  await dismissNotesForMessage(id);
  if (row.imagePath) await fs.rm(path.join(CHAT_IMAGE_DIR, row.imagePath), { force: true }).catch(() => null);
  return { ok: true };
}

export async function setChatReaction(id: number, actor: ChatActor, kind: unknown, on: boolean): Promise<{ error: string; status: number } | { ok: true }> {
  if (!CHAT_REACTIONS.includes(kind as ChatReactionKind)) return { error: "Unknown reaction.", status: 400 };
  const row = await messageById(id);
  if (!row || row.deletedAt) return { error: "That message is gone.", status: 404 };
  const key = actorKey(actor);
  if (on) {
    await db.insert(chatReactions).values({ messageId: id, actorKey: key, kind: kind as ChatReactionKind }).onConflictDoNothing();
  } else {
    await db.delete(chatReactions).where(and(eq(chatReactions.messageId, id), eq(chatReactions.actorKey, key), eq(chatReactions.kind, kind as string)));
  }
  return { ok: true };
}

/** One pinned line for the whole team; pinning a new one replaces the old. */
export async function pinChatMessage(id: number, on: boolean): Promise<{ error: string; status: number } | { ok: true }> {
  const row = await messageById(id);
  if (!row || row.deletedAt) return { error: "That message is gone.", status: 404 };
  await db.update(chatMessages).set({ pinnedAt: null }).where(isNotNull(chatMessages.pinnedAt));
  if (on) await db.update(chatMessages).set({ pinnedAt: new Date() }).where(eq(chatMessages.id, id));
  return { ok: true };
}

export async function dismissChatNotice(id: number | "all") {
  if (id === "all") await dismissAllChatNotes();
  else await dismissChatNote(id);
}

/** What Chitti still remembers from the chat, for the owner's "noticed" list. */
export async function openNotices(): Promise<ChatNoteView[]> {
  const s = await getSettings();
  return openChatNotes(zonedNow(s.timezone).date);
}

/** The owner's viewer record for the chat page and API. */
export const ownerActor = (s: { ownerName: string }): ChatActor => ({ kind: "owner", name: s.ownerName.trim() || "Owner" });
export type MemberActor = Extract<ChatActor, { kind: "member" }>;
export const memberActor = (m: Member): MemberActor => ({ kind: "member", id: m.id, name: m.name, role: jobTitleOf(m) });

/** The one place that decides what a change to a message means, for the dashboard and the portal alike. */
export async function applyChatAction(
  id: number,
  actor: ChatActor,
  body: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const action = typeof body.action === "string" ? body.action : "";
  const fail = (r: { error: string; status: number }) => ({ status: r.status, body: { error: r.error } as Record<string, unknown> });
  const fresh = async () => {
    const row = await messageById(id);
    return { status: 200, body: { message: row ? (await chatViews([row], actor))[0] : null } as Record<string, unknown> };
  };
  if (action === "edit") {
    const r = await editChatMessage(id, actor, body.text);
    return "error" in r ? fail(r) : { status: 200, body: { message: (await chatViews([r.row], actor))[0] } };
  }
  if (action === "delete") {
    const r = await deleteChatMessage(id, actor);
    if ("error" in r) return fail(r);
    return { status: 200, body: { ok: true, message: { id, deletedAt: new Date().toISOString(), content: "", hasImage: false, reactions: [], pinnedAt: null } } };
  }
  if (action === "react") {
    const r = await setChatReaction(id, actor, body.kind, body.on !== false);
    return "error" in r ? fail(r) : await fresh();
  }
  if (action === "pin" || action === "unpin") {
    if (actor.kind !== "owner") return { status: 403, body: { error: "Only the owner can pin a message." } };
    const r = await pinChatMessage(id, action === "pin");
    if ("error" in r) return fail(r);
    return { status: 200, body: { ok: true, message: await fresh().then((f) => f.body.message), pinnedId: action === "pin" ? id : null } };
  }
  return { status: 400, body: { error: "Unknown action." } };
}
