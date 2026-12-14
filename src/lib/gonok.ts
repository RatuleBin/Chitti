import { and, asc, desc, eq, gte, lte, ne, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { activity, chatMessages, checkins, clients, kudos, members, projects, tasks, taskAssignees, updates, type Settings } from "@/db/schema";
import { activeClients, activeMembers, getDayReport, isMemberOnLeave, type TaskWithAssignee } from "./data";
import { chatDigest, openChatNotes } from "./chat-brain";
import { readAsText, readReport, relativeDay } from "./brain";
import { addDays, formatDay, formatDayClock, greetingFor, parseWorkdays, weekdayOf, zonedNow } from "./time";
import { sanitizeHumanText } from "./humanize";
import { andList, paragraphs } from "./message-layout";
import { summarizeMoney } from "./money";
import { findMemberByName, findTaskForReview, runOwnerCommand, summarizeDay, taskReviewText } from "./manager";
import { listProjects } from "./projects";
import { parseOwnerCommand } from "./owner-commands";
import { compactAnswer, createMemory, forgetMemories, listMemories, memoryLines, memoryRecallText, memoryStyle, scoreMemories, type MemoryRow } from "./memory";
import { learnedStats, recordMiss, rememberQuestion, takeParaphrase, takeTaught, teach, unlearn } from "./gonok-learn";

/**
 * Gonok: the answer desk on the dashboard. The owner asks in plain words and Gonok answers
 * from what Chitti knows, which is the board, the updates, the money and the team chat, read
 * through Chitti's judgement. Nothing here guesses and nothing calls a model: a question is
 * recognised by the kind of answer it needs (today, what to watch, who is blocked, what is
 * due, a task, a teammate, a client, a project), or by the thing it names, and a question
 * that fits neither gets an honest "no" with what it can answer instead.
 * Commands are carried out, not declined: an owner command ("assign Rafi …", "check in with
 * the team", "remind me to …", "tell Sadia …") runs through the very same owner-command
 * pipeline Chitti runs on WhatsApp, and the reply says what actually happened.
 * The brain grows on its own (the learning loop, gonok-learn.ts): every question understood
 * is remembered so the same idea in new words routes the same way, every unknown invites
 * "teach: <question> => <answer>", taught answers are served before he gives up, and a
 * nightly pass tidies what accumulated.
 */

export const GONOK_NAME = "Gonok";

const GONOK_INTENT_VALUES = [
  "greeting",
  "identity",
  "help",
  "briefing",
  "status",
  "missing",
  "read",
  "chat",
  "blockers",
  "away",
  "due",
  "done",
  "money",
  "workload",
  "projects",
  "changes",
  "praise",
  "action",
  "remember",
  "recall",
  "forget",
  "task",
  "member",
  "client",
  "project",
  "learned",
  "unknown",
] as const;

export type GonokIntent = (typeof GONOK_INTENT_VALUES)[number];

/** Runtime check for an intent that arrives over the wire. */
export const isGonokIntent = (v: unknown): v is GonokIntent =>
  typeof v === "string" && (GONOK_INTENT_VALUES as readonly string[]).includes(v);

/** Intents that come from the wording itself, so a remembered phrasing can be re-run with them. */
const LEARNABLE = new Set<string>([
  "status", "missing", "read", "chat", "blockers", "away", "due", "done", "money", "workload", "projects", "changes", "praise",
]);

export type GonokLink = { label: string; href: string };
/** What the previous answer was about, so "what should I do about it" can be answered. */
export type GonokSubject = { kind: "task" | "member" | "client" | "project"; id: number; name: string };
export type GonokAnswer = {
  intent: GonokIntent;
  answer: string;
  links: GonokLink[];
  subject?: GonokSubject;
  /** For a task: the client or project it belongs to, where memories about it are filed. */
  memoryOf?: { kind: "member" | "client" | "project"; id: number };
  /** Follow-up chips under the answer — real questions, each routable exactly as written. */
  suggests?: string[];
  /** A destructive command waiting for a yes: nothing runs until the owner confirms. */
  needsConfirm?: boolean;
};

const clip = (t: string, n = 90) => {
  const s = t.trim().replace(/\s+/g, " ");
  return s.length > n ? `${s.slice(0, n).trimEnd()}...` : s;
};
const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const statusLabel = (status: string) => status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
/** "Due: tomorrow (Fri 11 Dec)", "Due: 1 day behind", "Due: no date yet": never "Due: due". */
const dueLabel = (dueDate: string | null, today: string) => {
  const p = duePhrase(dueDate, today);
  return p.startsWith("due ") ? p.slice(4) : p;
};
const daysBetween = (from: string, to: string) =>
  Math.round(
    (Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10))) -
      Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)))) /
      86_400_000,
  );

/** "3 days behind", "due today", "due tomorrow (Fri 11 Dec)", "no date yet". */
function duePhrase(dueDate: string | null, today: string): string {
  if (!dueDate) return "no date yet";
  const n = daysBetween(today, dueDate);
  if (n < -1) return `${-n} days behind`;
  if (n === -1) return "1 day behind";
  if (n === 0) return "due today";
  return `due ${relativeDay(dueDate, today)} (${formatDay(dueDate)})`;
}

/** Words that carry no meaning when looking for a thing by name. */
const STOP = new Set(
  "the a an and or of to for with about on in at is are was were be been who what which when where why how do does did has have had most more least many much any some this that these those it its their them they he she his her we you your our me my please can could would should tell show give need needs open close tasks task work working doing done today tomorrow yesterday week month year right now new latest status update updates progress say said saying tell anything something someone anyone every all".split(
    " ",
  ),
);
const wordsOf = (text: string) => [...new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOP.has(w)))];

/** One letter changed, added or removed: enough to forgive "mehadi" for "Mehedi". */
function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let diffs = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    diffs += 1;
    if (diffs > 1) return false;
    if (a.length > b.length) i += 1;
    else if (a.length < b.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  return true;
}
/** A name's words against a question's word: exact, or a near miss on a long enough word. */
const matchesWord = (nameWords: string[], w: string) =>
  nameWords.some((n) => n === w || (w.length >= 5 && n.length >= 5 && editDistanceAtMostOne(n, w)));

/** A day or a span the question names: "friday", "tomorrow", "last week". Null when it names none. */
export function dateWindow(text: string, today: string): { from: string; to: string; label: string } | null {
  const t = text.toLowerCase();
  const monday = (d: string) => addDays(d, -((weekdayOf(d) + 6) % 7));
  const span = (from: string, label: string) => ({ from, to: addDays(from, 6), label });
  if (/\blast week\b/.test(t)) return span(addDays(monday(today), -7), "last week");
  if (/\bthis week\b/.test(t)) return span(monday(today), "this week");
  if (/\bnext week\b/.test(t)) return span(addDays(monday(today), 7), "next week");
  if (/\byesterday\b/.test(t)) return { from: addDays(today, -1), to: addDays(today, -1), label: "yesterday" };
  if (/\btomorrow\b/.test(t)) return { from: addDays(today, 1), to: addDays(today, 1), label: "tomorrow" };
  if (/\btoday\b|\btonight\b/.test(t)) return { from: today, to: today, label: "today" };
  const cap = (d: string) => d[0].toUpperCase() + d.slice(1);
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  for (let i = 0; i < days.length; i += 1) {
    const re = new RegExp(`\\b(on |this |next )?${days[i]}\\b`);
    if (!re.test(t)) continue;
    const diff = (i - weekdayOf(today) + 7) % 7;
    const past = /\b(last|this past)\b/.test(t);
    const date = past ? addDays(today, diff - 7) : addDays(today, diff);
    return { from: date, to: date, label: past ? `last ${cap(days[i])}` : `on ${cap(days[i])}` };
  }
  const inDays = /\bin (\d{1,2}) days?\b/.exec(t);
  if (inDays) return { from: addDays(today, Number(inDays[1])), to: addDays(today, Number(inDays[1])), label: `in ${inDays[1]} days` };
  // Whole calendar months: "what did we ship this month".
  const [ty, tm] = today.split("-").map(Number);
  if (/\blast month\b/.test(t)) {
    const py = tm === 1 ? ty - 1 : ty;
    const pm = tm === 1 ? 12 : tm - 1;
    const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    const mm = String(pm).padStart(2, "0");
    return { from: `${py}-${mm}-01`, to: `${py}-${mm}-${String(last).padStart(2, "0")}`, label: "last month" };
  }
  if (/\bthis month\b/.test(t)) {
    const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
    const mm = String(tm).padStart(2, "0");
    return { from: `${ty}-${mm}-01`, to: `${ty}-${mm}-${String(last).padStart(2, "0")}`, label: "this month" };
  }
  return null;
}

