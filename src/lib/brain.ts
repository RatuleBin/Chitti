import { paragraphs } from "./message-layout";

/**
 * Chitti's judgement, written down.
 *
 * Chitti has no model behind it. What it has is the way an agency operator with fifteen years
 * of websites, design, marketing and team management reads a board: which discipline a task
 * belongs to, what "done" means in that discipline, what usually goes wrong, and what deserves
 * the owner's attention tonight. Those rules live here, in plain code, so every word Chitti
 * sends can be read and corrected by the owner.
 *
 * Pure on purpose: no database, no clock. Callers pass today's date and the owner's workdays.
 * Everything it returns is in Chitti's voice: short sentences, plain words, no dashes or emoji
 * (the WhatsApp sanitizer would strip those anyway).
 */

export type Discipline = "web" | "design" | "marketing" | "content" | "qa" | "management";

type DisciplineRule = {
  label: string;
  /** Words that place a task in this discipline. Latin words match whole words; non Latin ones match anywhere. */
  words: string[];
  /** What a veteran checks before calling work in this discipline done. */
  done: string[];
};

export const DISCIPLINES: Record<Discipline, DisciplineRule> = {
  web: {
    label: "Web development",
    words: [
      "website", "web site", "site", "webpage", "web page", "landing page", "landing", "homepage", "home page",
      "frontend", "front end", "backend", "back end", "full stack", "api", "endpoint", "checkout", "cart",
      "login", "signup", "sign up", "form", "dashboard", "portal", "app", "plugin", "theme", "wordpress",
      "shopify", "react", "next", "node", "database", "db", "hosting", "server", "domain", "dns", "ssl",
      "deploy", "deployment", "migration", "bug", "fix", "error", "crash", "responsive", "mobile version",
      "speed", "performance", "integration", "webhook", "payment gateway",
      "ওয়েবসাইট", "ওয়েবসাইটের", "ল্যান্ডিং", "হোমপেজ", "পেজ", "ফর্ম", "ব্যাকএন্ড", "ফ্রন্টএন্ড",
      "সার্ভার", "ডোমেইন", "হোস্টিং", "বাগ", "ফিক্স", "ওয়েব",
    ],
    done: [
      "opened on a phone, not only on the desktop",
      "every form tested with a real submission and a failed one",
      "the page loads in under three seconds on mobile data",
      "title, meta description and analytics in place",
      "a backup taken before anything goes live",
    ],
  },
  design: {
    label: "Design",
    words: [
      "logo", "branding", "brand identity", "brand guide", "banner", "poster", "flyer", "brochure", "business card",
      "mockup", "mock up", "illustration", "icon", "icons", "ui", "ux", "wireframe", "prototype", "figma",
      "thumbnail", "social post", "ad creative", "creative", "graphics", "graphic", "packaging",
      "infographic", "template", "book cover", "cover photo", "photo edit", "retouch", "layout", "typography", "design", "redesign",
      "লোগো", "ডিজাইন", "ব্যানার", "পোস্টার", "ব্রোশিয়ার", "ফ্লায়ার", "কভার", "থাম্বনেইল", "গ্রাফিক্স",
    ],
    done: [
      "the editable file delivered (Figma, AI or PSD), not only an export",
      "exports in the sizes the client will actually use",
      "colours and fonts taken from the brand guide, or confirmed in writing",
      "looked at it at the real size: a phone screen, a print proof, a billboard",
    ],
  },
  marketing: {
    label: "Marketing",
    words: [
      "marketing", "campaign", "ads", "ad set", "advert", "advertising", "boost", "boosting", "promote",
      "promotion", "google ads", "facebook ads", "meta ads", "ppc", "seo", "sem", "keyword", "backlink",
      "email campaign", "newsletter", "funnel", "lead", "leads", "conversion", "audience", "retargeting",
      "influencer", "tiktok", "instagram", "facebook page", "social media", "content calendar", "analytics",
      "roi", "reach", "impressions", "clicks", "ctr", "budget", "sponsor", "press release",
      "মার্কেটিং", "ক্যাম্পেইন", "অ্যাড", "এড", "বুস্ট", "প্রমোশন", "লিড", "এসইও", "সোশ্যাল মিডিয়া", "পোস্ট",
    ],
    done: [
      "the goal and its number written down before any money is spent",
      "tracking tested: the pixel or the conversion actually fires",
      "budget and duration agreed in writing",
      "the reporting date fixed with the client",
    ],
  },
  content: {
    label: "Content",
    words: [
      "content", "copy", "copywriting", "article", "blog", "blog post", "caption", "captions", "script",
      "video", "video edit", "reel", "reels", "shorts", "editing", "voiceover", "voice over", "photography",
      "photoshoot", "product shoot", "translation", "write up", "write the copy", "proofread", "storyboard",
      "কন্টেন্ট", "কপি", "আর্টিকেল", "ব্লগ", "ক্যাপশন", "স্ক্রিপ্ট", "ভিডিও", "রিল", "এডিট", "এডিটিং", "লেখা",
    ],
    done: [
      "read aloud once: anything you stumble on gets rewritten",
      "names, prices and dates checked against the source",
      "the brief's tone matched, not the writer's mood",
      "delivered in the format asked for, with the editable file",
    ],
  },
  qa: {
    label: "QA",
    words: ["qa", "quality assurance", "test", "testing", "tests", "regression", "cross browser", "browser test", "uat", "bug report", "টেস্ট", "কোয়ালিটি"],
    done: [
      "tested on a phone and a desktop, in two browsers",
      "the happy path and one broken path tried by hand",
      "every bug written with steps to reproduce it",
    ],
  },
  management: {
    label: "Client work",
    words: [
      "client", "clients", "scope", "proposal", "quotation", "quote", "contract", "agreement", "invoice",
      "payment", "kickoff", "kick off", "meeting", "revision", "revisions", "feedback", "approval", "approve",
      "sign off", "handover", "hand over", "retainer", "milestone", "deadline", "brief", "onboarding",
      "presentation", "demo", "stakeholder", "মিটিং", "ক্লায়েন্ট", "কন্ট্রাক্ট", "পেমেন্ট", "প্রপোজাল", "ব্রিফ",
    ],
    done: [
      "what is included, and what is not, written down",
      "the client's sign off kept in writing before the next stage starts",
      "revisions counted against the rounds that were agreed",
      "the handover list sent: files, logins, source, and what happens next",
    ],
  },
};

