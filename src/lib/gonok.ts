import { and, asc, desc, eq, gte, ne, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { checkins, clients, kudos, members, projects, tasks, taskAssignees, type Settings } from "@/db/schema";
import { activeClients, activeMembers, getDayReport, isMemberOnLeave, type TaskWithAssignee } from "./data";
import { chatDigest, openChatNotes } from "./chat-brain";
import { readAsText, readReport, relativeDay } from "./brain";
import { addDays, formatDay, formatDayClock, zonedNow } from "./time";
import { sanitizeHumanText } from "./humanize";
import { andList, paragraphs } from "./message-layout";
import { summarizeMoney } from "./money";
import { findMemberByName, findTaskForReview, summarizeDay, taskReviewText } from "./manager";

/**
 * Gonok: the answer desk on the dashboard. The owner asks in plain words and Gonok answers
 * from what Chitti knows, which is the board, the updates, the money and the team chat, read
 * through Chitti's judgement. Nothing here guesses and nothing calls a model: when the words
 * do not match a question Chitti can answer, Gonok says so and lists what it can answer.
 * It only reads. Anything that changes something (check-ins, nudges, assignments, messages)
 * stays on WhatsApp or on the pages built for it.
 */

export const GONOK_NAME = "Gonok";

export type GonokIntent =
  | "greeting"
  | "identity"
  | "help"
  | "status"
  | "missing"
  | "read"
  | "chat"
  | "blockers"
  | "away"
  | "due"
  | "done"
  | "money"
  | "task"
  | "member"
  | "client"
  | "unknown";

export type GonokLink = { label: string; href: string };
export type GonokAnswer = { intent: GonokIntent; answer: string; links: GonokLink[] };

const clip = (t: string, n = 90) => {
  const s = t.trim().replace(/\s+/g, " ");
  return s.length > n ? `${s.slice(0, n).trimEnd()}...` : s;
};
const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const statusLabel = (status: string) => status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const daysBetween = (from: string, to: string) =>
  Math.round(
    (Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10))) -
      Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)))) /
      86_400_000,
  );

/** The owner of a task the way a person says it: "Mehedi", "Mehedi and Sumaiya", "nobody yet". */
function ownersOf(t: TaskWithAssignee): string {
  const names = t.assignees?.length ? t.assignees.map((a) => first(a.name)) : t.assigneeName ? [first(t.assigneeName)] : [];
  return names.length ? andList(names) : "nobody yet";
}

/** "3 days behind", "due today", "due tomorrow", "due in 2 days", "no date yet". */
function duePhrase(dueDate: string | null, today: string): string {
  if (!dueDate) return "no date yet";
  const n = daysBetween(today, dueDate);
  if (n < -1) return `${-n} days behind`;
  if (n === -1) return "1 day behind";
  if (n === 0) return "due today";
  return `due ${relativeDay(dueDate, today)} (${formatDay(dueDate)})`;
}

const HELP_LINES = [
  "How is the team doing",
  "What should I watch today",
  "Who has not updated yet",
  "What is blocking the team",
  "Who is away",
  "What is due this week",
  "What was finished today",
  "What did the team say",
  "Review the homepage hero, or: what is the status of the login page",
  "How is Mehedi doing",
  "How is Acme doing, for a client",
  "Who owes me money",
];