const HELP_LINES = [
  "Give me my briefing — the panel opens with one, and these words ask for it again",
  "How is the team doing, or what's new",
  "What should I watch today",
  "Who has not updated yet",
  "What is blocking the team, or is anyone stuck",
  "Who is away, and who is off on Friday",
  "What is due this week, or due tomorrow",
  "What was finished today, or this week",
  "What changed today, or what happened yesterday",
  "What did the team say",
  "Who has the most open tasks",
  "Who is doing well, or who should I praise — or just: praise Rafi",
  "Assign Rafi to fix the login bug by Friday, or: tell Sadia to send the invoice today",
  "Check in with the team, or: remind the team who has not updated",
  "Remind me to call the client on Friday at 5pm",
  "Review the homepage hero, or: what is the status of the login page. Then: what should I do about it",
  "How is Mehedi doing, or: what did Mehedi do last week",
  "How are the projects going, or: show me the projects",
  "How is Acme doing (a client), or: how is the website project going",
  "Who owes me money",
  "Remember that Acme prefers email, or remember we decided to hold the launch: I keep it in mind",
  "What do you remember, or what do you remember about Acme",
  "Forget Acme prefers email",
  "Teach me: teach: what is our burn rate => about $42k a month — I keep it and answer it next time",
  "What have you learned",
];

