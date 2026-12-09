import { desc, eq, gt, inArray, ne } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { chatMessages, members, tasks, type Member } from "@/db/schema";
import { definitionOfDone, reviewTask } from "./brain";
import { assigneesByTask, getDayReport, memberTaskCondition } from "./data";
import { sanitizeHumanText } from "./humanize";
import { jobTitleOf } from "./job-title";
import { parseOwnerCommand } from "./owner-commands";
import { getSettings } from "./settings";
import { formatDay, zonedNow } from "./time";

/**
 * The team chat: one conversation for the whole agency, open on the dashboard and in every
 * teammate's portal. Chitti is in it like a colleague who knows the board: it answers when
 * addressed (status, someone's tasks, what "done" means for a kind of work, a review of a
 * task), and it drops a one line note when a task is assigned or finished. Everything it says
 * comes from the same reading the evening summary uses, so chat and report never disagree.
 */

export type ChatMessage = typeof chatMessages.$inferSelect;
export type ChatAuthor = "member" | "owner" | "chitti";
export type ChatRoster = { id: number | null; kind: ChatAuthor; name: string; role: string; avatar: string | null };

const MAX_CONTENT = 2000;

export function validChatText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\r\n/g, "\n").trim();
  if (!text || text.length > MAX_CONTENT) return null;
  return text;
}