const DISCIPLINE_ORDER = Object.keys(DISCIPLINES) as Discipline[];

const normalise = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const isLatin = (word: string) => /^[a-z0-9 ]+$/.test(word);

/** Whole word match for Latin words ("ad" must not fire on "add"); plain inclusion for Bangla. */
const hasWord = (text: string, word: string): boolean => {
  if (!isLatin(word)) return text.includes(word);
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}(s|es|ing|ed)?([^a-z0-9]|$)`).test(text);
};

/** Where in the text each discipline first shows up, so the checks follow the task's own order. */
export function disciplinesOf(text: string): Discipline[] {
  const t = normalise(text);
  const hits: { d: Discipline; at: number }[] = [];
  for (const d of DISCIPLINE_ORDER) {
    let at = -1;
    for (const w of DISCIPLINES[d].words) {
      if (!hasWord(t, w)) continue;
      const i = t.indexOf(w);
      if (at === -1 || (i !== -1 && i < at)) at = i;
    }
    if (at !== -1) hits.push({ d, at });
  }
  hits.sort((a, b) => a.at - b.at);
  return hits.map((h) => h.d);
}

/**
 * What "done" means for this task, in the order a senior would check it. Taken from the
 * disciplines the title and description mention, never more than `limit` lines, and empty
 * when nothing in the task says what kind of work it is.
 */
export function definitionOfDone(title: string, description = "", limit = 4): string[] {
  const ds = disciplinesOf(`${title} ${description}`);
  const out: string[] = [];
  // Round robin over the disciplines so a "design a landing page" task gets both sides.
  const queues = ds.map((d) => [...DISCIPLINES[d].done]);
  while (out.length < limit && queues.some((q) => q.length)) {
    for (const q of queues) {
      const next = q.shift();
      if (next && out.length < limit) out.push(next);
    }
  }
  return out;
}

export type TaskRisk = { level: "high" | "medium"; text: string };

export type SeniorReview = {
  disciplines: Discipline[];
  disciplineLabels: string[];
  checks: string[];
  risks: TaskRisk[];
};

const LAUNCH = /\b(launch|go\s*live|goes\s*live|going\s*live|release|deploy|publish)\b/;
const CLIENT_WAIT = /\b(waiting|waiting for|waiting on|need|needs|pending)\b[^.\n]{0,40}\b(client|client'?s|approval|feedback|sign\s*off|content|assets|payment)\b|\bfrom the client\b/;
const VAGUE = /\b(almost|nearly|about|pretty much|basically|soon|finishing|final|last)\b[^.\n]{0,24}\b(done|finished|complete|complete|touch|touches|stage|steps?)\b|\b(80|85|90|95|99)\s?%/;
const SCOPE_CREEP = /\b(also|plus|as well|one more|another thing|additionally|while you are at it|can you also)\b/;
const EXPORT_ONLY = /\b(png|jpg|jpeg|pdf|export|exports|image|images)\b/;
const SOURCE_FILE = /\b(source|editable|figma|ai file|psd|svg|vector|project file|raw)\b/;
const SPEND = /\b(boost|boosting|ads|advert|advertising|campaign|promote|promotion|budget|spend|spending|বুস্ট|অ্যাড|ক্যাম্পেইন)\b/;
const MONEY = /\b(tk|taka|৳|\$|usd|bdt|rs)\s?\d|\d\s?(tk|taka|৳|\$|usd|bdt)\b|\d{3,}\b/;
const BLOCKED_STATUS = /^(blocked|blocker|stuck)$/i;

const days = (from: string, to: string) => {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / 86_400_000);
};

const plusDays = (date: string, n: number) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + n)).toISOString().slice(0, 10);

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

/** "today", "tomorrow", "in 3 days", "3 days ago": dates the way a person says them. */
export function relativeDay(date: string, today: string): string {
  const n = days(today, date);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

/** " for 3 days" when a date is one or more days behind; empty for today. */
const forDays = (date: string | null, today: string) => {
  if (!date) return "";
  const n = days(date, today);
  return n >= 1 ? ` for ${n} day${n === 1 ? "" : "s"}` : "";
};

const short = (text: string, max = 60) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max).trim()}...` : t;
};

