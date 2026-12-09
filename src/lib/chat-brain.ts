import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { chatMessages, chatNotes, members, taskAssignees, tasks } from "@/db/schema";
import { zonedNow } from "./time";

type ChatMessage = typeof chatMessages.$inferSelect;

/**
 * What Chitti remembers from the team chat. It never writes there. It reads every line the
 * way it reads a WhatsApp check in: a blocker is a blocker, "done" is a claim about the
 * board, a question for the owner is something waiting on him, and the rest is progress.
 * Each thing worth remembering is tied to the person who said it and, when the words match
 * a task, to that task, so the owner sees it where he already looks: the chat page, the
 * home page and the evening read.
 */

export type ChatSignalKind = "blocker" | "done" | "question" | "progress";
export type ChatSignal = { kind: ChatSignalKind; text: string; taskId: number | null };

export type ChatNoteView = {
  id: number;
  kind: ChatSignalKind;
  text: string;
  taskId: number | null;
  taskTitle: string | null;
  memberName: string;
  createdAt: string;
};

const NOT_BLOCKED = /\b(not|no longer|isn'?t|aren'?t|is not) (blocked|stuck|held up)\b/i;
const BLOCKER =
  /\b(blocked|stuck|held up|holding (me|us)|waiting (on|for)|can'?t (access|log ?in|open|upload|connect|reach|get)|cannot (access|log ?in|open|upload|connect|reach|get)|not working|no access|doesn'?t work|does not work|need (help|a hand|access|approval|a decision|your call))\b/i;
const DONE = /\b(done|finished|completed|shipped|delivered|closed|went live|is live|live now|is ready|are ready|wrapped up)\b/i;
/** "Almost done" is progress, not a claim that the board can be closed. */
const NOT_DONE = /\b(almost|nearly|not|half|mostly|partly|being|getting|to be) (done|finished|ready)\b/i;
const PROGRESS =
  /\b(working on|started|starting|continuing|almost|nearly|half ?way|on track|in progress|currently|next up|wrapping up|will finish|by (tomorrow|tonight|this evening|end of day|evening))\b/i;
/** How a teammate addresses the owner in this part of the world, plus his own name. */
const BOSS_WORDS = /^(?:hi |hey |hello |dear |assalamu alaikum |salam )?@?(boss|sir|vaia|bai|bhai|bhaiya|bro)\b/i;

/** The words that carry meaning when matching a line against task titles. */
const STOP = new Set(
  "the and for with this that have has been was were are but not you your from will can could would should get got its into out all any one two our his her them they what when where which today tomorrow working started finished done blocked stuck need needs waiting help please thanks thank let lets going make made just like about over under after before then than there here very much more most also only ever never still already yet again away back down up off".split(
    " ",
  ),
);

export function readChatSignal(text: string, ownerName: string): Omit<ChatSignal, "taskId"> | null {
  const t = text.trim();
  if (!t || t.length > 600) return null;
  const owner = ownerName.trim().split(/\s+/)[0];
  const addressesOwner = Boolean(owner && (t.toLowerCase().includes(`@${owner.toLowerCase()}`) || new RegExp(`^@?${owner}\\b`, "i").test(t))) || BOSS_WORDS.test(t);
  const asks = /\?\s*$/.test(t) || (t.includes("?") && t.length < 200);
  if (NOT_BLOCKED.test(t)) return { kind: "progress", text: t };
  if (BLOCKER.test(t)) return { kind: "blocker", text: t };
  if (asks || addressesOwner) return { kind: "question", text: t };
  if (DONE.test(t) && !NOT_DONE.test(t)) return { kind: "done", text: t };
  if (PROGRESS.test(t)) return { kind: "progress", text: t };
  return null;
}

const wordsOf = (t: string) =>
  t
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));

/**
 * The task a line is about: the open task whose title shares the most words with it.
 * When nothing matches and the person has exactly one open task, that is what they mean.
 */
export async function matchTask(text: string, memberId: number | null): Promise<{ id: number; title: string } | null> {
  await ensureDb();
  const open = await db.select({ id: tasks.id, title: tasks.title, assigneeId: tasks.assigneeId }).from(tasks).where(ne(tasks.status, "done"));
  if (!open.length) return null;
  const words = [...new Set(wordsOf(text))];
  let best: { id: number; title: string; score: number } | null = null;
  for (const t of open) {
    const title = t.title.toLowerCase();
    const hits = words.filter((w) => title.includes(w));
    const strong = hits.some((w) => w.length >= 4);
    const score = hits.length + (strong ? 1 : 0);
    if ((score >= 2 || (score >= 1 && strong)) && (!best || score > best.score)) best = { id: t.id, title: t.title, score };
  }
  if (best) return { id: best.id, title: best.title };
  if (memberId) {
    const mine = await db.select({ taskId: taskAssignees.taskId }).from(taskAssignees).where(eq(taskAssignees.memberId, memberId));
    const mineIds = new Set(mine.map((r) => r.taskId));
    const own = open.filter((t) => t.assigneeId === memberId || mineIds.has(t.id));
    if (own.length === 1) return { id: own[0].id, title: own[0].title };
  }
  return null;
}

