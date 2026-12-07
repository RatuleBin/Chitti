import type { TaskStatus, UpdateStatus } from "@/db/schema";

/**
 * Reads a teammate's plain language WhatsApp reply and works out what it means for the board:
 * which tasks are finished, which are in progress, and what is blocking them. No model call —
 * the wording people actually use ("done with the hero", "still on checkout", "waiting on the
 * client") is enough, and a wrong guess costs more than a missed one.
 */

type Cue = "done" | "doing" | "blocked";

// Bangla arrives in three spellings: script, transliterated ("hoye geche"), and mixed
// ("login done korechi"). All three are people answering the check-in, so all three count.
const DONE_CUE =
  /\b(done|did|finished|finish|completed?|complete|wrapped|shipped|shipping|delivered|closed|pushed|merged|deployed|live|ready|sent|submitted|handed|hoyeche|hoyechhe|hoye\s*geche|hoy\s*geche|shesh|sesh|korechi|korechi|korlam|kore\s*fel(l)?am|done\s*korechi)\b|শেষ|হয়ে\s*গেছে|হয়ে\s*গেছে|করা\s*হয়েছে|করা\s*হয়েছে|কমপ্লিট/iu;
const DOING_CUE =
  /\b(working|working\s+on|workin|doing|started|starting|continue|continuing|on\s*it|in\s*progress|progress|wip|next|now|will|going\s*to|planning|reviewing|testing|building|coding|designing|drafting|korchi|kortechi|korteche|cholche|colche|chalche|start\s*korechi|korte\s*chai|korbo|kaj\s*korchi|adhura|half)\b|করছি|চলছে|কাজ\s*করছি|করতেছি/iu;