/** The questions that need no lookup to recognise. Subject questions (a task, a teammate, a client) are resolved in `askGonok`. */
export function parseGonokQuestion(raw: string): { intent: GonokIntent } | null {
  let text = raw.toLowerCase().trim();
  // "hi", "hello Gonok", "please" are how people start a question, not part of it.
  for (let i = 0; i < 3; i += 1) {
    const next = text.replace(/^(?:hi|hey|hello|gonok|chitti|please)\b[\s,]*/i, "");
    if (next === text) break;
    text = next;
  }
  text = text.replace(/[?.!\s]+$/, "").trim();
  // Nothing but the greeting itself ("hello Gonok") is still a greeting.
  if (!text) return { intent: "greeting" };
  if (/^(hi|hello|hey|salam|assalamu alaikum|good (morning|afternoon|evening))$/.test(text)) return { intent: "greeting" };
  if (/who are you|what are you|what is gonok|what('| i)s your name|what do you do\b|who are you\b|introduce yourself/.test(text)) return { intent: "identity" };
  if (/^(help|what can you (do|answer|tell me)|what do you (know|answer)|what can i ask|examples?)$/.test(text)) return { intent: "help" };
  if (/how('s| is| are)? (the team|things|it going|everyone)|team status|^status\b|day (report|summary)|what('s| is) (going on|happening)( today)?$|wrap ?up|daily summary|^summary$|today in short/.test(text)) return { intent: "status" };
  if (/who (has|have|did|had)?\s*n(o|')t|who (is|hasn'?t|has not|didn'?t|did not) (updated|checked|replied|sent|responded)|who('?s| is) (pending|outstanding|quiet|behind)|missing updates|updates? (are )?pending/.test(text)) return { intent: "missing" };
  if (/what (should|do) i (watch|know|do today|look at|focus on)|anything i should|your (read|take)|my read|^read$|what('s| is) (important|risky|the risk)|^risks?$|where do you see (problems|trouble)|what needs my (attention|judgement|decision)/.test(text)) return { intent: "read" };
  if (/(what did|what do|what has) (the team|they|everyone|people|the guys) say|team chat|chat (summary|digest|update|report|news|messages)|what('s| is) (going on|happening) in (the |our )?chat|say in (the |our )?chat/.test(text)) return { intent: "chat" };
  if (/what('s| is)? (is )?(blocking|blocked|stuck|holding (us|the team)|holding (us|the team) up)|who('s| is)? ?(is )?(blocked|stuck)|^blockers?$|anything (blocked|stuck|blocking)/.test(text)) return { intent: "blockers" };
  if (/who('s| is)? ?(is )?(on leave|away|off (today|tomorrow|this week)|out|off)|on leave|days? off|^away$|^leave$|who is out/.test(text)) return { intent: "away" };
  if (/what('s| is)? ?(is )?(due|overdue|late|coming up|coming this week)|due (today|tomorrow|this week|soon)|^deadlines?$|^overdue$|what is coming|what have we got due/.test(text)) return { intent: "due" };
  if (/what (was|got|has been|have been|did we (get|finish|ship|deliver))|finished (today|this week)|done today|completed (today|this week)|^done$|^finished$/.test(text)) return { intent: "done" };
  if (/\bmoney\b|invoices?|who owes|payments? (due|pending|waiting|outstanding)|^payments?$|outstanding|cash|billed|billing/.test(text)) return { intent: "money" };
  return null;
}

/** The thing a question is about, once the question words are taken off: "how is Mehedi doing" gives "Mehedi". Exported so the wording can be checked in one place. */
export function subjectOf(raw: string): string {
  let text = raw.trim().replace(/[?!.]+$/, "");
  const leads =
    /^(?:please|can you|could you|hey|hi|hello|gonok|chitti)[\s,]+|^(?:review|tell me about|what about|how about|what is the status of|what's the status of|status of|what is|what's|who is|who's|how is|how's|how are|what did|what do|what does|what has|tell me|show me|about|on|the|a|an|is|are)\s+/i;
  for (let i = 0; i < 12; i += 1) {
    const next = text.replace(leads, "");
    if (next === text) break;
    text = next;
  }
  const tail = /^(.*?)(?:\s+\b(?:doing|working|up|to|today|tomorrow|tonight|now|right|at|the|moment|this|week|month|on|do|did|does|say|said|write|finish|finished|complete|completed|deliver|delivered|work|worker|doing|progress|update|updates|status|need|needs|look|looking)\b)+\s*$/i;
  for (let i = 0; i < 6; i += 1) {
    const m = tail.exec(text);
    if (!m || !m[1].trim() || m[1].trim() === text.trim()) break;
    text = m[1].trim();
  }
  // "task 12" is a number, not a title.
  return text.replace(/\btasks?\s+(\d+)\b/i, "$1").replace(/^(?:the|a|an)\s+/i, "").trim();
}

export async function askGonok(s: Settings, raw: string): Promise<GonokAnswer> {
  await ensureDb();
  const today = zonedNow(s.timezone).date;
  const owner = first(s.ownerName) || "there";
  const direct = parseGonokQuestion(raw);
  switch (direct?.intent) {
    case "greeting":
      return { intent: "greeting", answer: sanitizeHumanText(`Hello ${owner}. Ask me about your team in plain words, for example what you should watch today, who is blocked, what is due this week, or how someone is doing.`), links: [] };
    case "identity":
      return {
        intent: "identity",
        answer: sanitizeHumanText(
          paragraphs([
            `I am ${GONOK_NAME}, Chitti's answer desk.`,
            "Chitti keeps track of your team's work, updates, tasks, money and team chat, and I answer your questions from what it knows. Nothing is guessed and nothing comes from outside: if Chitti does not know it, I say so.",
          ]),
        ),
        links: [],
      };
    case "help":
      return {
        intent: "help",
        answer: sanitizeHumanText(paragraphs(["Ask me in plain words. For example:", HELP_LINES.join("\n")])),
        links: [],
      };
    case "status":
      return { intent: "status", answer: await summarizeDay(s, today), links: [{ label: "Open the dashboard", href: "/" }] };
    case "missing": {
      const report = await getDayReport(s, today);
      if (!report.missing.length) return { intent: "missing", answer: "Everyone has sent their update in today.", links: [{ label: "See the team", href: "/team" }] };
      const names = report.missing.map((m) => first(m.member.name));
      const blocked = report.blocked.map((b) => first(b.member.name));
      return {
        intent: "missing",
        answer: sanitizeHumanText(
          paragraphs([
            `No update yet from ${andList(names)}.`,
            blocked.length ? `${andList(blocked)} ${blocked.length === 1 ? "is" : "are"} blocked on something.` : "",
            `They have ${report.missing.some((m) => m.checkin?.sentAt) ? "been asked today" : "not been asked today"}. A nudge goes out from the Team page.`,
          ]),
        ),
        links: [{ label: "Open the Team page", href: "/team" }],
      };
    }
    case "read": {
      const report = await getDayReport(s, today);
      const reads = readReport(report, await activeClients(), s.workdays, (at) => zonedNow(s.timezone, at instanceof Date ? at : new Date(at)).date);
      return {
        intent: "read",
        answer: reads.length ? sanitizeHumanText(readAsText(reads, 6)) : "Nothing needs your judgement today.",
        links: [{ label: "Open the dashboard", href: "/" }],
      };
    }
    case "chat":
      return { intent: "chat", answer: await chatDigest(s, today), links: [{ label: "Open the team chat", href: "/chat" }] };
    case "blockers":
      return { intent: "blockers", ...(await blockersAnswer(s, today)) };
    case "away":
      return { intent: "away", ...(await awayAnswer(today)) };
    case "due":
      return { intent: "due", ...(await dueAnswer(s, today)) };
    case "done":
      return { intent: "done", ...(await doneAnswer(s, today)) };
    case "money":
      return { intent: "money", ...(await moneyAnswer(today)) };
    case "unknown":
      return unknownAnswer();
    default:
      break;
  }

  // A question about one thing: a task, a teammate or a client, named in the question.
  const subject = subjectOf(raw);
  if (subject) {
    const member = await findMemberByName(subject.split(/\s+/)[0]);
    if (member.member) return { intent: "member", ...(await memberAnswer(s, member.member, today)) };
    const client = await findClientByName(subject);
    if (client) return { intent: "client", ...(await clientAnswer(client, today)) };
    const task = await findTaskForReview(subject);
    if (task) return { intent: "task", ...(await taskAnswer(s, task, today)) };
  }
  return unknownAnswer();
}

function unknownAnswer(): GonokAnswer {
  return {
    intent: "unknown",
    answer: sanitizeHumanText(
      paragraphs([
        "I could not find that in what Chitti knows.",
        "You can ask me about the team today, what to watch, who has not updated, who is blocked or away, what is due, what was finished, what the team said in the chat, a task by name, a teammate by name, a client by name, or who owes you money.",
      ]),
    ),
    links: [],
  };
}

async function blockersAnswer(s: Settings, today: string): Promise<{ answer: string; links: GonokLink[] }> {
  const [report, notes] = await Promise.all([getDayReport(s, today), openChatNotes(today, 100)]);
  const said = new Set<string>();
  const lines: string[] = [];
  for (const n of notes.filter((x) => x.kind === "blocker")) {
    said.add(first(n.memberName).toLowerCase());
    const age = daysBetween(new Date(n.createdAt).toISOString().slice(0, 10), today);
    lines.push(`${first(n.memberName)}: "${clip(n.text, 100)}" (team chat${age >= 1 ? `, since ${age === 1 ? "yesterday" : `${age} days ago`}` : ""})`);
  }
  for (const b of report.blocked) {
    const name = first(b.member.name);
    if (said.has(name.toLowerCase())) continue;
    said.add(name.toLowerCase());
    lines.push(`${name}: ${b.merged?.blockers && b.merged.blockers !== "None" ? `"${clip(b.merged.blockers, 100)}"` : "blocked, without saying on what"} (today's update)`);
  }
  for (const t of report.openTasks.filter((x) => /^blocked$/i.test(x.status))) {
    const name = t.assignees?.map((a) => first(a.name)) ?? [];
    if (name.length && name.every((n) => said.has(n.toLowerCase()))) continue;
    lines.push(`"${t.title}", ${ownersOf(t)} (on the board, ${duePhrase(t.dueDate, today)})`);
  }
  const chat = notes.some((n) => n.kind === "blocker");
  return {
    answer: sanitizeHumanText(paragraphs([lines.length ? "Blocked right now" : "Nobody is blocked right now.", lines.slice(0, 8).join("\n")])),
    links: [{ label: chat ? "Open the team chat" : "Open the task board", href: chat ? "/chat" : "/tasks" }],
  };
}

async function awayAnswer(today: string): Promise<{ answer: string; links: GonokLink[] }> {
  const [team, notes] = await Promise.all([activeMembers(), openChatNotes(today, 100)]);
  const lines: string[] = [];
  const listed = new Set<number>();
  for (const m of team.filter((x) => isMemberOnLeave(x, today))) {
    listed.add(m.id);
    lines.push(`${m.name}: on leave${m.leaveUntil && m.leaveUntil !== today ? ` until ${formatDay(m.leaveUntil)}` : " today"}${m.leaveReason ? `, ${m.leaveReason}` : ""}`);
  }
  for (const n of notes.filter((x) => x.kind === "away" && (x.memberId === null || !listed.has(x.memberId)))) {
    lines.push(`${first(n.memberName)}: ${relativeDay(n.date ?? today, today)} (${clip(n.text, 70)})`);
  }
  return {
    answer: sanitizeHumanText(paragraphs([lines.length ? "Away" : "Nobody is away today.", lines.join("\n")])),
    links: [{ label: "Open the Team page", href: "/team" }],
  };
}

async function dueAnswer(s: Settings, today: string): Promise<{ answer: string; links: GonokLink[] }> {
  const report = await getDayReport(s, today);
  const week = addDays(today, 7);
  const dated = report.openTasks.filter((t) => t.dueDate);
  const groups: string[] = [];
  const group = (heading: string, rows: TaskWithAssignee[]) => {
    if (!rows.length) return;
    groups.push([heading, ...rows.slice(0, 6).map((t) => `"${t.title}", ${ownersOf(t)}, ${duePhrase(t.dueDate, today)}`), rows.length > 6 ? `${rows.length - 6} more` : ""].filter(Boolean).join("\n"));
  };
  group("Overdue", dated.filter((t) => t.dueDate! < today));
  group("Due today", dated.filter((t) => t.dueDate === today));
  group("Due in the next 7 days", dated.filter((t) => t.dueDate! > today && t.dueDate! <= week));
  const undated = report.openTasks.length - dated.length;
  return {
    answer: sanitizeHumanText(paragraphs([groups.length ? "Due" : "Nothing open has a date in the next 7 days.", ...groups, undated ? `${undated} open ${undated === 1 ? "task has" : "tasks have"} no date yet.` : ""])),
    links: [{ label: "Open the task board", href: "/tasks" }],
  };
}

async function doneAnswer(s: Settings, today: string): Promise<{ answer: string; links: GonokLink[] }> {
  const report = await getDayReport(s, today);
  const since = addDays(today, -6);
  const earlier = await db
    .select({ title: tasks.title, completedDate: tasks.completedDate, assigneeName: members.name })
    .from(tasks)
    .leftJoin(members, eq(members.id, tasks.assigneeId))
    .where(and(eq(tasks.status, "done"), sql`${tasks.completedDate} >= ${since}`))
    .limit(20);
  const said = report.submitted.flatMap((m) => (m.merged && m.merged.completed !== "None" ? [`${first(m.member.name)} said: ${clip(m.merged.completed, 100)}`] : []));
  const groups = [
    report.doneToday.length ? ["Finished today", ...report.doneToday.map((t) => `"${t.title}", ${ownersOf(t)}`)].join("\n") : "",
    said.length ? ["Said done in today's updates", ...said].join("\n") : "",
    earlier.length ? ["Finished earlier this week", ...earlier.map((t) => `"${t.title}"${t.assigneeName ? `, ${first(t.assigneeName)}` : ""}, ${relativeDay(t.completedDate!, today)}`)].join("\n") : "",
  ].filter(Boolean);
  return {
    answer: sanitizeHumanText(paragraphs([groups.length ? "" : "Nothing was marked finished today.", ...groups])),
    links: [{ label: "Open the task board", href: "/tasks" }],
  };
}

async function moneyAnswer(today: string): Promise<{ answer: string; links: GonokLink[] }> {
  const list = await activeClients();
  const money = summarizeMoney(list, today);
  const cash = (n: number) => `${money.symbol}${n.toLocaleString("en-US")}`;
  const owed = list.filter((c) => c.invoiceStatus === "pending" || c.invoiceStatus === "overdue");
  const lines = owed.map((c) => {
    const n = c.invoiceDueDate ? daysBetween(c.invoiceDueDate, today) : 0;
    return `${c.name}: ${c.invoiceAmount ? cash(Number(c.invoiceAmount.replace(/[^\d.]/g, "")) || 0) : "an invoice"}${c.invoiceStatus === "overdue" ? `, ${n === 1 ? "1 day" : `${n} days`} late` : c.invoiceDueDate ? `, due ${formatDay(c.invoiceDueDate)}` : ", no due date"}`;
  });
  const total =
    money.overdueInvoices > 0
      ? `${money.overdueAmount > 0 ? `${cash(money.overdueAmount)} on ${money.overdueInvoices} ${money.overdueInvoices === 1 ? "invoice" : "invoices"}` : `${money.overdueInvoices} overdue ${money.overdueInvoices === 1 ? "invoice" : "invoices"}`} past due${money.openInvoiced - money.overdueAmount > 0 ? `, and ${cash(money.openInvoiced - money.overdueAmount)} more waiting` : ""}.`
      : money.openInvoices > 0
        ? `${money.openInvoiced > 0 ? cash(money.openInvoiced) : `${money.openInvoices} ${money.openInvoices === 1 ? "invoice" : "invoices"}`} waiting on payment.`
        : "Nothing is owed to you right now.";
  return {
    answer: sanitizeHumanText(paragraphs([total, lines.join("\n")])),
    links: [{ label: "Open payments", href: "/payments" }],
  };
}

async function taskAnswer(s: Settings, task: TaskWithAssignee, today: string): Promise<{ answer: string; links: GonokLink[] }> {
  const [ctx] = await db
    .select({ project: projects.name, client: clients.name })
    .from(tasks)
    .leftJoin(projects, eq(projects.id, task.projectId ?? -1))
    .leftJoin(clients, eq(clients.id, task.clientId ?? -1))
    .where(eq(tasks.id, task.id))
    .limit(1);
  const [review, owners] = await Promise.all([
    taskReviewText(s, task, today),
    db
      .select({ name: members.name })
      .from(taskAssignees)
      .innerJoin(members, eq(members.id, taskAssignees.memberId))
      .where(eq(taskAssignees.taskId, task.id))
      .orderBy(asc(taskAssignees.id)),
  ]);
  const ownerNames = owners.length ? owners.map((o) => first(o.name)) : task.assigneeName ? [first(task.assigneeName)] : [];
  const [head, ...rest] = review.split("\n");
  const facts = [
    `Status: ${statusLabel(task.status)}`,
    `Due: ${duePhrase(task.dueDate, today)}`,
    `Owner: ${ownerNames.length ? andList(ownerNames) : "nobody yet"}`,
    ctx?.project ? `Project: ${ctx.project}` : "",
    ctx?.client ? `Client: ${ctx.client}` : "",
  ].filter(Boolean);
  return {
    answer: sanitizeHumanText(paragraphs([head, facts.join("\n"), rest.join("\n")])),
    links: [{ label: "Open the task", href: `/tasks?task=${task.id}` }],
  };
}

async function memberAnswer(s: Settings, m: { id: number; name: string; role: string; department: string | null; leaveUntil: string | null; leaveReason: string }, today: string): Promise<{ answer: string; links: GonokLink[] }> {
  const report = await getDayReport(s, today);
  const day = report.members.find((x) => x.member.id === m.id);
  const since = addDays(today, -13);
  const [[stats], notes, praise] = await Promise.all([
    db
      .select({ asked: sql<number>`count(*)::int`, responded: sql<number>`count(*) filter (where ${checkins.status} = 'responded')::int` })
      .from(checkins)
      .where(and(eq(checkins.memberId, m.id), gte(checkins.date, since))),
    openChatNotes(today, 100).then((all) => all.filter((n) => n.memberId === m.id)),
    db.select().from(kudos).where(eq(kudos.memberId, m.id)).orderBy(desc(kudos.id)).limit(1),
  ]);
  const onLeave = isMemberOnLeave(m, today);
  const todayLine = day?.merged
    ? `Today: ${day.merged.status.toLowerCase()}, updated at ${formatDayClock(day.updates[day.updates.length - 1].createdAt, s.timezone)}`
    : day?.checkin?.sentAt
      ? "Today: asked, no reply yet"
      : "Today: no update yet, and not asked yet";
  const work = day?.merged
    ? [day.merged.completed !== "None" ? `Done: ${clip(day.merged.completed, 120)}` : "", day.merged.inProgress !== "None" ? `Doing: ${clip(day.merged.inProgress, 120)}` : "", day.merged.blockers !== "None" ? `Blocked by: ${clip(day.merged.blockers, 120)}` : ""].filter(Boolean)
    : [];
  const open = (day?.openTasks ?? []).map((t) => `"${t.title}", ${statusLabel(t.status)}, ${duePhrase(t.dueDate, today)}`);
  const remembered = notes.map((n) => `${n.kind === "away" ? "away" : n.kind === "blocker" ? "blocked" : n.kind === "done" ? "said done" : n.kind === "question" ? "asked" : "in progress"}: "${clip(n.text, 90)}"`);
  return {
    answer: sanitizeHumanText(
      paragraphs([
        `${m.name}${m.role ? `, ${m.role}` : ""}${m.department ? ` (${m.department})` : ""}${onLeave ? `. On leave${m.leaveUntil ? ` until ${formatDay(m.leaveUntil)}` : ""}${m.leaveReason ? `, ${m.leaveReason}` : ""}` : ""}`,
        todayLine,
        work.join("\n"),
        open.length ? [`Open tasks (${open.length})`, ...open.slice(0, 6)].join("\n") : "No open tasks.",
        remembered.length ? ["In the team chat", ...remembered.slice(0, 3)].join("\n") : "",
        stats?.asked ? `Last 14 days: ${stats.responded} of ${stats.asked} check-ins answered${day?.quality ? `, update quality ${day.quality.toFixed(1)} out of 5` : ""}.` : "",
        praise[0] ? `Latest appreciation: ${clip(praise[0].reason, 90)} (${praise[0].fromName})` : "",
      ]),
    ),
    links: [{ label: `Open ${first(m.name)}'s page`, href: `/team/${m.id}` }],
  };
}

type ClientRow = Awaited<ReturnType<typeof activeClients>>[number];

async function findClientByName(query: string): Promise<ClientRow | null> {
  const q = query.toLowerCase();
  const list = await activeClients();
  const full = list.find((c) => c.name.toLowerCase() === q);
  if (full) return full;
  const words = q.split(/\s+/).filter((w) => w.length > 2);
  const hits = list.filter((c) => {
    const name = c.name.toLowerCase();
    return words.some((w) => name.split(/\s+/).some((part) => part.startsWith(w)));
  });
  return hits.length === 1 ? hits[0] : null;
}

async function clientAnswer(c: ClientRow, today: string): Promise<{ answer: string; links: GonokLink[] }> {
  const open = await db
    .select({ task: tasks, assignees: sql<string>`coalesce(string_agg(${members.name}, ', ' order by ${taskAssignees.id}), '')` })
    .from(tasks)
    .leftJoin(taskAssignees, eq(taskAssignees.taskId, tasks.id))
    .leftJoin(members, eq(members.id, taskAssignees.memberId))
    .where(and(eq(tasks.clientId, c.id), ne(tasks.status, "done")))
    .groupBy(tasks.id)
    .orderBy(asc(tasks.dueDate))
    .limit(12);
  const finished = await db.select({ n: sql<number>`count(*)::int` }).from(tasks).where(and(eq(tasks.clientId, c.id), eq(tasks.status, "done")));
  const late = c.invoiceDueDate ? daysBetween(c.invoiceDueDate, today) : 0;
  const invoice =
    c.invoiceStatus === "overdue"
      ? `Invoice: ${c.invoiceAmount || "one"}, ${late === 1 ? "1 day" : `${late} days`} late`
      : c.invoiceStatus === "pending"
        ? `Invoice: ${c.invoiceAmount || "one"}, waiting${c.invoiceDueDate ? `, due ${formatDay(c.invoiceDueDate)}` : ""}`
        : "Invoice: nothing open";
  return {
    answer: sanitizeHumanText(
      paragraphs([
        c.name,
        open.length
          ? [
              `Open work (${open.length})`,
              ...open.map((r) => `"${r.task.title}", ${r.assignees ? andList(r.assignees.split(", ").map(first)) : "nobody yet"}, ${duePhrase(r.task.dueDate, today)}`),
            ].join("\n")
          : "No open work right now.",
        `${finished[0]?.n ?? 0} ${finished[0]?.n === 1 ? "task" : "tasks"} finished for them so far.`,
        invoice,
      ]),
    ),
    links: [{ label: "Open clients", href: "/clients" }],
  };
}

/** The suggestions shown under an empty Gonok conversation. */
export const GONOK_SUGGESTIONS = ["How is the team doing?", "What should I watch today?", "What is blocking the team?", "What is due this week?", "What did the team say?"];