export async function chatRoster(s: { ownerName: string; assistantName: string }): Promise<ChatRoster[]> {
  await ensureDb();
  const team = await db
    .select({ id: members.id, name: members.name, role: members.role, department: members.department, avatar: members.avatar })
    .from(members)
    .where(eq(members.active, true))
    .orderBy(members.name);
  return [
    { id: null, kind: "owner", name: s.ownerName.trim() || "Owner", role: "Owner", avatar: null },
    ...team.map((m) => ({ id: m.id, kind: "member" as const, name: m.name, role: jobTitleOf(m), avatar: m.avatar })),
    { id: null, kind: "chitti", name: s.assistantName.trim() || "Chitti", role: "Team assistant", avatar: null },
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

export async function postChat(input: {
  authorKind: ChatAuthor;
  memberId?: number | null;
  name: string;
  role: string;
  content: string;
  kind?: "chat" | "note";
}): Promise<ChatMessage> {
  await ensureDb();
  const [row] = await db
    .insert(chatMessages)
    .values({
      authorKind: input.authorKind,
      memberId: input.memberId ?? null,
      name: input.name.trim().slice(0, 80),
      role: input.role.trim().slice(0, 60),
      content: input.content.slice(0, MAX_CONTENT),
      kind: input.kind ?? "chat",
    })
    .returning();
  return row;
}

/** A short automatic line from Chitti (task assigned, task finished). */
export async function chittiNote(content: string) {
  const s = await getSettings();
  return postChat({ authorKind: "chitti", name: s.assistantName, role: "Team assistant", content: sanitizeHumanText(content), kind: "note" });
}

// ---------- What Chitti answers in the chat ----------

const ADDRESSED = /(^|[\s,.!])@?chitti\b/i;
const GREETING = /^(hi|hello|hey|good (morning|afternoon|evening)|salam|assalamu)($|[\s,.!])/i;
const HELP = /^(help|what can you do|commands?|options)$/i;
const STATUS = /^(status|team status|how('s| is| are)? (the team|things|it going|everyone)|how are things|what('s| is) (going on|happening)|day (report|summary)|wrap ?up|daily summary|summary)$/i;
const MISSING = /\bwho (has|have) ?n[o']t|who (has not|hasn't|did not|didn't) (updated|checked|replied|sent|send|responded)|missing updates?|updates? (are )?pending|who (is|'s) (pending|outstanding|quiet|behind)\b/i;
const MY_TASKS = /^(my )?(tasks?|work|plate|open (tasks?|work))( today| now)?$|what('s| is) on my plate/i;
const MY_CHECKS = /^(my (checks?|checklist|definition of done)|done for me|what does done mean for me|checks for (my|a) (developer|designer|marketer|developer's|designer's))$/i;
const DONE_FOR = /^(done (for|criteria (for|of))|definition of done (for|of)|what does done mean (for|in)|checks for|checklist for)\s+(.+)$/i;
const REVIEW = /^(review|check)\s+(.+)$/i;
const TASK_INFO = /^(what is|tell me about|about|task)\s+(.+)$/i;

const first = (name: string) => name.trim().split(/\s+/)[0] || name;

/** The kind of work a job title usually does, for "what does done mean for me". */
const WORK_BY_TITLE: Array<[RegExp, string]> = [
  [/qa|test/i, "qa testing"],
  [/market|growth|seo|social|ads/i, "facebook ads campaign"],
  [/design|ui|ux|graphic|creative|brand/i, "logo design"],
  [/content|copy|writ|video|edit|media/i, "blog article content"],
  [/dev|engineer|programmer|frontend|backend|full.?stack|web/i, "website page fix"],
  [/research/i, "research article content"],
];

export function checksForTitle(title: string): string[] {
  for (const [re, work] of WORK_BY_TITLE) if (re.test(title)) return definitionOfDone(work, "", 5);
  return definitionOfDone("website page", "", 5);
}

function memberHelp(s: { assistantName: string }, m: Member): string {
  return [
    `Hi ${first(m.name)}, I am ${s.assistantName}. Here in the team chat I can answer:`,
    "",
    "status: how the team is doing today.",
    "my tasks: what is open on your plate.",
    `review <task>: what done means for it and what worries me, e.g. review homepage.`,
    `done for <work>: the checks for that kind of work, e.g. done for a landing page.`,
    `my checks: what done means for a ${jobTitleOf(m)}.`,
    "who has not updated: who is still quiet today.",
  ].join("\n");
}

/** "Today" for the whole team, without the owner's money and client lines. */
async function teamStatusText(s: Parameters<typeof getDayReport>[0], today: string): Promise<string> {
  const r = await getDayReport(s, today);
  const reporters = r.members.filter((m) => !m.onLeave);
  const waiting = reporters.filter((m) => !m.merged).map((m) => first(m.member.name));
  const blocked = r.blocked.map((b) => first(b.member.name));
  const tomorrow = r.openTasks.filter((t) => t.dueDate === addOneDay(today)).length;
  const lines = [`Today: ${r.doneToday.length} finished, ${r.openTasks.length} open${r.overdue.length ? `, ${r.overdue.length} behind` : ""}.`];
  lines.push(
    waiting.length === 0
      ? `Updates: all ${reporters.length} in.`
      : `Updates: ${reporters.length - waiting.length} of ${reporters.length} in, waiting on ${waiting.slice(0, 4).join(", ")}${waiting.length > 4 ? " and others" : ""}.`,
  );
  if (blocked.length) lines.push(`Blocked right now: ${blocked.join(", ")}.`);
  if (tomorrow) lines.push(`Due tomorrow: ${tomorrow} task${tomorrow === 1 ? "" : "s"}.`);
  return sanitizeHumanText(lines.join("\n"));
}

const addOneDay = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

async function myTasksText(m: Member, today: string): Promise<string> {
  await ensureDb();
  const rows = await db
    .select({ task: tasks, assigneeName: members.name })
    .from(tasks)
    .leftJoin(members, eq(members.id, tasks.assigneeId))
    .where(await memberTaskCondition(m.id))
    .orderBy(tasks.dueDate);
  const withRefs = await attachRefs(rows.map((r) => ({ ...r.task, assigneeName: r.assigneeName })));
  const open = withRefs.filter((t) => t.status !== "done");
  if (!open.length) return "Nothing is open on your plate right now.";
  const lines = [`You have ${open.length} open task${open.length === 1 ? "" : "s"}:`];
  for (const t of open.slice(0, 8)) {
    const others = t.assignees.filter((a) => a.id !== m.id).map((a) => first(a.name));
    const state = t.status === "blocked" ? ", blocked" : t.status === "in_progress" ? ", in progress" : "";
    lines.push(`"${t.title}"${t.dueDate ? `, due ${formatDay(t.dueDate)}${t.dueDate < today ? " (past due)" : ""}` : ""}${state}${others.length ? `, shared with ${others.join(" and ")}` : ""}`);
  }
  return sanitizeHumanText(lines.join("\n"));
}

async function attachRefs<T extends { id: number; assigneeId: number | null; assigneeName: string | null }>(rows: T[]) {
  const map = await assigneesByTask(rows.map((r) => r.id));
  const ids = [...new Set(rows.flatMap((r) => map.get(r.id) ?? []))];
  const team = ids.length ? await db.select({ id: members.id, name: members.name }).from(members).where(inArray(members.id, ids)) : [];
  const byId = new Map(team.map((t) => [t.id, t.name]));
  return rows.map((r) => {
    const names = (map.get(r.id) ?? (r.assigneeId ? [r.assigneeId] : [])).map((id) => ({ id, name: byId.get(id) ?? "Former teammate" }));
    return { ...r, assignees: names };
  });
}

async function findTask(query: string) {
  await ensureDb();
  const q = query.trim();
  if (!q) return null;
  const base = db
    .select({ task: tasks, assigneeName: members.name })
    .from(tasks)
    .leftJoin(members, eq(members.id, tasks.assigneeId));
  if (/^\d+$/.test(q)) {
    const [row] = await base.where(eq(tasks.id, Number(q))).limit(1);
    return row ? { ...row.task, assigneeName: row.assigneeName } : null;
  }
  const rows = await base.where(ne(tasks.status, "done"));
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  let best: { score: number; row: (typeof rows)[number] } | null = null;
  for (const row of rows) {
    const title = row.task.title.toLowerCase();
    const score = words.filter((w) => title.includes(w)).length + (title === q.toLowerCase() ? 5 : 0);
    if (score > 0 && (!best || score > best.score)) best = { score, row };
  }
  return best ? { ...best.row.task, assigneeName: best.row.assigneeName } : null;
}

/**
 * What Chitti says back to a teammate's message, or null when the message is not for Chitti
 * (people talking to each other are left alone).
 */
export async function chittiReplyTo(text: string, member: Member): Promise<string | null> {
  const s = await getSettings();
  const today = zonedNow(s.timezone).date;
  const clean = text.trim();
  const addressed = ADDRESSED.test(clean);
  const body = clean.replace(/^\s*@?chitti[,\s:.!]*/i, "").trim();
  if (!addressed && !HELP.test(clean) && !STATUS.test(clean) && !MISSING.test(clean) && !MY_TASKS.test(clean) && !MY_CHECKS.test(clean) && !DONE_FOR.test(clean) && !REVIEW.test(clean)) {
    return null;
  }
  const q = (addressed ? body : clean) || "help";

  if (HELP.test(q) || !q) return sanitizeHumanText(memberHelp(s, member));
  if (GREETING.test(q)) {
    return sanitizeHumanText(`Hi ${first(member.name)}. I keep the board, so ask me for status, your tasks, or a review of any task. Type help for the list.`);
  }
  if (STATUS.test(q)) return teamStatusText(s, today);
  if (MISSING.test(q)) {
    const r = await getDayReport(s, today);
    const names = r.missing.map((m) => first(m.member.name));
    return sanitizeHumanText(names.length ? `No update yet from ${names.join(", ")}.` : "Everyone has sent their update in today.");
  }
  if (MY_TASKS.test(q)) return myTasksText(member, today);
  if (MY_CHECKS.test(q)) {
    return sanitizeHumanText([`What done means for a ${jobTitleOf(member).toLowerCase()}:`, ...checksForTitle(jobTitleOf(member)).map((c) => `${c[0].toUpperCase()}${c.slice(1)}.`)].join("\n"));
  }
  const done = DONE_FOR.exec(q);
  if (done) {
    const checks = definitionOfDone(done[done.length - 1], "", 5);
    return sanitizeHumanText(
      checks.length ? [`Before "${done[done.length - 1]}" is done:`, ...checks.map((c) => `${c[0].toUpperCase()}${c.slice(1)}.`)].join("\n") : "Tell me the kind of work, for example: done for a landing page, a logo, or a facebook campaign.",
    );
  }
  const review = REVIEW.exec(q);
  if (review) {
    const task = await findTask(review[2]);
    if (!task) return sanitizeHumanText(`I could not find an open task matching "${review[2]}". Give me the task name or its number.`);
    const r = reviewTask({ title: task.title, description: task.description, status: task.status, dueDate: task.dueDate, today, workdays: s.workdays, assigneeName: task.assigneeName });
    const lines = [`"${task.title}"${task.dueDate ? `, due ${formatDay(task.dueDate)}` : ""}.`];
    if (r.checks.length) lines.push("", "Before it is done:", ...r.checks.map((c) => `${c[0].toUpperCase()}${c.slice(1)}.`));
    lines.push("", r.risks.length ? "What worries me:" : "Nothing worries me about this one.");
    for (const risk of r.risks) lines.push(risk.text);
    return sanitizeHumanText(lines.join("\n"));
  }
  const info = TASK_INFO.exec(q);
  if (info) {
    const task = await findTask(info[2]);
    if (!task) return null;
    return sanitizeHumanText(`"${task.title}"${task.assigneeName ? `, with ${task.assigneeName}` : ""}: ${task.status.replace("_", " ")}${task.dueDate ? `, due ${formatDay(task.dueDate)}` : ""}${task.priority !== "medium" ? `, ${task.priority} priority` : ""}.`);
  }
  if (addressed) return sanitizeHumanText(`I did not catch that, ${first(member.name)}. Type help to see what I can answer here.`);
  return null;
}

/** The owner's side: known commands are carried out and answered in the chat. */
export function ownerAskingChitti(text: string): boolean {
  return ADDRESSED.test(text) || HELP.test(text.trim()) || parseOwnerCommandKind(text) !== "unknown";
}

function parseOwnerCommandKind(text: string) {
  return parseOwnerCommand(text, zonedNow("Asia/Dhaka").date).type;
}