const BLOCKED_CUE =
  /\b(blocked|blocking|blocker|stuck|waiting|waitin|pending|hold|held|can't|cant|cannot|unable|issue|problem|bug|broke|broken|need|needs|missing|no\s+access|dependency|dependent|atke|atkay|atke\s*gechi|atkay\s*gesi|somossa|shomossha|problem|parchi\s*na|parchina|hocche\s*na|hocchena|lagbe|wait\s*korchi)\b|আটকে|সমস্যা|পারছি\s*না|পারতেছি\s*না|অপেক্ষা|লাগবে/iu;

/** Words that carry no meaning for matching a task title. */
const STOP = new Set([
  "the","and","for","with","from","that","this","then","than","also","but","all","any","are","was","were","has","have",
  "had","not","yet","you","your","our","his","her","its","they","them","will","would","can","could","should","about",
  "into","onto","over","under","again","still","just","very","much","more","most","some","done","did","finish","finished",
  "complete","completed","working","worked","today","tomorrow","yesterday","morning","evening","night","task","tasks",
  "update","updates","work","works","working","please","thanks","thank","sir","maam","ma","am","pm","ok","okay",
  "client","team","project","hello","hi","hey","morning","report","reported","blocked","blocker","waiting","needs",
  "need","started","starting","continue","continuing","progress","doing","now","next","new",
]);

/** People write English task words in Bangla script; map the common ones back. */
const ALIASES: Record<string, string> = {
  "হোমপেজ": "homepage", "হোম": "home", "পেজ": "page", "চেকআউট": "checkout", "ডিজাইন": "design",
  "ওয়েবসাইট": "website", "ওয়েবসাইটের": "website", "কন্টেন্ট": "content", "রিভিউ": "review",
  "লোগো": "logo", "ব্যানার": "banner", "মোবাইল": "mobile", "প্রাইসিং": "pricing", "কপি": "copy",
  "টাস্ক": "task", "আপডেট": "update", "সার্ভার": "server", "ডাটাবেস": "database",
  "পেমেন্ট": "payment", "ড্যাশবোর্ড": "dashboard", "টেস্ট": "test", "বাগ": "bug", "ফিক্স": "fix",
  "ল্যান্ডিং": "landing", "অ্যাপ": "app", "প্রজেক্ট": "project", "ফ্রন্টএন্ড": "frontend",
  "হোমপেজের": "homepage", "হিরো": "hero", "প্রোডাক্ট": "product", "অর্ডার": "order",
  "সাইনআপ": "signup", "লগইন": "login", "ইউআই": "ui", "ইউএক্স": "ux", "স্ক্রিন": "screen",
  "ভিডিও": "video", "ফটো": "photo", "টেক্সট": "text", "মিটিং": "meeting", "ফিচার": "feature",
  "ব্যাকএন্ড": "backend", "ইমেইল": "email", "ফর্ম": "form", "বুকিং": "booking", "কালার": "color",
};

const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}]/gu, " ")
    .replace(/[’'`]/g, "")
    // Zero-width joiners would split a Bangla word; vowel signs (\p{M}) must survive, or
    // "হোমপেজ" turns into "হ মপ জ" and nothing matches.
    .replace(/[\u200b-\u200d\ufe0f]/g, "")
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const tokens = (value: string) =>
  normalize(value)
    .split(" ")
    .map((word) => ALIASES[word] ?? word)
    .filter((word) => word.length >= 3 && !STOP.has(word));

/** Words too common to identify one task on their own. */
const GENERIC = new Set([
  "design","designs","website","project","client","page","copy","mobile","landing","content",
  "frontend","backend","update","dashboard","app","site","work","review","build","fix","change",
]);

/** "nothing done", "not finished yet" must never read as a completion. */
const NEGATED =
  /\b(nothing|none|not|never|haven'?t|hasn'?t|hadn'?t|didn'?t|didnt|couldn'?t|isn'?t|wasn'?t|no\s+progress|incomplete|unfinished|pending)\b|কিছু\s*না|হয়নি|হয়নি/iu;

/** "designs"/"designing" and "design" should meet in the middle. */
const stem = (word: string) => (word.length >= 5 ? word.slice(0, 5) : word);

export function cueOf(text: string): Cue | null {
  const blocked = BLOCKED_CUE.test(text);
  const done = DONE_CUE.test(text);
  const doing = DOING_CUE.test(text);
  // "done, but blocked on review" is a blocker: it needs the owner's attention.
  if (blocked) return "blocked";
  if (done) return "done";
  if (doing) return "doing";
  return null;
}

export type TaskCandidate = { id: number; title: string; status: TaskStatus; dueDate: string | null };

/**
 * How sure are we that this chunk of text is about this task? 1 means the title is quoted
 * almost word for word; 0 means nothing matches. Deliberately strict.
 */
export function matchScore(text: string, title: string): number {
  const titleTokens = tokens(title);
  if (!titleTokens.length) return 0;
  const titleFlat = normalize(title);
  const textFlat = normalize(text);
  if (!titleFlat || !textFlat) return 0;
  if (titleFlat.length >= 6 && ` ${textFlat} `.includes(` ${titleFlat} `)) return 1;

  const said = new Set(tokens(text).map(stem));
  const hit = titleTokens.filter((word) => said.has(stem(word))).length;
  if (titleTokens.length === 1) {
    return hit === 1 && titleTokens[0].length >= 5 ? 0.9 : 0;
  }
  const score = hit / titleTokens.length;
  return hit >= 2 ? score : 0;
}

/**
 * Every task a fragment of text convincingly refers to. "hero and checkout both done" names
 * two; short replies ("checkout done") name one distinctive word rather than the full title,
 * so a word that belongs to exactly one of the person's tasks counts too.
 */
export function matchTasks(text: string, candidates: TaskCandidate[]): TaskCandidate[] {
  const scored = candidates
    .map((task) => ({ task, score: matchScore(text, task.title) }))
    .filter((entry) => entry.score >= 0.6)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.task);
  if (scored.length) return scored;

  const hits: TaskCandidate[] = [];
  for (const word of tokens(text).map(stem)) {
    if (word.length < 4 || GENERIC.has(word)) continue;
    const owners = candidates.filter((task) => tokens(task.title).map(stem).includes(word));
    if (owners.length === 1 && !hits.some((task) => task.id === owners[0].id)) hits.push(owners[0]);
  }
  return hits;
}

type Fragment = { text: string; cue: Cue | null };

function fragments(message: string): Fragment[] {
  const clauses = message
    .split(/[\n;•]+|\s+[–—-]\s+|(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const out: Fragment[] = [];
  for (const clause of clauses) {
    const clauseCue = cueOf(clause);
    // "done: homepage, checkout" — the cue lives on the label, the items follow it.
    let carried: Cue | null = clauseCue;
    for (const part of clause.split(",").map((p) => p.trim())) {
      if (!part) continue;
      const own = cueOf(part);
      if (own) carried = own;
      out.push({ text: part, cue: own ?? carried });
    }
  }
  return out;
}

export type ProgressPlan = {
  done: TaskCandidate[];
  started: TaskCandidate[];
  blocked: TaskCandidate[];
  completed: string;
  inProgress: string;
  blockers: string;
  status: UpdateStatus;
  /** At least one task was recognised by name — good enough to move the board. */
  confident: boolean;
  /** Enough plain-language content to file as a daily update even with no task to match. */
  reported: boolean;
};

/** "Blocked: nothing", "Blockers: none" — a clean bill of health, not content for the board. */
const isNoneText = (value: string) => /^(none|nothing|n\/a|na|nil|no|-+)$/i.test(value.trim());

/**
 * Turns one message into a plan. `done` wins over `blocked` wins over `started` when the same
 * task is mentioned twice, because finishing is the strongest claim a person can make.
 *
 * "None", "n/a", "nothing" and one-word shrugs are not a report; a sentence is.
 */
function hasSubstance(value: string): boolean {
  const t = value.trim();
  return t.length >= 8 && !isNoneText(t);
}

export function readProgress(message: string, candidates: TaskCandidate[]): ProgressPlan {
  const plan: ProgressPlan = {
    done: [],
    started: [],
    blocked: [],
    completed: "",
    inProgress: "",
    blockers: "",
    status: "On Track",
    confident: false,
    reported: false,
  };
  const doneText: string[] = [];
  const doingText: string[] = [];
  const blockedText: string[] = [];
  const byCue: Record<Cue, TaskCandidate[]> = { done: plan.done, doing: plan.started, blocked: plan.blocked };
  const seen = new Map<number, Cue>();

  const rank: Record<Cue, number> = { done: 3, blocked: 2, doing: 1 };
  for (const fragment of fragments(message)) {
    // "homepage is not done yet" is progress, never a completion.
    const cue: Cue | null = fragment.cue === "done" && NEGATED.test(fragment.text) ? "doing" : fragment.cue;
    const answer: Cue = cue ?? "doing";
    for (const hit of matchTasks(fragment.text, candidates)) {
      const previous = seen.get(hit.id);
      // done > blocked > doing
      if (previous && rank[answer] <= rank[previous]) continue;
      if (previous) {
        const arr = byCue[previous];
        const at = arr.findIndex((t) => t.id === hit.id);
        if (at >= 0) arr.splice(at, 1);
      }
      seen.set(hit.id, answer);
      byCue[answer].push(hit);
    }
    // "Done: the login page" should read as "the login page" on the board, not repeat the label
    // that the column already says.
    const clean = fragment.text
      .replace(/^[\s:•-]+|[\s:•-]+$/g, "")
      .replace(
        /^(done|did|finished|completed?|shipped|delivered|closed|in\s*progress|wip|working\s*(on)?|started|blockers?|blocked|blocking|stuck|waiting\s*(on)?|pending|hoyeche|shesh|korchi|kortechi|atke\s*gechi|somossa)\s*[:–—-]\s*/i,
        "",
      )
      .replace(/[.;,]+$/, "")
      .trim();
    // "Blocked: nothing" is a clean bill of health, not a blocker to put on the board.
    if (!clean || isNoneText(clean)) continue;
    if (!cue) continue;
    if (cue === "done") doneText.push(clean);
    else if (cue === "blocked") blockedText.push(clean);
    else if (cue === "doing") doingText.push(clean);
  }

  const join = (parts: string[]) => parts.join("; ").slice(0, 600);
  plan.completed = doneText.length ? join(doneText) : "None";
  plan.inProgress = doingText.length ? join(doingText) : "None";
  plan.blockers = blockedText.length ? join(blockedText) : "None";
  // "Done with the checkout, now on testimonials" is not a finished day: a person still working is
  // In Progress, however many of their tasks happen to be closed.
  const stillBusy = doingText.length > 0 || blockedText.length > 0;
  plan.status = plan.blocked.length
    ? "Blocked"
    : plan.done.length === candidates.length && candidates.length > 0 && !stillBusy
      ? "Completed"
      : "In Progress";
  plan.confident = plan.done.length + plan.started.length + plan.blocked.length > 0;
  // A person who says "done: the login page, now on payments" has reported their day whether or
  // not any of it matches a task title. Throwing that away left the Updates board empty forever
  // and kept the check-in marked unanswered, so they got nagged again for replying properly.
  plan.reported =
    hasSubstance(plan.completed) || hasSubstance(plan.inProgress) || hasSubstance(plan.blockers);
  return plan;
}