/**
 * A senior's read of one task: what kind of work it is, what done means there, and what is
 * most likely to go wrong given its status, date and the latest update about it.
 */
export function reviewTask(input: {
  title: string;
  description?: string | null;
  status?: string | null;
  dueDate?: string | null;
  today?: string;
  workdays?: string;
  assigneeName?: string | null;
  lastUpdate?: { text: string; date?: string | null; status?: string | null } | null;
}): SeniorReview {
  const today = input.today ?? input.dueDate ?? "";
  const workdays = (input.workdays ?? "0,1,2,3,4").split(",").map((x) => Number(x)).filter((n) => !Number.isNaN(n));
  const title = input.title.trim();
  const description = input.description ?? "";
  const all = `${title}\n${description}`;
  const disciplines = disciplinesOf(all);
  const status = (input.status ?? "todo").toLowerCase();
  const open = status !== "done";
  const who = input.assigneeName ? input.assigneeName.split(" ")[0] : "";
  const update = input.lastUpdate?.text ?? "";
  const risks: TaskRisk[] = [];
  const due = input.dueDate ?? null;
  const dueIn = due ? days(today, due) : null;

  if (open && due && dueIn !== null && dueIn <= 2 && LAUNCH.test(all.toLowerCase())) {
    risks.push({
      level: "high",
      text: `This goes live ${relativeDay(due, today)} and it is still ${status === "blocked" ? "blocked" : status === "in_progress" || status === "in progress" ? "in progress" : "not started"}. I would want a preview link and a test on a real phone before anything else moves.`,
    });
  }
  if (open && CLIENT_WAIT.test(update)) {
    risks.push({
      level: "high",
      text: `${who ? `${who} is` : "This is"} waiting on the client${forDays(input.lastUpdate?.date ?? null, today)}. Name the person and the day you will follow up, so it does not sit quietly for a week.`,
    });
  }
  if (open && due && !workdays.includes(new Date(`${due}T00:00:00Z`).getUTCDay())) {
    risks.push({
      level: "medium",
      text: `It is due on a ${weekdayOf(due)}. Nobody approves anything on a ${weekdayOf(due)}: move the deadline to the working day before, or name who is on it.`,
    });
  }
  if (open && BLOCKED_STATUS.test(status) && input.lastUpdate?.date && days(input.lastUpdate.date, today) >= 2) {
    risks.push({ level: "high", text: `Blocked for ${days(input.lastUpdate.date, today)} days now. Two days blocked is a conversation, not another reminder.` });
  }
  if (open && VAGUE.test(update)) {
    risks.push({ level: "medium", text: `"Almost done" is not a date. Ask for the one thing still open and the hour it will close.` });
  }
  if (open && SCOPE_CREEP.test(update) && !SCOPE_CREEP.test(description)) {
    risks.push({ level: "medium", text: `New asks are landing inside a running task. Count them as extra scope before they are done for free.` });
  }
  if (open && disciplines.includes("marketing") && SPEND.test(all.toLowerCase()) && !MONEY.test(all)) {
    risks.push({ level: "high", text: `Money will be spent without a number written down. Agree the budget and the days before the first taka goes out.` });
  }
  if (open && disciplines.includes("design") && EXPORT_ONLY.test(all.toLowerCase()) && !SOURCE_FILE.test(all.toLowerCase())) {
    risks.push({ level: "medium", text: `Only exports are mentioned so far. Make sure the editable file goes with them, or the next change costs a new project.` });
  }
  if (open && disciplines.includes("design") && !description.trim()) {
    risks.push({ level: "medium", text: `No brief attached. Two lines on audience, size and tone will save a revision round.` });
  }
  if (open && !due) {
    risks.push({ level: "medium", text: `No date on this. Undated work waits behind everything louder; give it a day.` });
  }
  if (open && due && dueIn !== null && dueIn < 0) {
    risks.push({
      level: "high",
      text: `This is ${-dueIn} day${dueIn === -1 ? "" : "s"} past its date. Either the date was wrong or the work is; decide which today, then move one of them.`,
    });
  }

  const order = { high: 0, medium: 1 };
  risks.sort((a, b) => order[a.level] - order[b.level]);
  return {
    disciplines,
    disciplineLabels: disciplines.map((d) => DISCIPLINES[d].label),
    checks: definitionOfDone(title, description),
    risks: risks.slice(0, 4),
  };
}