/** The questions that need no lookup to recognise. Subject questions (a task, a teammate, a client, a project) are resolved in `askGonok`. */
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
  // Politeness closes a conversation, it does not start a lookup: "thanks" and "bye" get warmth back.
  if (/^(?:ok(?:ay)? )?(?:thank you|thanks|ty|cheers)\b|^(?:bye|goodbye|see you|good night)\b/.test(text)) return { intent: "greeting" };
  if (/who are you|what are you|what is gonok|what is chitti|who is chitti|what('| i)s your name|what do you do\b|introduce yourself|are you (chatgpt|claude|gemini|copilot|an ai|a ai|ai|a bot|a robot|human|real|alive)\b/.test(text)) return { intent: "identity" };
  if (/^(help|what can you (do|answer|tell me)|what do you (know|answer)|what can i ask|examples?)$/.test(text)) return { intent: "help" };
  // The daily briefing: the panel opens with one, and these words ask for it again.
  if (/^(?:give me (?:my |the )?(?:daily |morning )?briefing|my (?:daily |morning )?briefing|(?:daily |morning )?briefing|brief me|start my day|plan my day|today'?s plan)$/.test(text)) return { intent: "briefing" };
  // Bare "status" is the day; "status of task 2" names one thing and must fall through to it.
  if (/how('s| is| are)? (the team|things|it going|everyone)(?!(?: with| about)\b)|team status|^status(?: (?:update|report))?$|^status of (?:the )?(?:team|company|board|everything)$|day (report|summary)|what('s| is) (going on|happening|new|the latest)( today)?$|^what's new$|^anything new$|wrap ?up|daily summary|^summary$|today in short|how did today go|give me a (status|update|report)$|^today$|^today's (report|update|summary)$|^is everything (ok|okay|fine|good|alright)( with .+)?$|^everything (ok|okay|fine|good|alright)( today)?$|^(show|list) (me )?(the )?(today'?s )?check-?ins( today)?$|^check-?ins( today)?$/.test(text)) return { intent: "status" };
  // What moved on the board — today, or a day the question names. "What happened to X" is a
  // question about one thing, not about the board, so it must not land here.
  if (/what changed(?! to\b)|what happened(?! to\b)|what'?s new( on the board)?( today)?|any changes|happenings|board (activity|changes|news)|changes? (today|this week|yesterday|on the board)|summarize( (yesterday|today))?|yesterday'?s (report|summary|update)|report for (yesterday|today)/.test(text)) return { intent: "changes" };
  if (/who (has|have|did|had)?\s*n(o|')t|who (is|hasn'?t|has not|didn'?t|did not|hasn't) (updated|checked|replied|sent|responded|answered)|who('?s| is) (pending|outstanding|quiet|behind|slacking)|missing updates|updates? (are )?pending|anyone (who )?(has not|hasn'?t|didn'?t) (updated|replied|responded)|who still (needs?|hasn'?t)|(?:is |are )?anyone (?:behind|late|outstanding)|behind on updates/.test(text)) return { intent: "missing" };
  if (/what (should|do|can) i (watch|know|do today|look at|focus on|handle|prioriti[sz]e)|anything i should|your (read|take)|my read|^read$|what('s| is) (important|risky|the risk|urgent)|^risks?$|where do you see (problems|trouble)|what needs (my|your) (attention|judgement|decision)|what would you do|any (risks?|advice)|^advice$|most urgent|what'?s urgent|top priority|what should (i|we) do (first|now|next)|what (do|should) i do next|what to (do|start) first|biggest risk/.test(text)) return { intent: "read" };
  if (/(what did|what do|what has|what's) (the team|they|everyone|people|the guys) (say|saying|been saying)|team chat|chat (summary|digest|update|report|news|messages)|what('s| is) (going on|happening) in (the |our )?chat|say in (the |our )?chat|^chat$|anything in (the )?chat|^any new (messages|texts|notifications)$|^new messages?$/.test(text)) return { intent: "chat" };
  if (/what('s| is)? ?(is )?(blocking|blocked|stuck|holding (us|the team|things)|holding (us|the team|things) up)|who('s| is)? ?(is )?(blocked|stuck)|^blockers?$|any (blockers?|problems?|issues?|trouble)|anything (blocked|stuck|blocking|wrong)|is (anyone|anybody|someone) (blocked|stuck)|what('s| is) (wrong|the matter|the problem)|(?:which|what) (?:tasks?|items?|things?) (?:are |is )?(?:blocked|stuck)/.test(text)) return { intent: "blockers" };
  if (/who('s| is)? ?(is )?(on leave|away|off (today|tomorrow|this week|on \w+day)|out|off)|on leave|days? off|^away$|^leave$|who is out|anyone (on leave|away|off)|vacation|who is sick/.test(text)) return { intent: "away" };
  if (/what('s| is)? ?(is )?(due|overdue|late|coming up|coming this week|next)|due (today|tomorrow|this week|soon|on \w+day|next week)|^deadlines?$|^overdue$|what is coming|what have we got due|anything (due|overdue|late)|upcoming|^due$|(?:which|what) tasks? (?:are )?(?:overdue|late|behind)|(?:show|list|give) (?:me )?(?:the )?(?:overdue|late|due)(?: tasks?| things?| items?)?/.test(text)) return { intent: "due" };
  if (/what (was|got|has been|have been|did (we|the team|they) (get|finish|ship|deliver|do|achieve))|finished (today|this week|yesterday|last week)|done (today|this week|yesterday)|completed (today|this week|yesterday)|^done$|^finished$|what('s| is) done|anything (done|finished|completed)|how many[^]*\b(finish|finishes|finished|finishing|complete|completed|ship|shipped|close|closed)\b/.test(text)) return { intent: "done" };
  if (/\bmoney\b|invoices?|who owes|payments? (due|pending|waiting|outstanding|owed)|\bpayments\b|^payments$|outstanding|cash|billed|billing|unpaid|how much (is|do) (owed|they owe|we have coming)|how much (did we|do we|are we) (earn|make|bring in)|\bearnings?\b|\brevenue\b|\bincome\b|\bMRR\b|\bretainers?\b|(?:what|how much) do we charge/.test(text)) return { intent: "money" };
  if (/who (has|have|holds) (the )?(most|more)|who('s| is) (the )?(busiest|overloaded|swamped)|workload|how many (open )?tasks|tasks? per person|open tasks per|balance of work|who is doing (the )?(most|more)|furthest behind|most behind|most overdue|anyone (overloaded|swamped|buried)|too much work|who is behind|who is (idle|free|with (nothing|no work|no tasks) to do|not doing anything)|anyone (idle|free)( today)?|who has (nothing|no work|no tasks) to do/.test(text)) return { intent: "workload" };
  if (/who (should i|do you suggest i|would you) praise|whom should i praise|who'?s doing well|who is doing well|who (is|was) performing|star of (the|this) (day|week)|who deserves|who did well|who is (the )?(best|top performer)|^praise\b|^kudos to\b|^well done to\b|^good job to\b/.test(text)) return { intent: "praise" };
  // The board as a whole, plural: "how is the website project going" stays a question about one project.
  if (/^(?:how are|how'?s|what(?:'| i)s(?: the status of)?|show(?: me)?|list|give me(?: an overview of)?|tell me about|all(?: the)?) (?:the |our )?projects\b|^projects$|projects (?:status|overview|going|update|health)|(?:which|what) projects\b/.test(text)) return { intent: "projects" };
  return null;
}

/** The thing a question is about, once the question words are taken off: "how is Mehedi doing" gives "Mehedi". Exported so the wording can be checked in one place. */
export function subjectOf(raw: string): string {
  let text = raw.trim().replace(/[?!.]+$/, "");
  const leads =
    /^(?:please|can you|could you|hey|hi|hello|gonok|chitti|and|also|then)\b[\s,]*|^(?:review|tell me about|what about|how about|what happened to|what('| i)s wrong with|what went wrong with|what do we know about|what is the status of|what's the status of|status of|what should i (do|know) about|what do i do about|how do i handle|what do you think about|what do you think of|how is|how's|how are|what is|what's|who is|who's|who are|what did|what do|what does|what has|what have|tell me|show me|about|on|the|a|an|is|are|when is|when was|when will|where is|who is on|who owns|who has)\s+/i;
  for (let i = 0; i < 14; i += 1) {
    const next = text.replace(leads, "");
    if (next === text) break;
    text = next;
  }
  const tail =
    /^(.*?)(?:\s+\b(?:doing|working|up|to|today|tomorrow|tonight|now|right|at|the|moment|this|week|month|year|last|next|on|do|did|does|done|say|said|write|finish|finished|complete|completed|deliver|delivered|work|progress|update|updates|status|need|needs|look|looking|going)\b)+\s*$/i;
  for (let i = 0; i < 6; i += 1) {
    const m = tail.exec(text);
    if (!m || !m[1].trim() || m[1].trim() === text.trim()) break;
    text = m[1].trim();
  }
  // "task 12" is a number, not a title; "website project" is a project called "website";
  // "Acme's status" is about Acme — the owner's way of saying it keeps the possessive.
  return text
    .replace(/\btasks?\s+#?(\d+)\b/i, "$1")
    .replace(/\s+\b(?:project|projects|client|clients|team|teammate|member)\b\s*$/i, "")
    .replace(/\s*['’]s\b/gi, " ")
    .replace(/\bs['’]\b/gi, " ")
    .replace(/^(?:the|a|an)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A short question that clearly leans on the previous answer: "why?", "what should I do about it?", "who is on it?". */
const leansOnContext = (raw: string) => {
  const t = raw.toLowerCase().replace(/[?!.]+$/, "").trim();
  if (/^(why|and|so|ok|okay|more|go on|continue|tell me more|what else|anything else|what now)\b/.test(t)) return true;
  // "this week", "that day" are time phrases, not a reference to the last answer — "how did
  // we finish this week" is a question in its own right.
  const ref = t.replace(/\b(?:this|that)\s+(?:week|month|year|day|days|morning|afternoon|evening|night|time)\b/g, "");
  return /\b(it|its|that|this|them|their|they|he|she|his|her)\b/.test(ref) && wordsOf(t).length <= 4;
};

/** Intents whose answers honour a date window — "and tomorrow?" can re-run them on the new day. */
const WINDOWED = new Set<GonokIntent>(["away", "due", "done", "changes", "member"]);

/**
 * A follow-up that names nothing but a new window: "what about tomorrow?", "and last week?".
 * Re-runs the previous intent on that window — the multi-turn habit a virtual assistant has.
 * Returns null for anything that is not purely a window, so real questions start fresh.
 */
function windowFollowup(raw: string, today: string, prev: string | null | undefined): GonokIntent | null {
  if (!prev || !WINDOWED.has(prev as GonokIntent)) return null;
  const t = raw.toLowerCase().replace(/[?!.]+$/, "").trim();
  const rest = t.replace(/^(?:what about|how about|and|also|then|ok|okay|so)\s+(?:the\s+)?/i, "").trim();
  if (!rest || rest.split(/\s+/).length > 4) return null;
  // "tomorrow for Sadia" is about a person, not a window.
  if (/\b(?:for|with|about)\b/.test(rest)) return null;
  return dateWindow(rest, today) ? (prev as GonokIntent) : null;
}

/** The follow-up chips under an answer — each one is a question the router answers as written. */
function suggestsFor(intent: GonokIntent, subject?: GonokSubject): string[] | undefined {
  if (subject) {
    if (subject.kind === "member") return [`What did ${first(subject.name)} do this week`, "What should I watch today"];
    if (subject.kind === "task") return ["What should I do about it", "What is due this week"];
    return ["What changed today", "What should I watch today"];
  }
  switch (intent) {
    case "briefing":
    case "changes":
      return ["What should I watch today", "Who has not updated yet"];
    case "greeting":
    case "identity":
    case "help":
      return ["Give me my briefing", "How is the team doing"];
    case "status":
    case "read":
    case "away":
      return ["Who has not updated yet", "What is due this week"];
    case "missing":
    case "workload":
      return ["Check in with the team", "What did the team say"];
    case "blockers":
    case "due":
      return ["What should I watch today", "What was finished today"];
    case "done":
    case "projects":
      return ["What is due this week", "What changed today"];
    case "chat":
      return ["What should I watch today", "Who has not updated yet"];
    case "money":
      return ["Who has the most open tasks", "What should I watch today"];
    case "praise":
      return ["Who has the most open tasks", "Check in with the team"];
    case "action":
      return ["What changed today", "Who has not updated yet"];
    case "task":
    case "client":
    case "project":
      return ["What changed today", "What is due this week"];
    case "unknown":
      return ["How is the team doing", "What should I watch today"];
    default:
      return undefined;
  }
}

/**
 * The daily briefing: the panel opens with it, and "give me my briefing" asks for it again.
 * Three short lines — what is behind, who has not reported, what is blocked — so the owner
 * knows their day before they have typed anything.
 */
export async function gonokBriefing(s: Settings): Promise<Omit<GonokAnswer, "intent">> {
  await ensureDb();
  const now = zonedNow(s.timezone);
  const today = now.date;
  const owner = first(s.ownerName) || "there";
  const report = await getDayReport(s, today);
  const behind = report.openTasks.filter((t) => t.dueDate && t.dueDate < today);
  const dueToday = report.openTasks.filter((t) => t.dueDate === today);
  const lines: string[] = [`${greetingFor(now.minutes)}, ${owner}. Here is your day.`];
  const work: string[] = [];
  if (behind.length) work.push(`${behind.length} behind — "${clip(behind[0].title, 60)}" ${duePhrase(behind[0].dueDate, today)}`);
  if (dueToday.length) work.push(`${dueToday.length} due today${behind.length ? "" : ` — "${clip(dueToday[0].title, 60)}"`}`);
  lines.push(work.length ? work.join(" · ") : "Nothing overdue, nothing due today.");
  // On a day nobody is expected to report, the missing line would only read as blame.
  if (parseWorkdays(s.workdays).includes(weekdayOf(today))) {
    lines.push(
      report.missing.length
        ? `No update yet from ${andList(report.missing.map((m) => first(m.member.name)))}.`
        : "Everyone has reported in.",
    );
  }
  const blocked = report.openTasks.filter((t) => /^blocked$/i.test(t.status));
  if (blocked.length) lines.push(`Blocked: "${clip(blocked[0].title, 60)}", ${ownersOf(blocked[0])}.`);
  return {
    answer: sanitizeHumanText(paragraphs(lines)),
    links: [
      { label: "Open the task board", href: "/tasks" },
      { label: "Open the Team page", href: "/team" },
    ],
    suggests: suggestsFor("briefing"),
  };
}

/**
 * The owner's question, answered from the board, then read through Chitti's memory: what the owner
 * asked Chitti to keep in mind about the same thing is attached, their standing decisions join
 * "what should I watch", and a preference for short answers is honoured.
 */
export async function askGonok(
  s: Settings,
  raw: string,
  context?: GonokSubject | null,
  opts: { confirm?: boolean; previousIntent?: GonokIntent | null } = {},
): Promise<GonokAnswer> {
  await ensureDb();

  // --- Gonok's learning loop -------------------------------------------------
  // "teach: <question> => <answer>" files an answer for a question the board cannot answer;
  // asking it again serves what was taught. Teaching the same question again replaces it.
  const teachMatch = /^\s*teach\s*:\s*([\s\S]+?)\s*(?:=>|→|--|—)\s*([\s\S]+?)\s*$/i.exec(raw);
  if (teachMatch) {
    const question = teachMatch[1].trim();
    const answer = teachMatch[2].trim();
    const stored = await teach(question, answer);
    if (!stored) {
      return {
        intent: "learned",
        answer: sanitizeHumanText("I need a real question and a real answer: teach: <question> => <the answer>"),
        links: [],
      };
    }
    return {
      intent: "learned",
      answer: sanitizeHumanText(`Learned. Next time you ask "${question}" I will answer: ${answer}`),
      links: [{ label: "Open Memory", href: "/memory" }],
    };
  }
  // "unlearn: <question>" takes back one taught answer.
  const unlearnMatch = /^\s*unlearn\s*:\s*([\s\S]+?)\s*$/i.exec(raw);
  if (unlearnMatch) {
    const question = unlearnMatch[1].trim();
    if (!opts.confirm) {
      return {
        intent: "learned",
        answer: sanitizeHumanText(`Forget what I learned about "${question}"? It is gone for good once you confirm.`),
        links: [{ label: "Open Memory", href: "/memory" }],
        needsConfirm: true,
      };
    }
    const gone = await unlearn(question);
    return {
      intent: "learned",
      answer: sanitizeHumanText(
        gone ? `Forgotten what I learned about "${question}".` : `I had nothing learned about "${question}".`,
      ),
      links: [],
    };
  }
  // What the loop holds, said out loud — including the questions still waiting to be taught.
  const learnsAbout = raw.toLowerCase().replace(/[?!.]+$/, "").trim();
  if (/^(what have you learned|what have you been taught|what did you learn|what do you know about yourself|your learning)$/.test(learnsAbout)) {
    const st = await learnedStats();
    const lines = [
      `I keep ${st.remembered} question${st.remembered === 1 ? "" : "s"} I have understood, ${st.taught} answer${st.taught === 1 ? "" : "s"} you taught me, and ${st.misses} question${st.misses === 1 ? "" : "s"} waiting to be taught.`,
    ];
    if (st.used) lines.push(`What I learned has answered ${st.used} question${st.used === 1 ? "" : "s"} so far.`);
    if (st.worthTeaching.length) {
      lines.push(
        "Asked more than once and still unanswered — worth teaching:",
        ...st.worthTeaching.map(
          (w) => `"${w.question}" — asked ${w.timesUsed} times. Teach with: teach: ${w.question} => <the answer>`,
        ),
      );
    }
    if (st.missQuestions.length) {
      lines.push(
        "Waiting to be taught:",
        ...st.missQuestions.map((q) => `"${q}" — teach me with: teach: ${q} => <the answer>`),
      );
    }
    return { intent: "learned", answer: sanitizeHumanText(paragraphs(lines)), links: [] };
  }
  // --- end of the commands; the loop itself runs on every answer below. -------

  const memory = await listMemories(false);
  // "and tomorrow?" after a due list re-runs the due list on tomorrow: the previous intent,
  // the new window — a follow-up, not a new question.
  const today = zonedNow(s.timezone).date;
  const windowIntent = windowFollowup(raw, today, opts.previousIntent);
  let res =
    windowIntent && context
      ? ((await subjectById(s, context, today, raw)) ?? (await answerQuestion(s, raw, context, memory, windowIntent, opts.confirm)))
      : await answerQuestion(s, raw, context, memory, windowIntent, opts.confirm);
  if (res.intent === "unknown" && !leansOnContext(raw)) {
    // First a taught answer, then a question he has understood before in other words —
    // the same intent, re-run on today's board so the answer is never stale.
    const taught = await takeTaught(raw);
    if (taught) {
      res = { intent: "learned", answer: sanitizeHumanText(taught), links: [] };
    } else {
      const remembered = await takeParaphrase(raw);
      const forced = remembered ? await answerQuestion(s, raw, context, memory, remembered as GonokIntent) : null;
      if (forced && forced.intent !== "unknown") {
        res = forced;
      } else {
        const asked = await recordMiss(raw);
        // The brain notices its own recurring gaps: a question asked more than once gets a
        // push towards the one action that fixes it for good — the owner teaching it. The
        // unknown answer above already shows the exact teach command, so this only adds the nudge.
        if (asked >= 2) {
          res = {
            ...res,
            answer: sanitizeHumanText(
              paragraphs([res.answer, `That is ${asked} times now — teach it once and I will have it for good.`]),
            ),
          };
        }
      }
    }
  } else if (res.intent !== "unknown" && LEARNABLE.has(res.intent)) {
    // Every understood question is remembered: the paraphrase memory grows by itself, and a
    // miss becomes understood the moment the router does.
    await rememberQuestion(raw, res.intent);
  }
  if (res.intent === "learned") return res;
  if (res.intent === "remember" || res.intent === "forget") return res;
  // A command's reply already says what happened; memories would only bury it.
  if (res.intent === "action") return { ...res, suggests: suggestsFor("action") };

  if (res.intent === "recall") return res;
  // Memories are filed under a teammate, client or project; a task counts through its client or project.
  const about = res.subject && res.subject.kind !== "task" ? { kind: res.subject.kind, id: res.subject.id } : null;
  const recalled = scoreMemories(memory, raw, res.memoryOf ?? about, 4).filter((m) => m.kind !== "preference");
  const extra: string[] = [];
  if (recalled.length) extra.push(["From memory", ...memoryLines(recalled)].join("\n"));
  if (res.intent === "read") {
    const decisions = memory.filter((m) => m.kind === "decision" && !recalled.some((r) => r.id === m.id)).slice(0, 3);
    if (decisions.length) extra.push(["Your decisions", ...decisions.map((m) => m.text)].join("\n"));
  }
  const answer = extra.length ? sanitizeHumanText(paragraphs([res.answer, ...extra])) : res.answer;
  const links = extra.length && !res.links.some((l) => l.href === "/memory") ? [...res.links, { label: "Open Memory", href: "/memory" }] : res.links;
  return { ...res, answer: memoryStyle(memory).brief ? compactAnswer(answer, 3) : answer, links, suggests: suggestsFor(res.intent, res.subject) };
}

async function answerQuestion(
  s: Settings,
  raw: string,
  context: GonokSubject | null | undefined,
  memory: MemoryRow[],
  /** Set by the learning loop: an intent a remembered phrasing borrowed, run on today's board. */
  forceIntent?: GonokIntent | null,
  /** The owner confirmed a destructive command — it may run now. */
  confirm?: boolean,
): Promise<GonokAnswer> {
  const today = zonedNow(s.timezone).date;
  const owner = first(s.ownerName) || "there";
  // Chitti's memory: keep, let go, or say what is kept. Read before anything can be mistaken for a
  // question about a person ("what do you remember about Rakib" is about the memory, not Rakib's day).
  const trimmed = raw.trim();
  const parsed = parseOwnerCommand(raw, today);
  if (parsed.type === "remember") {
    const kept = await createMemory({ text: parsed.text, source: "gonok" });
    return {
      intent: "remember",
      answer: sanitizeHumanText(paragraphs([`Kept in mind${kept.subjectName ? ` about ${kept.subjectName}` : ""}: ${kept.text}`, "I will bring it up when you ask about this, here and on WhatsApp."])),
      links: [{ label: "Open Memory", href: "/memory" }],
    };
  }
  if (parsed.type === "recall") return { intent: "recall", answer: await memoryRecallText(parsed.about), links: [{ label: "Open Memory", href: "/memory" }] };
  if (parsed.type === "forget") {
    if (!parsed.query) return { intent: "forget", answer: "What should I forget? Tell me, for example: forget that Acme prefers email.", links: [{ label: "Open Memory", href: "/memory" }] };
    if (!confirm) {
      return {
        intent: "forget",
        answer: sanitizeHumanText(`Forget everything I keep about "${clip(parsed.query, 80)}"? It cannot be undone once you confirm.`),
        links: [{ label: "Open Memory", href: "/memory" }],
        needsConfirm: true,
      };
    }
    const gone = await forgetMemories(parsed.query);
    return {
      intent: "forget",
      answer: sanitizeHumanText(paragraphs([gone.length ? `Forgotten. I am no longer keeping ${gone.length === 1 ? "this" : `these ${gone.length}`} in mind:` : `I was not keeping anything about "${parsed.query}".`, ...gone.map((g) => g.text)])),
      links: [{ label: "Open Memory", href: "/memory" }],
    };
  }

  // "Who is blocked and what is due": two questions in one. Tried before single-question
  // recognition, because the whole sentence usually matches the first half's pattern and
  // would otherwise silently drop the second half.
  const parts = raw.split(/\s+(?:and|also|plus)\s+/i).map((p) => p.trim()).filter((p) => p.split(/\s+/).length >= 2);
  if (parts.length === 2) {
    const intents = parts.map((p) => parseGonokQuestion(p)?.intent);
    if (intents[0] && intents[1] && intents[0] !== intents[1]) {
      const [a, b] = await Promise.all([answerQuestion(s, parts[0], undefined, memory), answerQuestion(s, parts[1], undefined, memory)]);
      return { intent: intents[0], answer: `${a.answer}\n\n${b.answer}`, links: [...a.links, ...b.links] };
    }
  }

  // A command wins over the keywords inside it: "assign Rafi to update the invoice" is an
  // assign, not a money question, and "tell Sadia what is due" is a message, not the due list.
  // Two shapes stay questions: "tell me about Rafi" (about a person) and "give me a status"
  // (the question phrasings that open with a command verb).
  const quick = /^(?:send|text|message)\b/i.test(trimmed) ? "text" : /^(?:add|create|new)\b[^]*\btask\b/i.test(trimmed) ? "assign" : null;
  let cmdText = trimmed;
  if (parsed.type === "unknown" && quick === "assign") {
    // "add a task for Rafi to fix the login" reads as the assign command it is.
    cmdText = trimmed.replace(/^(?:add|create|new)\s+(?:a\s+|an\s+|the\s+)?task(?:\s+for)?[\s:-]*/i, "assign ");
  } else if (parsed.type === "unknown" && quick === "text") {
    // "send Rafi the report" / "send a message to Rafi: the report" → the tell command.
    cmdText = trimmed.replace(/^(?:send|text|message)\s+(?:a\s+(?:message|text)\s+)?(?:to\s+)?/i, "tell ");
  }
  const probe = parseOwnerCommand(cmdText, today);
  if (
    ACTIONABLE.has(probe.type) &&
    !/^tell me\b/i.test(trimmed) &&
    !/^ask me\b/i.test(trimmed) &&
    !/^give\b/i.test(trimmed)
  ) {
    const reply = await runOwnerCommand(s, cmdText, today);
    return { intent: "action", answer: sanitizeHumanText(reply), links: actionLinks(probe.type) };
  }

  const direct = forceIntent ? { intent: forceIntent } : parseGonokQuestion(raw);
  switch (direct?.intent) {
    case "greeting": {
      const t = raw.toLowerCase().replace(/[?.!\s]+$/, "").trim();
      if (/^(?:ok(?:ay)? )?(?:thank you|thanks|ty|cheers)\b/.test(t))
        return { intent: "greeting", answer: sanitizeHumanText(`You are welcome, ${owner}. Ask me about the team whenever you are ready.`), links: [] };
      if (/^(?:bye|goodbye|see you|good night)\b/.test(t))
        return { intent: "greeting", answer: sanitizeHumanText(`Goodbye, ${owner}. I will be right here when you are back.`), links: [] };
      return { intent: "greeting", answer: sanitizeHumanText(`Hello ${owner}. Ask me about your team in plain words, for example what you should watch today, who is blocked, what is due this week, or how someone is doing.`), links: [] };
    }
    case "identity":
      return {
        intent: "identity",
        answer: sanitizeHumanText(
          paragraphs([
            `I am ${GONOK_NAME}, Chitti's answer desk.`,
            "Chitti keeps track of your team's work, updates, tasks, money and team chat, keeps what you ask it to remember, and I answer your questions from all of that. Nothing is guessed and nothing comes from outside: if Chitti does not know it, I say so.",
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
    case "briefing":
      return { intent: "briefing", ...(await gonokBriefing(s)) };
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
      return { intent: "away", ...(await awayAnswer(s, today, raw)) };
    case "due":
      return { intent: "due", ...(await dueAnswer(s, today, raw)) };
    case "done":
      return { intent: "done", ...(await doneAnswer(s, today, raw)) };
    case "money":
      return { intent: "money", ...(await moneyAnswer(today, raw)) };
    case "workload":
      return { intent: "workload", ...(await workloadAnswer(s, today, raw)) };
    case "projects":
      return { intent: "projects", ...(await projectsAnswer(today)) };
    case "changes":
      return { intent: "changes", ...(await changesAnswer(s, today, raw)) };
    case "praise":
      return { intent: "praise", ...(await praiseAnswer(s, today, raw)) };
    default:
      break;
  }

  // Something the owner wants done rather than known: the early probe skipped the question
  // shapes ("tell me about Rafi"), and this second gate keeps the late one honest too.
  const asksAboutIt = /^tell me\b/i.test(trimmed);
  if (!asksAboutIt && ACTIONABLE.has(probe.type)) {
    const reply = await runOwnerCommand(s, cmdText, today);
    return { intent: "action", answer: sanitizeHumanText(reply), links: actionLinks(probe.type) };
  }

  // A question about one thing: a task, a teammate, a client or a project, named in the question.
  // "task 12" resolves to the bare number, which wordsOf drops — digits still count as a subject.
  const subject = subjectOf(raw);
  if (subject && (wordsOf(subject).length || /^\d+$/.test(subject))) {
    const named = await answerSubject(s, subject, today, raw);
    if (named) return named;
  }

  // Otherwise, a follow-up on whatever the last answer was about.
  if (context && leansOnContext(raw)) {
    const again = await subjectById(s, context, today, raw);
    if (again) return again;
  }

  // The board has nothing, but the owner may have told Chitti about it.
  const byWords = scoreMemories(memory, raw, null, 3);
  if (byWords.length)
    return {
      intent: "recall",
      answer: sanitizeHumanText(paragraphs([`The board has nothing on that. What you told me:`, ...memoryLines(byWords)])),
      links: [{ label: "Open Memory", href: "/memory" }],
    };
  return unknownAnswer(subject, raw);
}

type Partial = { answer: string; links: GonokLink[]; subject?: GonokSubject; memoryOf?: { kind: "member" | "client" | "project"; id: number } };

/** The commands Chitti carries out on WhatsApp — Gonok runs the very same pipeline for them. */
const ACTIONABLE = new Set<string>(["checkin", "nudge", "tell", "assign", "polish", "remind", "text"]);

/** Where to go after a command ran: the page the thing lives on. */
const actionLinks = (type: string): GonokLink[] => {
  switch (type) {
    case "assign":
      return [{ label: "Open the task board", href: "/tasks" }];
    case "tell":
    case "text":
      return [{ label: "Open Messages", href: "/messages" }];
    case "checkin":
    case "nudge":
      return [{ label: "Open the Team page", href: "/team" }];
    case "remind":
      return [{ label: "Open your notes", href: "/owner" }];
    default:
      return [];
  }
};

function unknownAnswer(subject: string, raw: string): GonokAnswer {
  const name = subject.trim();
  if (leansOnContext(raw))
    return {
      intent: "unknown",
      answer: sanitizeHumanText("I am not sure what that refers to. Ask me about a task, a teammate, a client or a project first, then ask what you should do about it."),
      links: [],
    };
  const named = name && /^[A-Za-z][\w' -]*$/.test(name) ? `I could not find a task, a teammate, a client or a project called "${clip(name, 60)}" in what Chitti knows.` : "I could not find that in what Chitti knows.";
  return {
    intent: "unknown",
    answer: sanitizeHumanText(
      paragraphs([
        named,
        "You can ask me about the team today, what to watch, who has not updated, who is blocked or away, what is due, what was finished, what changed today, what the team said in the chat, who has the most work, who is doing well, a task, a teammate, a client or a project by name, or who owes you money.",
        `Teach me this one and I will keep it: teach: ${clip(raw, 80)} => <the answer>`,
      ]),
    ),
    links: [],
  };
}

/** Resolve a named subject: a teammate, a client, a project or a task, by name or number. */
async function answerSubject(s: Settings, subject: string, today: string, raw: string): Promise<GonokAnswer | null> {
  // "acme brand refresh" is the task, even though "acme" alone would be the client.
  const task = await findTaskLoose(subject);
  if (task && task.hits >= 2) return { intent: "task", ...(await taskAnswer(s, task.task, today)) };
  const member = await findMemberLoose(subject);
  if (member) return { intent: "member", ...(await memberAnswer(s, member, today, raw)) };
  const client = await findClientLoose(subject);
  if (client) return { intent: "client", ...(await clientAnswer(client, today)) };
  const project = await findProjectLoose(subject);
  if (project) return { intent: "project", ...(await projectAnswer(project, today)) };
  if (task) return { intent: "task", ...(await taskAnswer(s, task.task, today)) };
  return null;
}

/** The previous subject again, answering the part of it the follow-up asks about. */
async function subjectById(s: Settings, context: GonokSubject, today: string, raw: string): Promise<GonokAnswer | null> {
  if (context.kind === "task") {
    const task = await findTaskForReview(String(context.id));
    if (!task) return null;
    const t = raw.toLowerCase();
    const full = await taskAnswer(s, task, today);
    if (/who|whose|owner|assign|whose|on it/.test(t) && !/when|due/.test(t)) {
      const owners = await db
        .select({ name: members.name })
        .from(taskAssignees)
        .innerJoin(members, eq(members.id, taskAssignees.memberId))
        .where(eq(taskAssignees.taskId, task.id))
        .orderBy(asc(taskAssignees.id));
      const names = owners.length ? owners.map((o) => first(o.name)) : task.assigneeName ? [first(task.assigneeName)] : [];
      return {
        intent: "task",
        ...full,
        answer: sanitizeHumanText(paragraphs([`"${task.title}"`, names.length ? `${andList(names)} ${names.length === 1 ? "has" : "have"} it${task.status === "done" ? ", and it is done" : ""}.` : "Nobody has it yet."])),
      };
    }
    if (/when|due|deadline|how long/.test(t)) {
      return { intent: "task", ...full, answer: sanitizeHumanText(paragraphs([`"${task.title}"`, `Due: ${dueLabel(task.dueDate, today)}. Status: ${statusLabel(task.status)}.`])) };
    }
    if (/why|worr|risk|problem|concern|wrong/.test(t)) {
      const [head, ...rest] = full.answer.split("\n");
      const at = rest.findIndex((line) => /^What worries me/.test(line));
      return { intent: "task", ...full, answer: sanitizeHumanText(paragraphs([head, at >= 0 ? rest.slice(at).join("\n") : "Nothing worries me about this one."])) };
    }
    return { intent: "task", ...full };
  }
  if (context.kind === "member") {
    const [m] = await db.select().from(members).where(eq(members.id, context.id)).limit(1);
    return m ? { intent: "member", ...(await memberAnswer(s, m, today, raw)) } : null;
  }
  if (context.kind === "client") {
    const c = await findClientLoose(context.name);
    return c ? { intent: "client", ...(await clientAnswer(c, today)) } : null;
  }
  const p = await findProjectLoose(context.name);
  return p ? { intent: "project", ...(await projectAnswer(p, today)) } : null;
}

/** A teammate whose name matches the question's words, exactly or within one typo. */
async function findMemberLoose(query: string): Promise<Awaited<ReturnType<typeof activeMembers>>[number] | null> {
  const exact = await findMemberByName(query.split(/\s+/)[0]);
  if (exact.member) return exact.member;
  const words = wordsOf(query).filter((w) => w.length >= 4);
  if (!words.length) return null;
  const team = await activeMembers();
  const hits = team.filter((m) => words.some((w) => matchesWord(m.name.toLowerCase().split(/\s+/), w)));
  return hits.length === 1 ? hits[0] : null;
}

async function findTaskLoose(query: string): Promise<{ task: TaskWithAssignee; hits: number } | null> {
  const q = query.trim();
  if (!q) return null;
  if (/^\d+$/.test(q)) {
    const byNumber = await findTaskForReview(q);
    return byNumber ? { task: byNumber, hits: 99 } : null;
  }
  const words = wordsOf(q);
  if (!words.length) return null;
  const rows = await db
    .select({ task: tasks, assigneeName: members.name, project: projects.name, client: clients.name })
    .from(tasks)
    .leftJoin(members, eq(members.id, tasks.assigneeId))
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(clients, eq(clients.id, tasks.clientId));
  let best: { row: (typeof rows)[number]; score: number; hits: number } | null = null;
  let ties = 0;
  for (const row of rows) {
    const name = `${row.task.title} ${row.project ?? ""} ${row.client ?? ""}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const hits = words.filter((w) => matchesWord(name, w));
    // One hit is enough only when it is a distinctive word; "the" or "open" never is.
    const score = hits.length + (hits.some((w) => w.length >= 5) ? 1 : 0);
    if (hits.length >= 2 || (hits.length === 1 && hits[0].length >= 5)) {
      if (!best || score > best.score) {
        best = { row, score, hits: hits.length };
        ties = 1;
      } else if (score === best.score) ties += 1;
    }
  }
  if (!best || ties > 1) return null;
  return { task: { ...best.row.task, assigneeName: best.row.assigneeName, assignees: [] }, hits: best.hits };
}

type ClientRow = Awaited<ReturnType<typeof activeClients>>[number];

async function findClientLoose(query: string): Promise<ClientRow | null> {
  const words = wordsOf(query);
  if (!words.length) return null;
  const list = await activeClients();
  const full = list.find((c) => c.name.toLowerCase() === query.toLowerCase());
  if (full) return full;
  const hits = list.filter((c) => words.some((w) => matchesWord(c.name.toLowerCase().split(/\s+/), w)));
  return hits.length === 1 ? hits[0] : null;
}

async function findProjectLoose(query: string): Promise<{ id: number; name: string; clientId: number | null; leadId: number | null; status: string; dueDate: string | null } | null> {
  const words = wordsOf(query);
  if (!words.length) return null;
  const list = await db.select().from(projects);
  const hits = list.filter((p) => words.some((w) => matchesWord(p.name.toLowerCase().split(/\s+/), w)));
  return hits.length === 1 ? hits[0] : null;
}

async function blockersAnswer(s: Settings, today: string): Promise<Partial> {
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

/** The owner of a task the way a person says it: "Mehedi", "Mehedi and Sumaiya", "nobody yet". */
function ownersOf(t: TaskWithAssignee): string {
  const names = t.assignees?.length ? t.assignees.map((a) => first(a.name)) : t.assigneeName ? [first(t.assigneeName)] : [];
  return names.length ? andList(names) : "nobody yet";
}

async function awayAnswer(_s: Settings, today: string, raw: string): Promise<Partial> {
  const [team, notes] = await Promise.all([activeMembers(), openChatNotes(today, 100)]);
  const window = dateWindow(raw, today);
  const lines: string[] = [];
  const listed = new Set<number>();
  // A day asked about ("friday"): who is away then. No day: who is away now.
  const day = window?.from ?? today;
  for (const m of team) {
    if (!m.leaveUntil) continue;
    // Leave runs up to a last day, so the day asked about has to fall inside it.
    const away = window ? day <= m.leaveUntil : isMemberOnLeave(m, today);
    if (!away) continue;
    listed.add(m.id);
    lines.push(`${m.name}: on leave${m.leaveUntil !== today ? ` until ${formatDay(m.leaveUntil)}` : " today"}${m.leaveReason ? `, ${m.leaveReason}` : ""}`);
  }
  for (const n of notes.filter((x) => x.kind === "away" && (x.memberId === null || !listed.has(x.memberId)))) {
    // A note knows the day it is for, or only the day it was said.
    const noteDay = n.date ?? n.createdAt.slice(0, 10);
    if (window && noteDay !== window.from) continue;
    // Without a day, today's leave and what is coming in the next two days are both worth knowing.
    if (!window && noteDay > addDays(today, 2)) continue;
    lines.push(`${first(n.memberName)}: ${window ? formatDay(noteDay) : relativeDay(noteDay, today)}${!window && noteDay > today ? " (upcoming)" : ""} (${clip(n.text, 70)})`);
  }
  const none = window ? `Nobody is away ${window.label}.` : "Nobody is away today.";
  return {
    answer: sanitizeHumanText(paragraphs([lines.length ? (window ? `Away ${window.label}` : "Away") : none, lines.join("\n")])),
    links: [{ label: "Open the Team page", href: "/team" }],
  };
}

async function dueAnswer(s: Settings, today: string, raw: string): Promise<Partial> {
  const report = await getDayReport(s, today);
  // "What is overdue" asks about late work only — not the week coming up behind the answer.
  if (/\b(overdue|behind|late)\b/i.test(raw)) {
    const late = report.openTasks.filter((t) => t.dueDate && t.dueDate < today).sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1));
    return {
      answer: sanitizeHumanText(
        paragraphs([
          late.length ? "Overdue" : "Nothing is overdue — no open task is past its date.",
          ...late.slice(0, 8).map((t) => `"${t.title}", ${ownersOf(t)}, ${duePhrase(t.dueDate, today)}`),
          late.length > 8 ? `${late.length - 8} more` : "",
        ].filter(Boolean)),
      ),
      links: [{ label: "Open the task board", href: "/tasks" }],
    };
  }
  // Without a day, the next 7 days, with whatever is already behind in front of it.
  const window = dateWindow(raw, today) ?? { from: addDays(today, -30), to: addDays(today, 7), label: "in the next 7 days" };
  const dated = report.openTasks.filter((t) => t.dueDate && t.dueDate >= window.from && t.dueDate <= window.to).sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1));
  const groups: string[] = [];
  const group = (heading: string, rows: TaskWithAssignee[]) => {
    if (!rows.length) return;
    groups.push([heading, ...rows.slice(0, 8).map((t) => `"${t.title}", ${ownersOf(t)}, ${duePhrase(t.dueDate, today)}`), rows.length > 8 ? `${rows.length - 8} more` : ""].filter(Boolean).join("\n"));
  };
  if (window.from === window.to) group("", dated);
  else {
    group("Already behind", dated.filter((t) => t.dueDate! < today));
    group("Due today", dated.filter((t) => t.dueDate === today));
    group("Coming up", dated.filter((t) => t.dueDate! > today));
  }
  return {
    answer: sanitizeHumanText(paragraphs([groups.length ? `Due ${window.label}` : `Nothing is due ${window.label}.`, ...groups])),
    links: [{ label: "Open the task board", href: "/tasks" }],
  };
}

async function doneAnswer(s: Settings, today: string, raw: string): Promise<Partial> {
  const report = await getDayReport(s, today);
  const window = dateWindow(raw, today);
  const from = window ? window.from : today;
  const to = window ? window.to : today;
  const earlier = await db
    .select({ title: tasks.title, completedDate: tasks.completedDate, assigneeName: members.name })
    .from(tasks)
    .leftJoin(members, eq(members.id, tasks.assigneeId))
    .where(and(eq(tasks.status, "done"), sql`${tasks.completedDate} >= ${from}`, sql`${tasks.completedDate} <= ${to}`))
    .orderBy(desc(tasks.completedDate))
    .limit(20);
  const said = report.submitted.flatMap((m) => (m.merged && m.merged.completed !== "None" ? [`${first(m.member.name)} said: ${clip(m.merged.completed, 100)}`] : []));
  const label = window?.label ?? "today";
  const groups = [
    earlier.length ? [`Finished ${label}`, ...earlier.map((t) => `"${t.title}"${t.assigneeName ? `, ${first(t.assigneeName)}` : ""}${earlier.length > 1 ? `, ${relativeDay(t.completedDate!, today)}` : ""}`)].join("\n") : "",
    said.length && from <= today && to >= today ? ["Said done in today's updates", ...said].join("\n") : "",
  ].filter(Boolean);
  return {
    answer: sanitizeHumanText(paragraphs([groups.length ? "" : `Nothing was marked finished ${label}.`, ...groups])),
    links: [{ label: "Open the task board", href: "/tasks" }],
  };
}

async function moneyAnswer(today: string, raw = ""): Promise<Partial> {
  const list = await activeClients();
  const money = summarizeMoney(list, today);
  const cash = (n: number) => `${money.symbol}${n.toLocaleString("en-US")}`;
  // "How much did we earn" asks about income, not debt: what the retainers on file bring in
  // comes first, and when none is set the answer says so instead of guessing a number.
  const aboutEarnings = /\b(earn|earning|earnings|made|make|income|revenue|mrr|retainer|charge)\b/i.test(raw);
  const earnings = aboutEarnings
    ? money.mrr > 0
      ? `Retainers bring in ${cash(money.mrr)} a month from ${money.mrrClients} client${money.mrrClients === 1 ? "" : "s"}${money.oneOffRetainers ? `, and ${money.oneOffRetainers} one-off retainer${money.oneOffRetainers === 1 ? "" : "s"} sit on file` : ""}.`
      : "No monthly retainer is set on any client yet, so nothing recurring is coming in."
    : "";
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
    answer: sanitizeHumanText(paragraphs([earnings, total, lines.join("\n")])),
    links: [{ label: "Open payments", href: "/payments" }],
  };
}

/** Who carries what: open tasks per person, heaviest first, with the late ones called out. */
async function workloadAnswer(s: Settings, today: string, raw: string): Promise<Partial> {
  const report = await getDayReport(s, today);
  const perPerson = new Map<string, { open: number; overdue: number }>();
  let shared = 0;
  for (const t of report.openTasks) {
    const owners = t.assignees?.length ? t.assignees.map((a) => first(a.name)) : t.assigneeName ? [first(t.assigneeName)] : [];
    if (owners.length > 1) shared += 1;
    for (const name of owners.length ? owners : ["Unassigned"]) {
      const row = perPerson.get(name) ?? { open: 0, overdue: 0 };
      row.open += 1;
      if (t.dueDate && t.dueDate < today) row.overdue += 1;
      perPerson.set(name, row);
    }
  }
  const rows = [...perPerson.entries()].sort((a, b) => b[1].open - a[1].open);
  const lines = rows.map(([name, r]) => `${name}: ${r.open} open${r.overdue ? ` (${r.overdue} overdue)` : ""}`);
  const heaviest = rows[0]?.[0];
  const asked = await findMemberLoose(raw);
  const askedRow = asked ? perPerson.get(first(asked.name)) : undefined;
  return {
    answer: sanitizeHumanText(
      paragraphs([
        asked && askedRow ? `${first(asked.name)} has ${askedRow.open} open ${askedRow.open === 1 ? "task" : "tasks"}${askedRow.overdue ? `, ${askedRow.overdue} of ${askedRow.overdue === 1 ? "it" : "them"} behind` : ""}.` : "",
        `${report.openTasks.length} open ${report.openTasks.length === 1 ? "task" : "tasks"} in total${shared ? `, ${shared} of them shared by more than one person` : ""}.`,
        lines.join("\n"),
        heaviest && rows.length > 1 ? `${heaviest} ${rows[0][1].open === rows[1][1].open ? "shares" : "has"} the most on their plate.` : "",
      ]),
    ),
    links: [{ label: "Open the task board", href: "/tasks" }],
  };
}

/** What moved on the board: the activity log, the finishes and the updates that came in — for today, or the day the question names. */
async function changesAnswer(s: Settings, today: string, raw: string): Promise<Partial> {
  const w = dateWindow(raw, today) ?? { from: today, to: today, label: "today" };
  const dayOf = (at: Date | string) => zonedNow(s.timezone, at instanceof Date ? at : new Date(at)).date;
  const [acts, finished, cameIn] = await Promise.all([
    db.select().from(activity).orderBy(desc(activity.createdAt)).limit(60),
    db
      .select({ title: tasks.title, completedDate: tasks.completedDate, assigneeName: members.name })
      .from(tasks)
      .leftJoin(members, eq(members.id, tasks.assigneeId))
      .where(and(eq(tasks.status, "done"), sql`${tasks.completedDate} >= ${w.from}`, sql`${tasks.completedDate} <= ${w.to}`))
      .orderBy(desc(tasks.completedDate))
      .limit(10),
    db
      .select({ name: members.name, status: updates.status })
      .from(updates)
      .innerJoin(members, eq(members.id, updates.memberId))
      .where(and(gte(updates.date, w.from), lte(updates.date, w.to)))
      .orderBy(asc(updates.id))
      .limit(20),
  ]);
  const board = acts.filter((a) => {
    const d = dayOf(a.createdAt);
    return d >= w.from && d <= w.to;
  }).slice(0, 10);
  const sections: string[] = [];
  if (finished.length)
    sections.push(
      ["Finished", ...finished.map((t) => `"${t.title}"${t.assigneeName ? `, ${first(t.assigneeName)}` : ""}${finished.length > 1 ? `, ${relativeDay(t.completedDate!, today)}` : ""}`)].join("\n"),
    );
  if (cameIn.length) sections.push(["Updates came in", ...cameIn.map((u) => `${first(u.name)}: ${u.status.toLowerCase()}`)].join("\n"));
  if (board.length) sections.push([w.label === "today" ? "On the board" : "Activity", ...board.map((a) => a.text)].join("\n"));
  return {
    answer: sanitizeHumanText(
      paragraphs([sections.length ? `What changed ${w.label}` : `Nothing changed ${w.label} — no finishes, no updates and nothing moved on the board.`, ...sections]),
    ),
    links: [{ label: "Open the dashboard", href: "/" }],
  };
}

/** Who is earning it this week: finishes and kudos since Monday, heaviest first. */
async function praiseAnswer(s: Settings, today: string, raw = ""): Promise<Partial> {
  const weekStart = addDays(today, -((weekdayOf(today) + 6) % 7));
  const dayOf = (at: Date | string) => zonedNow(s.timezone, at instanceof Date ? at : new Date(at)).date;
  const [finished, kudoRows] = await Promise.all([
    db
      .select({ name: members.name, title: tasks.title })
      .from(tasks)
      .innerJoin(taskAssignees, eq(taskAssignees.taskId, tasks.id))
      .innerJoin(members, eq(members.id, taskAssignees.memberId))
      .where(and(eq(tasks.status, "done"), sql`${tasks.completedDate} >= ${weekStart}`, sql`${tasks.completedDate} <= ${today}`))
      .orderBy(desc(tasks.completedDate))
      .limit(30),
    db
      .select({ reason: kudos.reason, fromName: kudos.fromName, createdAt: kudos.createdAt, name: members.name })
      .from(kudos)
      .innerJoin(members, eq(members.id, kudos.memberId))
      .orderBy(desc(kudos.id))
      .limit(40),
  ]);
  const per = new Map<string, { done: number; praise: { reason: string; from: string }[] }>();
  const row = (name: string) => {
    const r = per.get(name) ?? { done: 0, praise: [] };
    per.set(name, r);
    return r;
  };
  for (const f of finished) row(first(f.name)).done += 1;
  for (const k of kudoRows) {
    if (dayOf(k.createdAt) < weekStart) continue;
    row(first(k.name)).praise.push({ reason: k.reason, from: k.fromName });
  }
  // "Praise Rafi" is about Rafi: the same week, told for that person alone.
  const target = await findMemberLoose(raw);
  if (target) {
    const name = first(target.name);
    const mine = per.get(name);
    const bits = mine
      ? [mine.done ? `${mine.done} finished this week` : "", mine.praise.length ? `${mine.praise.length} kudo${mine.praise.length === 1 ? "" : "s"}: "${clip(mine.praise[0].reason, 80)}"` : ""].filter(Boolean)
      : [];
    return {
      answer: sanitizeHumanText(
        paragraphs([
          `How ${name} is doing this week (${formatDay(weekStart)} to ${formatDay(today)})`,
          bits.length ? `${name}: ${bits.join(", ")}` : `${name} has not finished a task or earned a kudo this week yet.`,
          bits.length ? "Praise lands from a teammate's page, where the kudos are kept." : "",
        ]),
      ),
      links: [{ label: "Open the Team page", href: "/team" }],
    };
  }
  const ranked = [...per.entries()].sort((a, b) => b[1].done + b[1].praise.length - (a[1].done + a[1].praise.length));
  const lines = ranked.map(([name, r]) => {
    const bits = [r.done ? `${r.done} finished this week` : "", r.praise.length ? `${r.praise.length} ${r.praise.length === 1 ? "kudo" : "kudos"}: "${clip(r.praise[0].reason, 80)}"` : ""].filter(Boolean);
    return `${name}: ${bits.join(", ")}`;
  });
  return {
    answer: sanitizeHumanText(
      paragraphs([
        lines.length ? `Who is doing well this week (${formatDay(weekStart)} to ${formatDay(today)})` : "Nobody has finished a task or earned a kudo this week yet — the board is quiet.",
        ...lines,
        lines.length ? `Praise lands from a teammate's page, where the kudos are kept.` : "",
      ]),
    ),
    links: [{ label: "Open the Team page", href: "/team" }],
  };
}

/** Every project at a glance: status, health and progress — the questions board behind them. */
async function projectsAnswer(today: string): Promise<Partial> {
  const rows = await listProjects(today);
  const open = rows.filter((p) => p.status !== "completed" && p.status !== "archived");
  const delivered = rows.length - open.length;
  const lines = open.slice(0, 8).map((p) => {
    const bits = [p.health.label, `${p.counts.progress}% done`];
    if (p.counts.overdue) bits.push(`${p.counts.overdue} overdue`);
    return `"${p.name}"${p.clientName ? ` (${p.clientName})` : ""}: ${bits.join(", ")}`;
  });
  if (open.length > 8) lines.push(`${open.length - 8} more`);
  return {
    answer: sanitizeHumanText(
      paragraphs([
        open.length
          ? `${open.length} project${open.length === 1 ? "" : "s"} open${delivered ? `, ${delivered} delivered` : ""}`
          : rows.length
            ? `No projects are open — ${delivered} delivered already.`
            : "No projects on the board yet.",
        ...lines,
      ]),
    ),
    links: [{ label: "Open the projects board", href: "/projects" }],
  };
}

async function taskAnswer(s: Settings, task: TaskWithAssignee, today: string): Promise<Partial> {
  const [review, owners, ctx] = await Promise.all([
    taskReviewText(s, task, today),
    db
      .select({ name: members.name })
      .from(taskAssignees)
      .innerJoin(members, eq(members.id, taskAssignees.memberId))
      .where(eq(taskAssignees.taskId, task.id))
      .orderBy(asc(taskAssignees.id)),
    db
      .select({ project: projects.name, client: clients.name })
      .from(tasks)
      .leftJoin(projects, eq(projects.id, task.projectId ?? -1))
      .leftJoin(clients, eq(clients.id, task.clientId ?? -1))
      .where(eq(tasks.id, task.id))
      .limit(1),
  ]);
  const ownerNames = owners.length ? owners.map((o) => first(o.name)) : task.assigneeName ? [first(task.assigneeName)] : [];
  const [head, ...rest] = review.split("\n");
  const facts = [
    `Status: ${statusLabel(task.status)}${task.status === "done" && task.completedDate ? `, finished ${relativeDay(task.completedDate, today)}` : ""}`,
    `Due: ${dueLabel(task.dueDate, today)}`,
    `Owner: ${ownerNames.length ? andList(ownerNames) : "nobody yet"}`,
    ctx[0]?.project ? `Project: ${ctx[0].project}` : "",
    ctx[0]?.client ? `Client: ${ctx[0].client}` : "",
  ].filter(Boolean);
  return {
    answer: sanitizeHumanText(paragraphs([head, facts.join("\n"), rest.join("\n")])),
    links: [{ label: "Open the task", href: `/tasks?task=${task.id}` }],
    subject: { kind: "task", id: task.id, name: task.title },
    memoryOf: task.projectId ? { kind: "project", id: task.projectId } : task.clientId ? { kind: "client", id: task.clientId } : undefined,
  };
}

type MemberRow = Awaited<ReturnType<typeof activeMembers>>[number];

async function memberAnswer(s: Settings, m: MemberRow, today: string, raw: string): Promise<Partial> {
  const report = await getDayReport(s, today);
  const day = report.members.find((x) => x.member.id === m.id);
  const since = addDays(today, -13);
  const window = dateWindow(raw, today);
  const historyFrom = window && window.from < today ? window.from : null;
  const wantsChat = /\b(chat|said|say|saying|wrote|written)\b/i.test(raw);
  const [[stats], notes, praise, history, finished, chatLines] = await Promise.all([
    db
      .select({ asked: sql<number>`count(*)::int`, responded: sql<number>`count(*) filter (where ${checkins.status} = 'responded')::int` })
      .from(checkins)
      .where(and(eq(checkins.memberId, m.id), gte(checkins.date, since))),
    openChatNotes(today, 100).then((all) => all.filter((n) => n.memberId === m.id)),
    db.select().from(kudos).where(eq(kudos.memberId, m.id)).orderBy(desc(kudos.id)).limit(1),
    historyFrom
      ? db
          .select()
          .from(updates)
          .where(and(eq(updates.memberId, m.id), gte(updates.date, historyFrom), lte(updates.date, window!.to)))
          .orderBy(desc(updates.date), desc(updates.id))
          .limit(14)
      : Promise.resolve([]),
    historyFrom
      ? db
          .select({ title: tasks.title, completedDate: tasks.completedDate })
          .from(tasks)
          .innerJoin(taskAssignees, eq(taskAssignees.taskId, tasks.id))
          .where(and(eq(taskAssignees.memberId, m.id), eq(tasks.status, "done"), gte(tasks.completedDate, historyFrom), lte(tasks.completedDate, window!.to)))
          .orderBy(desc(tasks.completedDate))
          .limit(10)
      : Promise.resolve([]),
    wantsChat
      ? db
          .select()
          .from(chatMessages)
          .where(and(eq(chatMessages.memberId, m.id), eq(chatMessages.authorKind, "member")))
          .orderBy(desc(chatMessages.id))
          .limit(4)
      : Promise.resolve([]),
  ]);
  const onLeave = isMemberOnLeave(m, today);
  // "Why is Rafi blocked?" wants the blockers themselves, not the whole profile again.
  const wantsBlocked = /\b(blocked|blocking|stuck|what('| i)s wrong|problem|why is|why was|why blocked)\b/i.test(raw) && !historyFrom;
  const whyLines: string[] = [];
  if (wantsBlocked) {
    if (day?.merged?.blockers && day.merged.blockers !== "None") whyLines.push(`From today's update: "${clip(day.merged.blockers, 140)}"`);
    for (const n of notes.filter((x) => x.kind === "blocker")) whyLines.push(`Said in the team chat: "${clip(n.text, 120)}"`);
    for (const t of (day?.openTasks ?? []).filter((x) => /^blocked$/i.test(x.status))) whyLines.push(`On the board: "${t.title}", ${duePhrase(t.dueDate, today)}`);
  }
  const blockedAnswer = wantsBlocked
    ? sanitizeHumanText(
        paragraphs([
          `${m.name}${m.role ? `, ${m.role}` : ""}`,
          whyLines.length
            ? ["Blocked by", ...whyLines].join("\n")
            : `I have nothing on ${first(m.name)} being blocked${day?.merged ? " in today's update" : day?.checkin?.sentAt ? " — today's update has not come in yet" : " — and there is no update in yet today"}.`,
        ]),
      )
    : null;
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
  const historyLines = history.map((u) => `${relativeDay(u.date, today)} (${formatDay(u.date)}): ${u.completed !== "None" ? clip(u.completed, 110) : u.status.toLowerCase()}`);
  const finishedLines = finished.map((t) => `"${t.title}", finished ${relativeDay(t.completedDate!, today)}`);
  // A window in the past is answered with what happened then, or an honest "nothing" that names the days.
  const pastWindow = historyFrom ? { from: historyFrom, to: window!.to, label: window!.label } : null;
  return {
    answer:
      blockedAnswer ??
      sanitizeHumanText(
      paragraphs([
        `${m.name}${m.role ? `, ${m.role}` : ""}${m.department ? ` (${m.department})` : ""}${onLeave ? `. On leave${m.leaveUntil ? ` until ${formatDay(m.leaveUntil)}` : ""}${m.leaveReason ? `, ${m.leaveReason}` : ""}` : ""}`,
        pastWindow
          ? historyLines.length || finishedLines.length
            ? [`What ${first(m.name)} did ${pastWindow.label} (${formatDay(pastWindow.from)} to ${formatDay(pastWindow.to)})`, ...historyLines, ...finishedLines].join("\n")
            : `No updates from ${first(m.name)} between ${formatDay(pastWindow.from)} and ${formatDay(pastWindow.to)}, and nothing marked finished.`
          : todayLine,
        pastWindow ? "" : work.join("\n"),
        open.length ? [`Open tasks (${open.length})`, ...open.slice(0, 6)].join("\n") : "No open tasks.",
        remembered.length ? ["In the team chat", ...remembered.slice(0, 3)].join("\n") : "",
        chatLines.length ? ["Said in the team chat", ...chatLines.map((c) => `"${clip(c.content, 90)}" (${formatDayClock(c.createdAt, s.timezone)})`)].join("\n") : "",
        stats?.asked ? `Last 14 days: ${stats.responded} of ${stats.asked} check-ins answered${day?.quality ? `, update quality ${day.quality.toFixed(1)} out of 5` : ""}.` : "",
        praise[0] ? `Latest appreciation: ${clip(praise[0].reason, 90)} (${praise[0].fromName})` : "",
      ]),
    ),
    links: [{ label: `Open ${first(m.name)}'s page`, href: `/team/${m.id}` }],
    subject: { kind: "member", id: m.id, name: m.name },
  };
}

async function clientAnswer(c: ClientRow, today: string): Promise<Partial> {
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
    subject: { kind: "client", id: c.id, name: c.name },
  };
}

async function projectAnswer(p: { id: number; name: string; clientId: number | null; leadId: number | null; status: string; dueDate: string | null }, today: string): Promise<Partial> {
  const rows = await db
    .select({ task: tasks, assignees: sql<string>`coalesce(string_agg(${members.name}, ', ' order by ${taskAssignees.id}), '')` })
    .from(tasks)
    .leftJoin(taskAssignees, eq(taskAssignees.taskId, tasks.id))
    .leftJoin(members, eq(members.id, taskAssignees.memberId))
    .where(eq(tasks.projectId, p.id))
    .groupBy(tasks.id)
    .orderBy(asc(tasks.status), asc(tasks.dueDate));
  const done = rows.filter((r) => r.task.status === "done");
  const open = rows.filter((r) => r.task.status !== "done");
  const [[client], [lead]] = await Promise.all([
    p.clientId ? db.select({ name: clients.name }).from(clients).where(eq(clients.id, p.clientId)).limit(1) : [],
    p.leadId ? db.select({ name: members.name }).from(members).where(eq(members.id, p.leadId)).limit(1) : [],
  ]);
  const late = open.filter((r) => r.task.dueDate && r.task.dueDate < today);
  return {
    answer: sanitizeHumanText(
      paragraphs([
        `${p.name}${client ? `, for ${client.name}` : ""}${p.status !== "active" ? ` (${statusLabel(p.status)})` : ""}`,
        rows.length ? `Progress: ${done.length} of ${rows.length} ${rows.length === 1 ? "task" : "tasks"} finished` : "No tasks yet.",
        p.dueDate ? `Due: ${dueLabel(p.dueDate, today)}` : "",
        lead ? `Lead: ${lead.name}` : "",
        open.length ? [`Open work (${open.length})`, ...open.slice(0, 8).map((r) => `"${r.task.title}", ${r.assignees ? andList(r.assignees.split(", ").map(first)) : "nobody yet"}, ${duePhrase(r.task.dueDate, today)}`)].join("\n") : "",
        late.length ? `${late.length} of ${late.length === 1 ? "these is" : "these are"} behind.` : "",
      ]),
    ),
    links: [{ label: "Open the project", href: `/projects/${p.id}` }],
    subject: { kind: "project", id: p.id, name: p.name },
  };
}

/** The suggestions shown under an empty Gonok conversation. */
export const GONOK_SUGGESTIONS = ["Give me my briefing", "How is the team doing?", "What should I watch today?", "What changed today?", "What is blocking the team?", "What is due this week?", "How are the projects going?", "Who has the most open tasks?", "What do you remember?"];
