import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { chatMessages, chatNotes, clients, members, projects, taskAssignees, tasks, type Settings } from "@/db/schema";
import { addDays, formatDay, weekdayOf, zonedNow } from "./time";
import { sanitizeHumanText } from "./humanize";
import { andList, paragraphs } from "./message-layout";

/**
 * What Chitti remembers from the team chat. It never writes there. It reads every line the
 * way it reads a WhatsApp check in: a blocker is a blocker, "done" is a claim about the
 * board, a question for the owner is something waiting on him, "I'm on leave tomorrow" is
 * a day to plan around, and the rest is progress. Each thing worth remembering is tied to
 * the person who said it and, when the words match a task (by title, project or client),
 * to that task, so the owner sees it where he already looks: the chat page, the team page,
 * the home page, the evening read, and now on WhatsApp when he asks what the team said.
 */

export type ChatSignalKind = "blocker" | "done" | "question" | "progress" | "away";
export type ChatSignal = { kind: ChatSignalKind; text: string; taskId: number | null };

export type ChatNoteView = {
  id: number;
  kind: ChatSignalKind;
  text: string;
  taskId: number | null;
  taskTitle: string | null;
  memberId: number | null;
  memberName: string;
  createdAt: string;
  /** For an away memory: the day it applies to. */
  date: string | null;
};

const NOT_BLOCKED = /\b(not|no longer|isn'?t|aren'?t|is not) (blocked|stuck|held up)\b/i;
const BLOCKER =
  /\b(blocked|stuck|held up|holding (me|us)|waiting (on|for)|can'?t (access|log ?in|open|upload|connect|reach|get)|cannot (access|log ?in|open|upload|connect|reach|get)|not working|no access|doesn'?t work|does not work|need (help|a hand|access|approval|a decision|your call))\b/i;