export type DayRead = { level: "high" | "medium" | "low"; text: string; href?: string };

export type DayReadInput = {
  today: string;
  workdays?: string;
  /** Open tasks (not done). */
  tasks: {
    id: number;
    title: string;
    status: string;
    priority?: string;
    dueDate: string | null;
    assigneeId: number | null;
    assigneeName: string | null;
    /** Everyone on the task when it is shared; falls back to the lead. */
    assigneeIds?: number[];
    clientId: number | null;
  }[];
  /** Every teammate, with today's merged update when they sent one. */
  members: {
    id: number;
    name: string;
    onLeave: boolean;
    status: string | null;
    blockers: string | null;
    inProgress: string | null;
    lastUpdateDate: string | null;
  }[];
  /** Open invoices that are past their date. */
  overdueInvoices: { clientId: number; clientName: string; daysOverdue: number; amount: string | null }[];
  /** Conversations waiting on the owner's reply. */
  waitingThreads: { id: number; name: string; kind: string; lastMessageAt: string | null }[];
  pendingFollowups: number;
  doneToday: number;
  /** What Chitti noticed in the team chat and the owner has not dealt with yet (today's, plus older open blockers and questions). */
  /** Dates of chat lines in the owner's timezone, so a 1 AM line counts as today. */
  dateOf?: (at: Date | string) => string;
  chatSignals?: {
    kind: "blocker" | "done" | "question" | "progress" | "away";
    text: string;
    memberName: string;
    taskTitle: string | null;
    createdAt?: string;
    date?: string | null;
  }[];
};