async function remember(row: ChatMessage, ownerName: string): Promise<void> {
  const signal = readChatSignal(row.content, ownerName);
  // The owner speaking is itself an answer: whatever was waiting on him in the chat is no longer waiting.
  if (row.authorKind === "owner") {
    await db.update(chatNotes).set({ status: "resolved", updatedAt: new Date() }).where(and(eq(chatNotes.status, "open"), eq(chatNotes.kind, "question")));
    return;
  }
  if (!signal || !row.memberId) return;
  const memberId = row.memberId;
  const task = await matchTask(row.content, memberId);
  const now = new Date();
  if (signal.kind === "done") {
    // A claim that the work is finished clears the blocker or progress it replaces.
    if (task) {
      await db
        .update(chatNotes)
        .set({ status: "resolved", updatedAt: now })
        .where(and(eq(chatNotes.status, "open"), eq(chatNotes.memberId, memberId), eq(chatNotes.taskId, task.id), inArray(chatNotes.kind, ["blocker", "progress"])));
    }
    await db.insert(chatNotes).values({ messageId: row.id, memberId, kind: "done", text: signal.text, taskId: task?.id ?? null });
    return;
  }
  if (signal.kind === "blocker" || signal.kind === "progress") {
    // One live note per person, kind and task: a second line updates the first instead of piling up.
    const same = and(
      eq(chatNotes.status, "open"),
      eq(chatNotes.memberId, memberId),
      eq(chatNotes.kind, signal.kind),
      task ? eq(chatNotes.taskId, task.id) : sql`${chatNotes.taskId} is null`,
    );
    const [existing] = await db.select({ id: chatNotes.id }).from(chatNotes).where(same).limit(1);
    if (existing) {
      await db.update(chatNotes).set({ messageId: row.id, text: signal.text, updatedAt: now }).where(eq(chatNotes.id, existing.id));
      return;
    }
  }
  await db.insert(chatNotes).values({ messageId: row.id, memberId, kind: signal.kind, text: signal.text, taskId: task?.id ?? null });
}

/** Read one message into the brain. Never throws into the caller's request; a missed note beats a lost message. */
export async function rememberChatMessage(row: ChatMessage, ownerName: string): Promise<void> {
  try {
    await remember(row, ownerName);
  } catch (err) {
    console.error("[chitti] chat memory failed:", err instanceof Error ? err.message : err);
  }
}

/** The task was marked done on the board, so claims that it was done are no longer news. */
export async function resolveChatNotesForTask(taskId: number): Promise<void> {
  await ensureDb();
  await db.update(chatNotes).set({ status: "resolved", updatedAt: new Date() }).where(and(eq(chatNotes.status, "open"), eq(chatNotes.taskId, taskId)));
}

/** The line was withdrawn, so whatever Chitti noticed in it is withdrawn too. */
export async function dismissNotesForMessage(messageId: number): Promise<void> {
  await db.update(chatNotes).set({ status: "dismissed", updatedAt: new Date() }).where(and(eq(chatNotes.messageId, messageId), eq(chatNotes.status, "open")));
}

export async function dismissChatNote(id: number): Promise<void> {
  await ensureDb();
  await db.update(chatNotes).set({ status: "dismissed", updatedAt: new Date() }).where(eq(chatNotes.id, id));
}

/** Open notes, newest first, with the names the owner needs to act on them. */
export async function openChatNotes(limit = 40): Promise<ChatNoteView[]> {
  await ensureDb();
  const rows = await db
    .select({ note: chatNotes, memberName: members.name, taskTitle: tasks.title })
    .from(chatNotes)
    .leftJoin(members, eq(members.id, chatNotes.memberId))
    .leftJoin(tasks, eq(tasks.id, chatNotes.taskId))
    .where(eq(chatNotes.status, "open"))
    .orderBy(desc(chatNotes.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.note.id,
    kind: r.note.kind as ChatSignalKind,
    text: r.note.text,
    taskId: r.note.taskId,
    taskTitle: r.taskTitle,
    memberName: r.memberName ?? "Someone",
    createdAt: r.note.createdAt.toISOString(),
  }));
}

/** What was noticed today (the owner's today), for the home page and the evening read. */
export async function chatSignalsForDay(date: string, timezone: string): Promise<ChatNoteView[]> {
  const open = await openChatNotes(200);
  return open.filter((n) => zonedNow(timezone, new Date(n.createdAt)).date === date);
}