const AWAY =
  /\b(on leave|day off|days off|off (today|tomorrow|on (sun|mon|tues|wednes|thurs|fri|satur)day|next week)|taking (the |a )?(day|days) off|leave (today|tomorrow|on (sun|mon|tues|wednes|thurs|fri|satur)day|next week)|sick (leave|today)|not feeling well|fever|running late|will be late|coming in late|be late today|late today|doctor'?s? appointment)\b/i;
const DONE = /\b(done|finished|completed|shipped|delivered|closed|went live|is live|live now|is ready|are ready|wrapped up)\b/i;
/** "Almost done" is progress, not a claim that the board can be closed. */
const NOT_DONE = /\b(almost|nearly|not|half|mostly|partly|being|getting|to be) (done|finished|ready)\b/i;
const PROGRESS =
  /\b(working on|started|starting|continuing|almost|nearly|half ?way|on track|in progress|currently|next up|wrapping up|will finish|by (tomorrow|tonight|this evening|end of day|evening))\b/i;
/** How a teammate addresses the owner in this part of the world, plus his own name. */
const BOSS_WORDS = /^(?:hi |hey |hello |dear |assalamu alaikum |salam )?@?(boss|sir|vaia|bai|bhai|bhaiya|bro)\b/i;

/** The words that carry meaning when matching a line against task titles. */
const STOP = new Set(
  "the and for with this that have has been was were are but not you your from will can could would should get got its into out all any one two our his her them they what when where which today tomorrow working started finished done blocked stuck need needs waiting help please thanks thank let lets going make made just like about over under after before then than there here very much more most also only ever never still already yet again away back down up off leave late sick".split(
    " ",
  ),
);

/** "tomorrow", "today", "on friday", "next week" as a date counted from today; null when the day is not named. */
export function awayDay(text: string, today: string): string | null {
  const t = text.toLowerCase();
  if (/\b(tomorrow|day after tomorrow)\b/.test(t)) return addDays(today, /\bday after tomorrow\b/.test(t) ? 2 : 1);
  if (/\b(today|tonight)\b/.test(t)) return today;
  const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  for (let i = 0; i < weekdays.length; i++) {
    const re = new RegExp(`\\b(on |next )?${weekdays[i]}\\b`, "i");
    if (re.test(t)) {
      // "I was off last Friday" is history, not a day to plan around.
      if (new RegExp(`\\b(last|this past)\\b[^.!?]{0,12}\\b${weekdays[i]}\\b`).test(t)) return null;
      return addDays(today, (i - weekdayOf(today) + 7) % 7);
    }
  }
  if (/\bnext week\b/.test(t)) {
    const toMonday = (8 - weekdayOf(today)) % 7;
    return addDays(today, toMonday || 7);
  }
  return null;
}

/** Whether a line is spoken to the owner: by name, or with the words people here use for him. */
const addressesOwner = (t: string, ownerName: string) => {
  const owner = ownerName.trim().split(/\s+/)[0];
  return Boolean(owner && (t.toLowerCase().includes(`@${owner.toLowerCase()}`) || new RegExp(`^@?${owner}\\b`, "i").test(t))) || BOSS_WORDS.test(t);
};

export function readChatSignal(text: string, ownerName: string): Omit<ChatSignal, "taskId"> | null {
  const t = text.trim();
  if (!t || t.length > 600) return null;
  const addressesTheOwner = addressesOwner(t, ownerName);
  const asks = /\?\s*$/.test(t) || (t.includes("?") && t.length < 200);
  if (NOT_BLOCKED.test(t)) return { kind: "progress", text: t };
  if (BLOCKER.test(t)) return { kind: "blocker", text: t };
  // "Can I take Friday off?" is a question for the owner; "I am off on Friday" is a fact to plan around.
  if (asks || addressesTheOwner) return { kind: "question", text: t };
  if (AWAY.test(t)) return { kind: "away", text: t };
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
 * The task a line is about: the open task whose title, project or client shares the most
 * words with it. When nothing matches and the person has exactly one open task, that is
 * what they mean.
 */
export async function matchTask(text: string, memberId: number | null): Promise<{ id: number; title: string } | null> {
  await ensureDb();
  const open = await db
    .select({ id: tasks.id, title: tasks.title, assigneeId: tasks.assigneeId, project: projects.name, client: clients.name })
    .from(tasks)
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(clients, eq(clients.id, tasks.clientId))
    .where(ne(tasks.status, "done"));
  if (!open.length) return null;
  const words = [...new Set(wordsOf(text))];
  let best: { id: number; title: string; score: number } | null = null;
  for (const t of open) {
    // The title counts fully; the project and client names only help when the title is vague.
    const haystack = `${t.title} ${t.project ?? ""} ${t.client ?? ""}`.toLowerCase();
    const title = t.title.toLowerCase();
    const hits = words.filter((w) => haystack.includes(w));
    const strong = hits.some((w) => w.length >= 4);
    const inTitle = words.filter((w) => title.includes(w)).length;
    const score = hits.length + inTitle + (strong ? 1 : 0);
    if ((score >= 3 || (score >= 2 && inTitle >= 1)) && (!best || score > best.score)) best = { id: t.id, title: t.title, score };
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

type ChatMessage = typeof chatMessages.$inferSelect;

async function remember(row: ChatMessage, ownerName: string, today: string): Promise<void> {
  const signal = readChatSignal(row.content, ownerName);
  // The owner speaking is itself an answer: whatever was waiting on him in the chat is no longer waiting.
  if (row.authorKind === "owner") {
    await db.update(chatNotes).set({ status: "resolved", updatedAt: new Date() }).where(and(eq(chatNotes.status, "open"), eq(chatNotes.kind, "question")));
    return;
  }
  if (!signal || !row.memberId) return;
  const memberId = row.memberId;
  let kind = signal.kind;
  if (kind === "question" && !addressesOwner(row.content, ownerName) && (await asksAnotherMember(row.content, memberId))) kind = "progress";
  const task = kind === "away" ? null : await matchTask(row.content, memberId);
  const now = new Date();
  if (kind === "away") {
    // One live away note per person: the newest word replaces the older one.
    await db.update(chatNotes).set({ status: "resolved", updatedAt: now }).where(and(eq(chatNotes.status, "open"), eq(chatNotes.memberId, memberId), eq(chatNotes.kind, "away")));
    await db.insert(chatNotes).values({ messageId: row.id, memberId, kind: "away", text: signal.text, date: awayDay(row.content, today) ?? today });
    return;
  }
  if (kind === "done") {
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
  if (kind === "blocker" || kind === "progress") {
    // One live note per person, kind and task: a second line updates the first instead of piling up.
    const same = and(
      eq(chatNotes.status, "open"),
      eq(chatNotes.memberId, memberId),
      eq(chatNotes.kind, kind),
      task ? eq(chatNotes.taskId, task.id) : sql`${chatNotes.taskId} is null`,
    );
    const [existing] = await db.select({ id: chatNotes.id }).from(chatNotes).where(same).limit(1);
    if (existing) {
      await db.update(chatNotes).set({ messageId: row.id, text: signal.text, updatedAt: now }).where(eq(chatNotes.id, existing.id));
      return;
    }
  }
  await db.insert(chatNotes).values({ messageId: row.id, memberId, kind, text: signal.text, taskId: task?.id ?? null });
}

/** "Sumaiya, is the logo ready?" names a teammate, so the answer is theirs to give, not the owner's. */
async function asksAnotherMember(text: string, authorId: number): Promise<boolean> {
  const others = await db.select({ id: members.id, name: members.name }).from(members).where(ne(members.id, authorId));
  // The name opens the line, maybe after a greeting: "hi Sumaiya, is the logo ready?"
  const t = text.toLowerCase().replace(/^(hi|hey|hello|dear|assalamu alaikum|salam|yo)[\s,!.]+/, "");
  return others.some((m) => {
    const name = m.name.trim().split(/\s+/)[0].toLowerCase();
    return name.length >= 3 && new RegExp(`^@?${name}\\b`, "i").test(t);
  });
}

/** Read one message into the brain. Never throws into the caller's request; a missed note beats a lost message. */
export async function rememberChatMessage(row: ChatMessage, ownerName: string, timezone = "Asia/Dhaka"): Promise<void> {
  try {
    await remember(row, ownerName, zonedNow(timezone, row.createdAt).date);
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

export async function dismissAllChatNotes(): Promise<void> {
  await ensureDb();
  await db.update(chatNotes).set({ status: "dismissed", updatedAt: new Date() }).where(eq(chatNotes.status, "open"));
}

/**
 * Open notes, newest first, with the names the owner needs to act on them. An away day that
 * has passed is no longer news, so it drops out on its own.
 */
export async function openChatNotes(today: string, limit = 40): Promise<ChatNoteView[]> {
  await ensureDb();
  const rows = await db
    .select({ note: chatNotes, memberName: members.name, taskTitle: tasks.title })
    .from(chatNotes)
    .leftJoin(members, eq(members.id, chatNotes.memberId))
    .leftJoin(tasks, eq(tasks.id, chatNotes.taskId))
    .where(eq(chatNotes.status, "open"))
    .orderBy(desc(chatNotes.createdAt))
    .limit(limit);
  return rows
    .filter((r) => r.note.kind !== "away" || !r.note.date || r.note.date >= today)
    .map((r) => ({
      id: r.note.id,
      kind: r.note.kind as ChatSignalKind,
      text: r.note.text,
      taskId: r.note.taskId,
      taskTitle: r.taskTitle,
      memberId: r.note.memberId,
      memberName: r.memberName ?? "Someone",
      createdAt: r.note.createdAt.toISOString(),
      date: r.note.date ?? null,
    }));
}

/**
 * What the owner should still know from the chat: everything noticed today, plus blockers and
 * questions from earlier days that nobody has cleared yet (so "still blocked" can be said).
 */
export async function chatSignalsForDay(date: string, timezone: string): Promise<ChatNoteView[]> {
  const open = await openChatNotes(date, 200);
  return open.filter((n) => zonedNow(timezone, new Date(n.createdAt)).date === date || n.kind === "blocker" || n.kind === "question");
}

/** The owner's name for a teammate, short enough for a sentence. */
const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const daysBetween = (from: string, to: string) =>
  Math.round(
    (Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10))) -
      Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)))) /
      86_400_000,
  );
const clip = (t: string, n = 90) => {
  const s = t.trim().replace(/\s+/g, " ");
  return s.length > n ? `${s.slice(0, n).trimEnd()}...` : s;
};

/**
 * "What did the team say" on WhatsApp: the day's chat as Chitti remembers it. Plain lines,
 * the things that need the owner first, never a message in the chat itself.
 */
export async function chatDigest(s: Settings, today: string): Promise<string> {
  await ensureDb();
  // Enough history to cover the owner's "today" whatever the server's zone; the filter below is exact.
  const rows = await db
    .select({ name: chatMessages.name, authorKind: chatMessages.authorKind, createdAt: chatMessages.createdAt })
    .from(chatMessages)
    .where(sql`${chatMessages.createdAt} >= now() - interval '36 hours'`)
    .orderBy(chatMessages.id);
  const mine = rows.filter((r) => zonedNow(s.timezone, r.createdAt).date === today && r.authorKind !== "owner");
  const notes = await openChatNotes(today, 100);
  const todays = notes.filter((n) => zonedNow(s.timezone, new Date(n.createdAt)).date === today);
  const speakers = [...new Set(mine.map((r) => r.name))];
  /** " (since yesterday)" for something from an earlier day that is still open; nothing for today's. */
  const waiting = (n: ChatNoteView) => {
    const saidOn = zonedNow(s.timezone, new Date(n.createdAt)).date;
    const age = daysBetween(saidOn, today);
    return age >= 1 ? ` (since ${age === 1 ? "yesterday" : `${age} days ago`})` : "";
  };
  // A heading for each group, then one line per person, so the owner scans the groups and reads only what he must.
  const tomorrow = addDays(today, 1);
  const groups: string[] = [];
  const blockers = notes.filter((n) => n.kind === "blocker");
  if (blockers.length) groups.push(["Blocked", ...blockers.map((n) => `${first(n.memberName)}${n.taskTitle ? ` on "${n.taskTitle}"` : ""}${waiting(n)}`)].join("\n"));
  const questions = notes.filter((n) => n.kind === "question");
  if (questions.length) groups.push(["Waiting on you", ...questions.map((n) => `${first(n.memberName)} asked: "${clip(n.text, 80)}"${waiting(n)}`)].join("\n"));
  const away = notes.filter((n) => n.kind === "away");
  if (away.length) {
    groups.push([
      "Away",
      ...away.map((n) => {
        const when = !n.date || n.date === today ? "today" : n.date === tomorrow ? "tomorrow" : formatDay(n.date);
        return `${first(n.memberName)} ${when}: "${clip(n.text, 80)}"`;
      }),
    ].join("\n"));
  }
  const done = todays.filter((n) => n.kind === "done");
  if (done.length) groups.push(["Said done", ...done.map((n) => `${first(n.memberName)}: "${n.taskTitle ?? clip(n.text, 60)}"`)].join("\n"));
  const lines = [
    `Hi ${first(s.ownerName) || "there"}, here is today's team chat.`,
    speakers.length
      ? `${mine.length} message${mine.length === 1 ? "" : "s"} from ${andList(speakers.map(first))}.`
      : "Nobody has written in the team chat today.",
    ...groups,
  ];
  if (!groups.length) lines.push(speakers.length ? "Nothing needs your judgement from it." : "Nothing from the chat is waiting on you.");
  return sanitizeHumanText(paragraphs(lines));
}