const first = (name: string) => name.split(" ")[0];
const quote = (t: string) => `"${short(t, 48)}"`;
/** Someone's words ending a sentence: the full stop goes inside the quotes unless they ended it themselves. */
const quoteSentence = (t: string) => {
  const q = `"${t.trim().replace(/\s+/g, " ").slice(0, 160)}"`;
  return /[.!?]"$/.test(q) ? q : `${q.slice(0, -1)}."`;
};

/**
 * What deserves the owner's judgement today, in the order a senior would raise it in a
 * stand up: money, then work at risk, then people, then the quiet word that all is well.
 * At most four lines; each says what to do about it.
 */
export function readTheDay(input: DayReadInput): DayRead[] {
  const out: DayRead[] = [];
  const { today, tasks, members, dateOf } = input;
  const open = tasks.filter((t) => t.status !== "done");
  const byAssignee = (id: number | null) => members.find((m) => m.id === id) ?? null;
  const onTask = (t: DayReadInput["tasks"][number]) => {
    const ids = t.assigneeIds?.length ? t.assigneeIds : t.assigneeId ? [t.assigneeId] : [];
    return ids.map((id) => byAssignee(id)).filter((m): m is NonNullable<typeof m> => Boolean(m));
  };
  const names = (list: { name: string }[]) =>
    list.length <= 1
      ? list.map((m) => first(m.name)).join("")
      : `${list.slice(0, -1).map((m) => first(m.name)).join(", ")} and ${first(list[list.length - 1].name)}`;
  const isBlocked = (m: { status: string | null }) => /^blocked$/i.test(m.status ?? "");

  // 1. Money: a late invoice while the team keeps building for the same client.
  for (const inv of input.overdueInvoices.slice(0, 2)) {
    const theirs = open.filter((t) => t.clientId === inv.clientId);
    if (theirs.length > 0 && inv.daysOverdue >= 14) {
      out.push({
        level: "high",
        text: `${inv.clientName} is ${inv.daysOverdue} days late${inv.amount ? ` on ${inv.amount}` : ""} while the team still has ${theirs.length === 1 ? "a task" : `${theirs.length} tasks`} open for them. I would hold the next milestone until the invoice is paid.`,
        href: `/clients?client=${inv.clientId}`,
      });
    } else if (inv.daysOverdue >= 14) {
      out.push({
        level: "high",
        text: `${inv.clientName} is ${inv.daysOverdue} days late${inv.amount ? ` on ${inv.amount}` : ""}. A call today beats another reminder email.`,
        href: `/clients?client=${inv.clientId}`,
      });
    }
  }

  // 2. Work at risk: due today or within two days, and its owner is blocked or has not
  //    mentioned anything today. (Overdue work gets its own line below, with its own wording.)
  const raised = new Set<number>();
  const soon = open
    .filter((t) => t.dueDate && days(today, t.dueDate) >= 0 && days(today, t.dueDate) <= 2)
    .sort((a, b) => ((a.dueDate ?? "") < (b.dueDate ?? "") ? -1 : 1));
  for (const t of soon.slice(0, 2)) {
    raised.add(t.id);
    const owners = onTask(t);
    const due = relativeDay(t.dueDate as string, today);
    if (owners.length === 0) {
      out.push({ level: "high", text: `${quote(t.title)} is due ${due} and nobody owns it yet.`, href: `/tasks?filter=overdue` });
      continue;
    }
    const present = owners.filter((m) => !m.onLeave);
    if (present.length === 0) {
      out.push({ level: "high", text: `${quote(t.title)} is due ${due} and ${names(owners)} ${owners.length === 1 ? "is" : "are"} on leave. Someone else needs it today.`, href: `/tasks?filter=overdue` });
      continue;
    }
    // A shared task is at risk when everyone still on it is blocked, or nobody on it has spoken today.
    if (present.every(isBlocked) || t.status === "blocked") {
      out.push({ level: "high", text: `${quote(t.title)} is due ${due} and ${names(present)} ${present.length === 1 ? "is" : "are"} blocked on it. That needs your call today.`, href: `/tasks?filter=overdue` });
    } else if (present.every((m) => m.lastUpdateDate !== today)) {
      out.push({ level: "high", text: `${quote(t.title)} is due ${due}. ${names(present)} ${present.length === 1 ? "has" : "have"} not mentioned it today. Ask for a preview before tomorrow morning.`, href: `/tasks?filter=overdue` });
    }
  }

  // 2b. What the team said in the chat today: a blocker is a cry for help that may not be in
  //     any check in; a task called done while the board has it open is a click away from true;
  //     a question still open is waiting on the owner.
  const said = (input.chatSignals ?? []).filter((c) => c.kind !== "progress");
  const shownChat = new Set<string>();
  for (const c of said) {
    if (out.length >= 3) break;
    const key = `${c.kind}:${c.taskTitle ?? c.text}`;
    if (shownChat.has(key)) continue;
    shownChat.add(key);
    const task = c.taskTitle ? open.find((t) => t.title === c.taskTitle) : null;
    if (c.kind === "blocker") {
      // A blocker first said days ago and still not cleared is a different kind of problem.
      const saidOn = c.createdAt ? (dateOf ? dateOf(c.createdAt) : c.createdAt.slice(0, 10)) : today;
      const lasting = saidOn < today ? days(saidOn, today) : 0;
      out.push({
        level: "high",
        text:
          lasting > 0
            ? `${first(c.memberName)} has been blocked${task ? ` on ${quote(task.title)}` : ""} since ${relativeDay(saidOn, today)}, going by the team chat. Two days blocked needs a decision from you, not another nudge.`
            : `${first(c.memberName)} said in the team chat that they are blocked${task ? ` on ${quote(task.title)}` : ""}. ${quoteSentence(c.text)} Ask what they need before the day goes.`,
        href: "/chat",
      });
    } else if (c.kind === "away") {
      // Only worth a line when work is due while they are gone.
      const awayOn = c.date ?? today;
      // Work due from the away day up to two days after it, while the person is not there.
      const until = plusDays(awayOn, 2);
      const due = open.filter((t) => t.dueDate && t.dueDate >= awayOn && t.dueDate <= until && onTask(t).some((m) => m.name === c.memberName));
      if (due.length) {
        out.push({
          level: "medium",
          text: `${first(c.memberName)} is away ${relativeDay(awayOn, today)} (${quote(c.text)}) and ${due.map((t) => quote(t.title)).join(", ")} ${due.length === 1 ? "is" : "are"} due around then. Reassign or move the date today.`,
          href: "/chat",
        });
      }
    } else if (c.kind === "done" && task) {
      out.push({
        level: "medium",
        text: `${first(c.memberName)} said in the team chat that ${quote(task.title)} is done, but the board still has it open. Mark it done or ask what is left.`,
        href: `/tasks?task=${task.id}`,
      });
    } else if (c.kind === "question") {
      out.push({
        level: "medium",
        text: `${first(c.memberName)} asked in the team chat, and it is waiting on you: ${quoteSentence(c.text)}`,
        href: "/chat",
      });
    }
  }

  // 3. People: blocked for two days or more.
  for (const m of members) {
    if (m.onLeave || !/^blocked$/i.test(m.status ?? "") || !m.lastUpdateDate) continue;
    const stuckFor = days(m.lastUpdateDate, today);
    if (stuckFor < 2) continue;
    const blockedTask = open.find((t) => t.status === "blocked" && onTask(t).some((x) => x.id === m.id));
    out.push({
      level: "high",
      text: `${first(m.name)} has been blocked${blockedTask ? ` on ${quote(blockedTask.title)}` : ""} for ${stuckFor} days. Two days blocked needs a decision from you, not another nudge.`,
      href: `/messages?member=${m.id}`,
    });
    break;
  }

  // 4. The oldest overdue task, so "3 overdue" has a face.
  const late = open.filter((t) => t.dueDate && t.dueDate < today && !raised.has(t.id)).sort((a, b) => ((a.dueDate ?? "") < (b.dueDate ?? "") ? -1 : 1));
  if (late.length > 0 && out.length < 3) {
    const t = late[0];
    const owners = onTask(t);
    out.push({
      level: "medium",
      text: `${quote(t.title)} is ${days(t.dueDate as string, today)} days past its date${owners.length ? ` with ${names(owners)}` : ""}. Re date it honestly or move it; a stale date teaches the team to ignore dates.`,
      href: "/tasks?filter=overdue",
    });
  }

  // 5. A client waiting on a reply since yesterday or earlier.
  const waitingClient = input.waitingThreads.find((t) => t.kind === "client" && t.lastMessageAt && t.lastMessageAt.slice(0, 10) < today);
  if (waitingClient && out.length < 4) {
    out.push({
      level: "medium",
      text: `${waitingClient.name || "A client"} has been waiting on your reply${forDays(waitingClient.lastMessageAt?.slice(0, 10) ?? null, today)}. One line today keeps the relationship warm.`,
      href: `/messages?t=${waitingClient.id}`,
    });
  }

  // 6. Follow ups that are the owner's own promises.
  if (input.pendingFollowups > 0 && out.length < 4) {
    out.push({ level: "low", text: `${input.pendingFollowups} follow up${input.pendingFollowups === 1 ? "" : "s"} of yours ${input.pendingFollowups === 1 ? "is" : "are"} still open.`, href: "/owner" });
  }

  if (out.length === 0) {
    out.push({
      level: "low",
      text:
        open.length === 0
          ? "Nothing is open on the board. Good moment to plan tomorrow before it plans you."
          : input.doneToday > 0
            ? `Nothing needs your judgement today. ${input.doneToday} task${input.doneToday === 1 ? "" : "s"} closed and the board is calm.`
            : "Nothing needs your judgement today. The board is calm.",
    });
  }
  return out.slice(0, 4);
}

/**
 * The same read from data the dashboard and the summary already load: the day report, the
 * client list (for late invoices) and the owner's workdays. Pure; it only reshapes.
 */
export function readReport(
  report: {
    date: string;
    members: {
      member: { id: number; name: string };
      updates: { date: string }[];
      merged: { status?: string; blockers?: string; inProgress?: string } | null;
      onLeave: boolean;
    }[];
    openTasks: {
      id: number;
      title: string;
      status: string;
      priority?: string;
      dueDate: string | null;
      assigneeId: number | null;
      assigneeName: string | null;
      assignees?: { id: number }[];
      clientId: number | null;
    }[];
    inbox: { attention: { id: number; name: string; kind: string; lastMessageAt: Date | string | null }[] };
    pendingFollowups: unknown[];
    doneToday: unknown[];
    chatSignals?: { kind: "blocker" | "done" | "question" | "progress" | "away"; text: string; memberName: string; taskTitle: string | null; createdAt?: string; date?: string | null }[];
  },
  clients: { id: number; name: string; active: boolean; invoiceStatus: string; invoiceDueDate: string | null; invoiceAmount: string | null }[],
  workdays: string,
  /** Dates of messages are shown in the owner's timezone, so a 1 AM message counts as today. */
  dateOf?: (at: Date | string) => string,
): DayRead[] {
  const overdue = clients
    .filter((c) => c.active && (c.invoiceStatus === "overdue" || (c.invoiceStatus === "pending" && c.invoiceDueDate && c.invoiceDueDate < report.date)))
    .map((c) => ({
      clientId: c.id,
      clientName: c.name,
      daysOverdue: c.invoiceDueDate ? Math.max(1, days(c.invoiceDueDate, report.date)) : 1,
      amount: c.invoiceAmount,
    }))
    .sort((a, b) => b.daysOverdue - a.daysOverdue);
  return readTheDay({
    today: report.date,
    workdays,
    tasks: report.openTasks.map((t) => ({ ...t, assigneeIds: t.assignees?.map((a) => a.id) })),
    members: report.members.map((md) => ({
      id: md.member.id,
      name: md.member.name,
      onLeave: md.onLeave,
      status: md.merged?.status ?? null,
      blockers: md.merged?.blockers ?? null,
      inProgress: md.merged?.inProgress ?? null,
      lastUpdateDate: md.updates.length ? md.updates[md.updates.length - 1].date : null,
    })),
    overdueInvoices: overdue,
    waitingThreads: report.inbox.attention.map((t) => ({
      id: t.id,
      name: t.name,
      kind: t.kind,
      lastMessageAt: t.lastMessageAt
        ? dateOf
          ? dateOf(t.lastMessageAt)
          : t.lastMessageAt instanceof Date
            ? t.lastMessageAt.toISOString().slice(0, 10)
            : String(t.lastMessageAt).slice(0, 10)
        : null,
    })),
    pendingFollowups: report.pendingFollowups.length,
    doneToday: report.doneToday.length,
    chatSignals: report.chatSignals,
    dateOf,
  });
}

/** The day's read for WhatsApp: a heading, then each point as its own paragraph so the owner reads one at a time. */
export function readAsText(reads: DayRead[], limit = 3): string {
  const lines = reads.filter((r) => r.level !== "low" || reads.length === 1).slice(0, limit);
  if (!lines.length) return "";
  return paragraphs(["My read", ...lines.map((r) => r.text)]);
}
