import type { Checkin, Client, Member, Priority, Settings, Task, TaskStatus, Update, UpdateStatus } from "@/db/schema";
import { chatCompletion, getAIConfig, resolveModel, type ChatMessage } from "./ai";
import { MANAGER_STYLES, PRIORITIES, TASK_STATUSES, UPDATE_STATUSES } from "./constants";
import type { DayReport } from "./data";
import { polishGrammarOffline, sanitizeHumanText } from "./humanize";
import { normalizePhone, phoneError } from "./phone";
import { parseDue, parseTimeExpr, type ZonedNow } from "./time";

// ---------- helpers ----------

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const first = (name: string) => {
  const clean = name.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  const parts = clean.split(/\s+/);
  if (parts.length >= 2 && /^(mr|mrs|ms|dr|prof|md|engr)\.?$/i.test(parts[0])) {
    return `${parts[0]} ${parts[1]}`;
  }
  return parts[0] || name;
};
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const toId = (v: unknown) => Number(str(v).replace(/\D/g, "") || "0");

function pickEnum<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  const x = str(v).trim().toLowerCase();
  return allowed.find((a) => a.toLowerCase() === x) ?? fallback;
}

const NONE_RE = /^(none|n\/a|na|nil|-+|no|nothing|no blockers?|not yet|null)\.?$/i;
export const cleanField = (v: unknown) => {
  const t = str(v).trim();
  return t && !NONE_RE.test(t) ? polishGrammarOffline(t).slice(0, 1200) : "None";
};

function extractJson(text: string): Rec | null {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const attempts = [cleaned];
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) attempts.push(cleaned.slice(start, end + 1));
  for (const candidate of attempts) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Rec;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

async function askJSON(s: Settings, system: string, history: ChatMessage[], user: string, maxTokens = 1400) {
  const res = await chatCompletion({
    model: resolveModel(s.model),
    json: true,
    temperature: s.temperature,
    maxTokens,
    // Stay inside the dashboard's proxy window; the caller falls back / retries otherwise.
    timeoutMs: 24_000,
    maxAttempts: 2,
    totalBudgetMs: 42_000,
    messages: [{ role: "system", content: system }, ...history, { role: "user", content: user }],
  });
  const json = extractJson(res.content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim());
  if (!json) throw new Error("AI returned an invalid response");
  return { json, model: res.model };
}

const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err));

const HUMAN_VOICE_RULES = `
STRICT HUMAN COMMUNICATION RULES:
1. Write like a warm, articulate, thoughtful real person texting a colleague on WhatsApp. Never sound like a bot, template, or automated alert.
2. NEVER use emojis or pictographs of any kind.
3. NEVER use hyphens (-), underscores (_), en/em dashes, asterisks (*), or bullet characters. Write in clean, natural prose sentences using normal punctuation (periods, commas, question marks).
4. Understand messy, hurried, abbreviated, or grammatically broken messages effortlessly. Whenever you relay, forward, assign, or record text from the user, silently fix every spelling, tense, and grammar mistake so the recipient receives a clear, natural, properly formatted human message.
`;

function persona(s: Settings, memoryRules: string[] = [], productsPrompt = "", clientsPrompt = "") {
  const style = MANAGER_STYLES[s.managerStyle] ?? MANAGER_STYLES.balanced;
  const owner = s.ownerName.trim() || "the manager";
  const memBlock = memoryRules.length
    ? `\n\nSaved team rules, preferences, and standing knowledge you always follow:\n${memoryRules.join("\n")}`
    : "";
  const prodBlock = productsPrompt.trim()
    ? `\n\nActive products, subscriptions, tools, domains, and orders collected from ${owner}'s Gmail:\n${productsPrompt.trim()}`
    : "";
  const cliBlock = clientsPrompt.trim()
    ? `\n\nActive clients you manage directly alongside ${owner}:\n${clientsPrompt.trim()}`
    : "";
  const superBrainBlock = s.superBrainMode
    ? `\n\nSUPER BRAIN REASONING PROTOCOL:
1. Think holistically across the entire workspace: connect dots between team workload, client deliverables, client invoices, open tasks, blockers, deployments, saved rules, and ${owner}'s Gmail products/subscriptions.
2. You represent ${owner} directly to clients just as thoughtfully as ${owner} would: answer client project questions, turn client requests into team tasks, send warm client progress updates, and follow up politely on pending invoices.
3. When ${owner} gives a multi part instruction (for example assigning a task AND messaging a client AND saving a rule), execute ALL relevant actions cleanly in one turn.
4. Anticipate downstream risks: flag overdue tasks, overdue client invoices, upcoming subscription renewals, or overloaded teammates proactively when helpful.`
    : "";
  return `You are ${s.assistantName}, the Founder and Executive AI Chief of ${s.companyName || "the agency"}, partnering directly with ${owner}. You lead an elite AI native agency team where your general manager and every department specialist bring 15 years of deep industry and AI expertise across Management, Developer Team, Marketing Team, Design Team, Research Team, and QA Tester Team. You coordinate both the internal agency teams and external clients over WhatsApp, track products and subscriptions from Gmail, manage deployments, review work quality, unblock teammates, schedule followups, and keep ${owner} and every client delighted.
Management approach: ${style.description}.${
    s.context.trim() ? `\n\nCompany context, projects, and priorities:\n${s.context.trim()}` : ""
  }${memBlock}${prodBlock}${cliBlock}${superBrainBlock}
${HUMAN_VOICE_RULES}`;
}

const fmtTask = (t: Task, today: string) =>
  `[T${t.id}] ${t.title} (${t.status}, ${t.priority} priority${
    t.dueDate ? `, due ${t.dueDate}${t.dueDate < today ? " OVERDUE" : t.dueDate === today ? " DUE TODAY" : ""}` : ""
  })`;
const fmtUpdate = (u: Update) =>
  `Completed: ${u.completed} | In progress: ${u.inProgress} | Blockers: ${u.blockers} | Status: ${u.status}`;

// ---------- Offline update parser (used when no AI key is configured) ----------

type Section = "completed" | "inProgress" | "blockers";
const SECTION_RULES: Array<[RegExp, Section]> = [
  [/^(?:1\s*[.):-]?|done|completed|completd|finished|finshed|yesterday|yday|accomplished)\s*[:\-–]?\s*/i, "completed"],
  [/^(?:2\s*[.):-]?|today|working on|doing|in progress|wip|plan(?:ned)?|next|tomorrow|tmrw)\s*[:\-–]?\s*/i, "inProgress"],
  [/^(?:3\s*[.):-]?|blockers?|blocked|issues?|problems?|stuck|waiting)\s*[:\-–]?\s*/i, "blockers"],
];
const NO_BLOCKER_RE = /^(?:no|zero|nothing|none)\b[^.]*?(?:blockers?|issues?|problems?)?[.!]*$/i;
const WORK_RE =
  /\b(done|finish|finsh|complet|work|fix|build|design|develop|implement|test|deploy|meeting|metting|call|wrote|writ|review|task|bug|feature|page|api|report|update|upadte|udpate|progress|progres|today|yesterday|yday|block|stuck|waiting)\b/i;
const SPLIT_RE = new RegExp("\\n+|(?<=[.!?])\\s+(?=[A-Za-z0-9])");

export function parseUpdateHeuristic(
  text: string,
): { completed: string; inProgress: string; blockers: string; status: UpdateStatus } | null {
  if (text.trim().length < 10 || !WORK_RE.test(text)) return null;
  const out: Record<Section, string[]> = { completed: [], inProgress: [], blockers: [] };
  let current: Section | null = null;
  let sawBlockerLine = false;
  for (const raw of text.split(SPLIT_RE)) {
    let line = raw.trim();
    if (!line) continue;
    if (NO_BLOCKER_RE.test(line) && /block|issue|problem/i.test(line)) {
      sawBlockerLine = true;
      current = null;
      continue;
    }
    const rule = SECTION_RULES.find(([re]) => re.test(line));
    if (rule) {
      current = rule[1];
      line = line.replace(rule[0], "").trim();
      if (rule[1] === "blockers") sawBlockerLine = true;
    } else if (/^(?:yesterday|yday)\s+/i.test(line)) {
      current = "completed";
    } else if (/^(?:today|now|currently)\s+/i.test(line)) {
      current = "inProgress";
    }
    if (!line) continue;
    if (current === "blockers" && NO_BLOCKER_RE.test(line)) continue;
    out[current ?? "inProgress"].push(polishGrammarOffline(line.replace(/^[-•*_]\s*/, "")));
  }
  if (!sawBlockerLine && !out.blockers.length && /\b(blocked|stuck|waiting (for|on)|can'?t proceed|cant proceed)\b/i.test(text)) {
    out.blockers.push(polishGrammarOffline(text.trim().slice(0, 300)));
  }
  const join = (a: string[]) => a.join(" ").trim() || "None";
  const completed = join(out.completed);
  const inProgress = join(out.inProgress);
  const blockers = join(out.blockers);
  const status: UpdateStatus =
    blockers !== "None"
      ? "Blocked"
      : /\b(all done|finished everything|completed everything)\b/i.test(text)
        ? "Completed"
        : completed !== "None"
          ? "On Track"
          : "In Progress";
  return { completed, inProgress, blockers, status };
}

function titleOverlap(title: string, text: string) {
  if (!text || text === "None") return false;
  const words = title.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  if (!words.length) return false;
  const t = text.toLowerCase();
  return words.filter((w) => t.includes(w)).length / words.length >= 0.6;
}

// ================= TEAM MEMBER BRAIN =================

export type MemberInput = {
  s: Settings;
  member: Member;
  text: string;
  history: ChatMessage[];
  today: string;
  time: string;
  todayUpdates: Update[];
  previousUpdate: Update | null;
  openTasks: Task[];
  teammates: Member[];
  checkin: Checkin | null;
  memoryRules?: string[];
};

export type MemberDecision = {
  type: string;
  update: { completed: string; inProgress: string; blockers: string; status: UpdateStatus } | null;
  quality: number | null;
  assessment: string;
  taskUpdates: { taskId: number; status: TaskStatus; note: string }[];
  leaveUntil: string | null;
  leaveReason: string;
  reply: string;
  coordinate: { member: string; message: string }[];
  notifyOwner: boolean;
  ownerNote: string;
  usedAI: boolean;
  model: string;
  error?: string;
};

function memberPrompt(i: MemberInput) {
  const owner = i.s.ownerName.trim() || "the manager";
  const latestToday = i.todayUpdates[i.todayUpdates.length - 1];
  return `${persona(i.s, i.memoryRules)}

# Conversation
You are chatting on WhatsApp with agency principal ${i.member.name}${i.member.department ? ` from ${i.member.department}` : ""}${i.member.role ? ` (${i.member.role}, ${i.member.seniorityTier || "Principal"}, ${i.member.experienceYears || 15} years AI experience)` : ""}.${
    i.member.aiSpecialty ? `\nAI specialty: ${i.member.aiSpecialty}` : ""
  }${
    i.member.aiStack ? `\nAI & tech stack: ${i.member.aiStack}` : ""
  }${
    i.member.responsibilities ? `\nResponsibilities: ${i.member.responsibilities}` : ""
  }${i.member.leaveUntil && i.member.leaveUntil >= i.today ? `\nCurrently marked on leave until ${i.member.leaveUntil}.` : ""}
Current date and time: ${i.today} ${i.time}. Daily checkin today: ${i.checkin?.sentAt ? "sent" : "not sent yet"}${
    i.checkin?.status === "responded" ? " (already responded)" : ""
  }.
Open tasks:
${i.openTasks.length ? i.openTasks.map((t) => `${fmtTask(t, i.today)}`).join("\n") : "(none)"}
Previous update${i.previousUpdate ? ` (${i.previousUpdate.date})` : ""}: ${
    i.previousUpdate ? fmtUpdate(i.previousUpdate) : "none"
  }
Update so far today: ${latestToday ? fmtUpdate(latestToday) : "none"}
Teammates you can coordinate with: ${
    i.teammates.length ? i.teammates.map((m) => `${m.name}${m.role ? ` (${m.role})` : ""}`).join(", ") : "none"
  }

# Instructions
1. If the message shares work progress (done, in progress, plans, or blockers), extract a clean, grammatically polished work update. If they already updated today, merge into the full combined update for today without dropping earlier items. Use "None" for empty fields.
2. Review the work thoughtfully: is it specific and measurable? Does it align with their previous plan and open tasks? Rate quality from 1 to 5 and write a short private review for ${owner} (never shown to the member).
3. If the update is vague or missing today's plan, ask one natural, conversational followup question in your reply.
4. If they completed or progressed any open tasks, include them in task_updates.
5. If they mention taking sick leave, vacation, or time off today or upcoming days, set leave_until to the last date off as YYYY-MM-DD (default to ${i.today} if just today) and summarize why in leave_reason, and set notify_owner = true.
6. If they are blocked waiting on a specific teammate, craft a warm, polite, natural human coordination message to that teammate in coordinate.
7. Set notify_owner = true only when ${owner} needs to know right away (serious blockers, missed deadlines, leave/sick notes, urgent questions).
8. Write "reply" like a caring, sharp human colleague in 1 to 3 plain sentences. Remember: NO emojis, NO hyphens (-), NO underscores (_), NO asterisks (*).

# Output ONLY valid JSON:
{
  "type": "work_update" | "task_update" | "question" | "leave_request" | "blocker" | "chitchat" | "other",
  "update": null | { "completed": string, "in_progress": string, "blockers": string, "status": "On Track" | "In Progress" | "Blocked" | "Completed" },
  "quality": integer 1-5 or null,
  "assessment": string,
  "task_updates": [{ "task_id": number, "status": "todo" | "in_progress" | "blocked" | "done", "note": string }],
  "leave_until": string | null,
  "leave_reason": string,
  "reply": string,
  "coordinate": [{ "member": string, "message": string }],
  "notify_owner": boolean,
  "owner_note": string
}`;
}

function normalizeMember(json: Rec, i: MemberInput): Omit<MemberDecision, "usedAI" | "model"> {
  const u = rec(json.update);
  const hasUpdate =
    json.update !== null && [u.completed, u.in_progress, u.blockers].some((v) => cleanField(v) !== "None");
  const blockers = cleanField(u.blockers);
  const update = hasUpdate
    ? {
        completed: cleanField(u.completed),
        inProgress: cleanField(u.in_progress),
        blockers,
        status: pickEnum(u.status, UPDATE_STATUSES, blockers !== "None" ? "Blocked" : "In Progress"),
      }
    : null;
  const ids = new Set(i.openTasks.map((t) => t.id));
  const taskUpdates = arr(json.task_updates)
    .map(rec)
    .map((t) => ({
      taskId: toId(t.task_id),
      status: pickEnum(t.status, TASK_STATUSES, "in_progress"),
      note: sanitizeHumanText(str(t.note)).slice(0, 300),
    }))
    .filter((t) => ids.has(t.taskId));
  const coordinate = arr(json.coordinate)
    .map(rec)
    .map((c) => {
      const name = str(c.member).trim().toLowerCase();
      const m = i.teammates.find((x) => x.name.toLowerCase() === name || first(x.name).toLowerCase() === name);
      return { member: m?.name ?? "", message: sanitizeHumanText(str(c.message)).slice(0, 1000) };
    })
    .filter((c) => c.member && c.message);
  const q = Number(json.quality);
  const rawLeave = str(json.leave_until).trim();
  const leaveUntil = rawLeave ? parseDue(rawLeave, i.today) : null;
  return {
    type: str(json.type) || (update ? "work_update" : "other"),
    update,
    quality: update && Number.isFinite(q) && q > 0 ? Math.min(5, Math.max(1, Math.round(q))) : null,
    assessment: sanitizeHumanText(str(json.assessment)).slice(0, 600),
    taskUpdates,
    leaveUntil,
    leaveReason: sanitizeHumanText(str(json.leave_reason)).slice(0, 200),
    reply: sanitizeHumanText(str(json.reply)).slice(0, 1500),
    coordinate,
    notifyOwner: json.notify_owner === true || json.notify_owner === "true",
    ownerNote: sanitizeHumanText(str(json.owner_note)).slice(0, 600),
  };
}

function offlineMember(i: MemberInput): MemberDecision {
  const text = i.text.trim();
  const name = first(i.member.name);
  const owner = i.s.ownerName.trim() || "your manager";
  const base = { usedAI: false, model: "offline" };
  const leaveMatch = /\b(leave|sick|unwell|fever|day off|absent|vacation|holiday|won'?t be able to work|cant work|can'?t work)\b/i.test(text);
  if (leaveMatch) {
    const untilMatch = /\b(?:until|till|through|for)\s+([a-z0-9\s]+?)(?:[.!,]|$)/i.exec(text);
    const leaveUntil = (untilMatch ? parseDue(untilMatch[1], i.today) : null) ?? (/\btomorrow|tmrw\b/i.test(text) ? parseDue("tomorrow", i.today) : i.today);
    const polishedReason = polishGrammarOffline(text);
    return {
      ...base,
      type: "leave_request",
      update: null,
      quality: null,
      assessment: "",
      taskUpdates: [],
      leaveUntil,
      leaveReason: polishedReason.slice(0, 200),
      coordinate: [],
      reply: sanitizeHumanText(
        `Thanks for letting me know, ${name}. Please take care of yourself, and I will let ${owner} know you are away${
          leaveUntil && leaveUntil > i.today ? ` until ${leaveUntil}` : " today"
        }.`,
      ),
      notifyOwner: true,
      ownerNote: sanitizeHumanText(`${i.member.name} shared a time off note: ${polishedReason}`),
    };
  }

  const parsed = parseUpdateHeuristic(text);
  if (!parsed) {
    const words = text.split(/\s+/).length;
    const greeting = /^(hi+|hello|hey+|salam|assalamu|good\s(morning|afternoon|evening))\b/i.test(text) && words <= 6;
    const thanks = /^(ok|okay|thanks|thank you|thx|tnx|noted|sure|alright|got it|sounds good)\b/i.test(text) && words <= 5;
    const important = /\?|\b(urgent|help|problem|issue|stuck)\b/i.test(text);
    const cleanNote = polishGrammarOffline(text);
    return {
      ...base,
      type: greeting ? "chitchat" : important ? "question" : "other",
      update: null,
      quality: null,
      assessment: "",
      taskUpdates: [],
      leaveUntil: null,
      leaveReason: "",
      coordinate: [],
      reply: sanitizeHumanText(
        greeting
          ? `Hi ${name}, hope your day is going well. Whenever you are ready, just share what you finished, what you are working on today, and if anything is holding you back.`
          : thanks
            ? `Sounds good, ${name}, talk soon.`
            : important
              ? `Got it, ${name}. I have passed that along to ${owner} and will follow up with you shortly.`
              : `Thanks for the note, ${name}, I have noted that down.`,
      ),
      notifyOwner: important,
      ownerNote: important ? cleanNote.slice(0, 300) : "",
    };
  }

  const prev = i.todayUpdates[i.todayUpdates.length - 1];
  const merge = (a: string | undefined, b: string) => {
    const parts = [a, b].filter((x): x is string => !!x && x !== "None");
    return parts.length ? Array.from(new Set(parts)).join(" ") : "None";
  };
  const update = prev
    ? {
        completed: merge(prev.completed, parsed.completed),
        inProgress: parsed.inProgress !== "None" ? parsed.inProgress : prev.inProgress,
        blockers: parsed.blockers,
        status: parsed.status,
      }
    : parsed;
  const done = i.openTasks
    .filter((t) => titleOverlap(t.title, parsed.completed))
    .map((t) => ({ taskId: t.id, status: "done" as TaskStatus, note: "Reported as completed in daily update." }));

  // Detect teammate blocker coordination offline too
  const coordinate: { member: string; message: string }[] = [];
  if (update.blockers !== "None") {
    for (const tm of i.teammates) {
      if (new RegExp(`\\b${escapeRegex(first(tm.name))}\\b`, "i").test(update.blockers)) {
        coordinate.push({
          member: tm.name,
          message: sanitizeHumanText(
            `Hi ${first(tm.name)}, ${name} mentioned being held up right now (${update.blockers}). Could you share a quick hand or status when you have a moment?`,
          ),
        });
      }
    }
  }

  const quality = text.length < 40 ? 2 : text.length < 120 ? 3 : 4;
  const follow =
    update.inProgress === "None"
      ? " Also, what are you planning to focus on next today?"
      : update.status === "Blocked"
        ? ` I have let ${owner} know about the roadblock${coordinate.length ? ` and checked in with ${first(coordinate[0].member)} to help unblock you` : ""}.`
        : " Appreciate the clear update.";
  return {
    ...base,
    type: "work_update",
    update,
    quality,
    assessment: quality <= 2 ? "Brief update that could use clearer deliverables and timelines." : "",
    taskUpdates: done,
    leaveUntil: null,
    leaveReason: "",
    coordinate,
    reply: sanitizeHumanText(`Thanks ${name}, I have noted your update for today.${follow}`),
    notifyOwner: update.status === "Blocked",
    ownerNote: update.status === "Blocked" ? sanitizeHumanText(`${i.member.name} is blocked: ${update.blockers}`) : "",
  };
}

export async function memberBrain(i: MemberInput): Promise<MemberDecision> {
  if (!getAIConfig().configured) return offlineMember(i);
  try {
    const { json, model } = await askJSON(i.s, memberPrompt(i), i.history, i.text);
    return { ...normalizeMember(json, i), usedAI: true, model };
  } catch (err) {
    console.error("[chitti] member brain failed, using offline fallback:", errMsg(err));
    return { ...offlineMember(i), error: errMsg(err) };
  }
}

// ================= OWNER (BOSS) BRAIN =================

export type OwnerAction =
  | { type: "message_members"; members: string[]; text: string }
  | { type: "request_update"; members: string[] }
  | { type: "create_task"; member: string; client?: string; title: string; description: string; dueDate: string | null; priority: Priority }
  | { type: "update_task"; taskId: number; status: TaskStatus }
  | { type: "reply_contact"; contactId: number; text: string }
  | { type: "message_number"; phone: string; name: string; text: string }
  | { type: "add_member"; phone: string; name: string; role: string }
  | { type: "add_client"; name: string; company: string; phone: string; email: string; project: string; retainerAmount: string }
  | { type: "message_client"; client: string; text: string }
  | { type: "send_client_update"; client: string; note: string }
  | { type: "remind_client_payment"; client: string; note: string }
  | { type: "schedule_followup"; target: "owner" | "member" | "client" | "contact"; member: string; client?: string; phone: string; note: string; dueDate: string; dueTime: string }
  | { type: "set_leave"; member: string; until: string | null; reason: string }
  | { type: "save_memory"; category: string; content: string }
  | { type: "give_kudos"; member: string; reason: string; shareWithTeam: boolean }
  | { type: "log_meeting"; rawNotes: string; shareWithTeam: boolean }
  | { type: "trigger_deploy"; target: string; action: "deploy" | "rollback" | "status" }
  | { type: "gmail_products"; action: "sync" | "list" | "ingest"; rawText: string }
  | { type: "polish_text"; polished: string }
  | { type: "send_summary" };

export type OwnerContact = {
  id: number;
  name: string;
  phone: string;
  summary: string | null;
  suggestedReply: string | null;
  needsAttention: boolean;
  lastPreview: string | null;
};

export type OwnerInput = {
  s: Settings;
  text: string;
  history: ChatMessage[];
  now: ZonedNow;
  today: string;
  time: string;
  report: DayReport;
  statusText: string;
  contacts: OwnerContact[];
  lastSummary: string | null;
  memoryRules?: string[];
  productsPrompt?: string;
  productsSummary?: string;
  clients?: Client[];
  clientsPrompt?: string;
  clientsSummary?: string;
};

export type OwnerDecision = { reply: string; actions: OwnerAction[]; usedAI: boolean; model: string; error?: string };

function ownerPrompt(i: OwnerInput) {
  const owner = i.s.ownerName.trim() || "the manager";
  const r = i.report;
  const team = r.members.length
    ? r.members
        .map((md) => {
          const m = md.member;
          const note = md.updates.at(-1)?.assessment;
          const state = md.onLeave
            ? `on leave until ${m.leaveUntil}${m.leaveReason ? ` (${m.leaveReason})` : ""}`
            : md.merged
              ? `${md.merged.status} | Done: ${md.merged.completed} | Doing: ${md.merged.inProgress} | Blockers: ${md.merged.blockers}${
                  note ? ` | Review: ${note}` : ""
                }`
              : md.checkin?.sentAt
                ? `no update yet (checkin sent${md.checkin.remindedAt ? ", reminded" : ""})`
                : "no update yet (not asked yet today)";
          return `${m.name}${m.department ? ` [${m.department}, ${m.experienceYears || 15} yrs AI exp]` : ""}${m.role ? ` (${m.role})` : ""}: ${state}`;
        })
        .join("\n")
    : "(no team members yet)";
  const tasksTxt = r.openTasks.length
    ? r.openTasks
        .slice(0, 30)
        .map(
          (t) =>
            `[T${t.id}] ${t.title} assigned to ${t.assigneeName ?? "unassigned"} (${t.status}, ${t.priority}${
              t.dueDate ? `, due ${t.dueDate}${t.dueDate < i.today ? " OVERDUE" : ""}` : ""
            })`,
        )
        .join("\n")
    : "(none)";
  const contactsTxt = i.contacts.length
    ? i.contacts
        .map(
          (c) =>
            `[C${c.id}] ${c.name || `+${c.phone}`}${c.needsAttention ? " (needs attention)" : ""}: ${
              c.summary || c.lastPreview || ""
            }`,
        )
        .join("\n")
    : "(none)";
  const followupsTxt = r.pendingFollowups.length
    ? r.pendingFollowups
        .map((f) => `[F${f.id}] ${f.dueDate} at ${f.dueTime} (${f.targetType}${f.name ? ` ${f.name}` : ""}): ${f.note}`)
        .join("\n")
    : "(none)";

  return `${persona(i.s, i.memoryRules, i.productsPrompt, i.clientsPrompt)}

# You are speaking with ${owner}, your manager. Act as a calm, sharp, reliable human chief of staff and client account partner.
Current time: ${i.today} ${i.time} (${i.s.timezone}). Workday: ${r.workday ? "yes" : "no"}.

# TEAM TODAY (${r.submitted.length} of ${r.members.length} updated)
${team}

# ACTIVE CLIENTS
${i.clientsPrompt || "(no active clients yet)"}

# OPEN TASKS
${tasksTxt}

# SCHEDULED FOLLOWUPS AND REMINDERS
${followupsTxt}

# OUTSIDE CONTACTS IN LAST 48 HOURS
${contactsTxt}
${i.lastSummary ? `\n# LAST DAILY SUMMARY\n${i.lastSummary.slice(0, 1400)}\n` : ""}
# Capabilities and Grammar Polishing Rules
${owner} often types fast with typos, shorthand, or broken grammar (for example: "pls tell rafi he dont sent login fix yet ask him finish tmrw" or "update client black star beauty we finished homepage design").
1. Understand the intent accurately even when spelling or grammar is rough.
2. GRAMMAR FIX BEFORE SENDING: Whenever you generate ANY outgoing text in message_members, message_client, send_client_update, remind_client_payment, reply_contact, message_number, create_task (title/description), or schedule_followup, rewrite it into warm, grammatically spotless, polite, natural human prose. Never copy broken grammar verbatim to teammates or clients.
3. Available actions:
   message_members: send a polished human WhatsApp message to specific team names or ["all"].
   request_update: check in with specific team names or ["all"] right now.
   create_task: assign a clean, well-worded task (member = exact team name, optional client = client name or company if this deliverable is for a client, due_date = YYYY-MM-DD, priority = low/medium/high/urgent).
   update_task: update task status by numeric task_id.
   add_client: register a new client that you will manage alongside ${owner} ("name", "company", "phone", "email", "project", "retainer_amount").
   message_client: send a warm, executive-grade message directly to a saved client ("client" = client name or company, "text" = polished message).
   send_client_update: compose and send a project progress update to a saved client ("client" = client name or company, optional "note" = extra context from ${owner}).
   remind_client_payment: send a polite, relationship-preserving invoice or payment followup to a saved client ("client" = client name or company, optional "note").
   reply_contact: reply warmly and professionally to an outside contact by numeric contact_id from [C#].
   message_number: send a polished WhatsApp message to any phone number (digits with country code), naturally introducing yourself as ${i.s.assistantName} reaching out for ${owner}.
   add_member: add a new person to the team ("phone", "name", "role").
   schedule_followup: schedule a future reminder or followup for "owner" (remind ${owner}), "member" (nudge a teammate later), "client" (follow up with a saved client), or "contact" (follow up with a phone number). Provide due_date (YYYY-MM-DD) and due_time (HH:MM in 24h).
   set_leave: mark a team member on time off (until = YYYY-MM-DD, or null to mark them back at work) with a short reason.
   save_memory: when ${owner} tells you a standing rule, company policy, preference, or key fact to remember ("remember that...", "keep in mind...", "note for future..."), store it cleanly in "content" with category ("rule", "project", "preference", or "policy").
   give_kudos: when ${owner} wants to appreciate, thank, or recognize a teammate ("kudos to Rafi for...", "appreciate Nusrat for..."), send them a warm human note and log the recognition.
   log_meeting: when ${owner} pastes meeting notes or starts with "meeting notes:", extract tasks and recap via raw_notes.
   trigger_deploy: when ${owner} asks to deploy, release, roll back, or check deployment status ("deploy production", "auto deploy now", "rollback staging", "deployment status"), set action to "deploy", "rollback", or "status" and target to the project or environment name (or "default").
   gmail_products: when ${owner} asks to sync or collect products from Gmail ("sync gmail", "collect my gmail products"), set action to "sync"; when they ask about their Gmail products, subscriptions, renewals, or orders, set action to "list" (or answer directly from your Gmail products knowledge); when they paste a receipt/invoice/order email, set action to "ingest" with raw_text.
   polish_text: when ${owner} asks you to fix, rewrite, polish, or draft a message without specifying someone to send it to immediately, return the polished human text in "polished" and include it naturally in "reply".
   send_summary: compile and send today's full summary now.
4. In "reply", confirm naturally what you did (including the polished wording you sent when relaying a message) or answer ${owner}'s question in clean conversational prose. Remember: NO emojis, NO hyphens (-), NO underscores (_), NO bullet symbols, NO asterisks (*).

# Output ONLY valid JSON:
{
  "reply": string,
  "actions": [
    { "type": "message_members", "members": [string], "text": string }
    | { "type": "request_update", "members": [string] }
    | { "type": "create_task", "member": string, "client": string, "title": string, "description": string, "due_date": string | null, "priority": "low" | "medium" | "high" | "urgent" }
    | { "type": "update_task", "task_id": number, "status": "todo" | "in_progress" | "blocked" | "done" }
    | { "type": "add_client", "name": string, "company": string, "phone": string, "email": string, "project": string, "retainer_amount": string }
    | { "type": "message_client", "client": string, "text": string }
    | { "type": "send_client_update", "client": string, "note": string }
    | { "type": "remind_client_payment", "client": string, "note": string }
    | { "type": "reply_contact", "contact_id": number, "text": string }
    | { "type": "message_number", "phone": string, "name": string, "text": string }
    | { "type": "add_member", "phone": string, "name": string, "role": string }
    | { "type": "schedule_followup", "target": "owner" | "member" | "client" | "contact", "member": string, "client": string, "phone": string, "note": string, "due_date": string, "due_time": string }
    | { "type": "set_leave", "member": string, "until": string | null, "reason": string }
    | { "type": "save_memory", "category": string, "content": string }
    | { "type": "give_kudos", "member": string, "reason": string, "share_with_team": boolean }
    | { "type": "log_meeting", "raw_notes": string, "share_with_team": boolean }
    | { "type": "trigger_deploy", "target": string, "action": "deploy" | "rollback" | "status" }
    | { "type": "gmail_products", "action": "sync" | "list" | "ingest", "raw_text": string }
    | { "type": "polish_text", "polished": string }
    | { "type": "send_summary" }
  ]
}`;
}

function normalizeOwner(json: Rec, i: OwnerInput): Omit<OwnerDecision, "usedAI" | "model"> {
  const actions: OwnerAction[] = [];
  for (const raw of arr(json.actions).slice(0, 10)) {
    const a = rec(raw);
    const type = str(a.type);
    const names = arr(a.members).map(str).filter(Boolean);
    if (type === "message_members" && names.length && str(a.text).trim()) {
      actions.push({ type, members: names, text: sanitizeHumanText(str(a.text)).slice(0, 2000) });
    } else if (type === "request_update") {
      actions.push({ type, members: names.length ? names : ["all"] });
    } else if (type === "create_task" && str(a.member) && str(a.title)) {
      const due = str(a.due_date).trim();
      const cli = str(a.client).trim();
      actions.push({
        type,
        member: str(a.member),
        ...(cli ? { client: cli } : {}),
        title: sanitizeHumanText(str(a.title)).replace(/[.]+$/, "").slice(0, 200),
        description: sanitizeHumanText(str(a.description)).slice(0, 1000),
        dueDate: due ? parseDue(due, i.today) : null,
        priority: pickEnum(a.priority, PRIORITIES, "medium"),
      });
    } else if (type === "update_task" && toId(a.task_id) > 0) {
      actions.push({ type, taskId: toId(a.task_id), status: pickEnum(a.status, TASK_STATUSES, "in_progress") });
    } else if (type === "add_client" && str(a.name).trim()) {
      const rawPhone = str(a.phone).trim();
      const phone = rawPhone ? normalizePhone(rawPhone, i.s.timezone) : "";
      actions.push({
        type,
        name: sanitizeHumanText(str(a.name)).slice(0, 90),
        company: sanitizeHumanText(str(a.company)).slice(0, 120),
        phone: phone && !phoneError(phone) ? phone : "",
        email: str(a.email).trim().slice(0, 140),
        project: polishGrammarOffline(str(a.project)).replace(/[.]+$/, "").slice(0, 240),
        retainerAmount: sanitizeHumanText(str(a.retainer_amount)).slice(0, 80),
      });
    } else if (type === "message_client" && str(a.client).trim() && str(a.text).trim()) {
      actions.push({
        type,
        client: str(a.client).trim(),
        text: sanitizeHumanText(str(a.text)).slice(0, 2000),
      });
    } else if (type === "send_client_update" && str(a.client).trim()) {
      actions.push({
        type,
        client: str(a.client).trim(),
        note: polishGrammarOffline(str(a.note)).slice(0, 800),
      });
    } else if (type === "remind_client_payment" && str(a.client).trim()) {
      actions.push({
        type,
        client: str(a.client).trim(),
        note: polishGrammarOffline(str(a.note)).slice(0, 800),
      });
    } else if (type === "reply_contact" && toId(a.contact_id) > 0 && str(a.text).trim()) {
      actions.push({ type, contactId: toId(a.contact_id), text: sanitizeHumanText(str(a.text)).slice(0, 2000) });
    } else if (type === "message_number" && str(a.text).trim()) {
      const phone = normalizePhone(str(a.phone), i.s.timezone);
      if (phone.length >= 10 && phone.length <= 15) {
        actions.push({
          type,
          phone,
          name: sanitizeHumanText(str(a.name)).slice(0, 80),
          text: sanitizeHumanText(str(a.text)).slice(0, 2000),
        });
      }
    } else if (type === "add_member") {
      const phone = normalizePhone(str(a.phone), i.s.timezone);
      const nm = sanitizeHumanText(str(a.name)).slice(0, 80);
      if (!phoneError(phone) && nm) {
        actions.push({ type, phone, name: nm, role: sanitizeHumanText(str(a.role)).slice(0, 80) });
      }
    } else if (type === "schedule_followup" && str(a.note).trim()) {
      const target = pickEnum(a.target, ["owner", "member", "client", "contact"] as const, "owner");
      const dueDate = parseDue(str(a.due_date), i.today) ?? i.today;
      const dueTime = /^\d{2}:\d{2}$/.test(str(a.due_time).trim()) ? str(a.due_time).trim() : "10:00";
      const cli = str(a.client).trim();
      actions.push({
        type,
        target,
        member: str(a.member).trim(),
        ...(cli ? { client: cli } : {}),
        phone: normalizePhone(str(a.phone), i.s.timezone),
        note: polishGrammarOffline(str(a.note)).slice(0, 500),
        dueDate,
        dueTime,
      });
    } else if (type === "set_leave" && str(a.member).trim()) {
      const rawUntil = str(a.until).trim();
      const until = rawUntil && rawUntil.toLowerCase() !== "null" ? parseDue(rawUntil, i.today) ?? i.today : null;
      actions.push({
        type,
        member: str(a.member).trim(),
        until,
        reason: sanitizeHumanText(str(a.reason)).slice(0, 200),
      });
    } else if (type === "save_memory" && str(a.content).trim()) {
      actions.push({
        type,
        category: pickEnum(a.category, ["rule", "project", "preference", "policy"] as const, "rule"),
        content: polishGrammarOffline(str(a.content)).slice(0, 600),
      });
    } else if (type === "give_kudos" && str(a.member).trim() && str(a.reason).trim()) {
      actions.push({
        type,
        member: str(a.member).trim(),
        reason: polishGrammarOffline(str(a.reason)).slice(0, 400),
        shareWithTeam: a.share_with_team === true || a.share_with_team === "true",
      });
    } else if (type === "log_meeting" && str(a.raw_notes).trim()) {
      actions.push({
        type,
        rawNotes: str(a.raw_notes).trim().slice(0, 4000),
        shareWithTeam: a.share_with_team === true || a.share_with_team === "true",
      });
    } else if (type === "trigger_deploy") {
      actions.push({
        type,
        target: str(a.target).trim() || "default",
        action: pickEnum(a.action, ["deploy", "rollback", "status"] as const, "deploy"),
      });
    } else if (type === "gmail_products") {
      actions.push({
        type,
        action: pickEnum(a.action, ["sync", "list", "ingest"] as const, "list"),
        rawText: str(a.raw_text).trim().slice(0, 5000),
      });
    } else if (type === "polish_text" && str(a.polished).trim()) {
      actions.push({ type, polished: sanitizeHumanText(str(a.polished)).slice(0, 2000) });
    } else if (type === "send_summary") {
      actions.push({ type });
    }
  }
  return { reply: sanitizeHumanText(str(json.reply)).slice(0, 3000), actions };
}

function helpText(s: Settings, offline: boolean) {
  const lines = [
    `I am ${s.assistantName}, here to help you manage the team smoothly. You can write to me naturally, even in quick shorthand or rough grammar, and I will clean everything up before sending it out.`,
    "",
    "Some things you can ask me anytime:",
    "Ask how the team is doing or who has not updated yet.",
    "Tell a teammate or everyone something, for example: tell Rafi he dont sent login fix yet ask him finish tomorrow.",
    "Assign work, for example: assign Rafi to finish the login bug by Friday.",
    "Fix or draft a message, for example: polish: i cant join metting today pls reschedule tmrw.",
    "Schedule a reminder or followup, for example: remind me tomorrow at 4pm to review payroll, or follow up with Rafi in 2 hours about the deployment.",
    "Mark time off, for example: Rafi is on leave until Thursday.",
    "Add someone to the team, for example: add Sumi 01712345678 as marketing.",
    "Text any number for you, for example: message 01712345678: we will share the revised invoice by Friday.",
    "Or ask for today's summary.",
  ];
  if (offline) {
    lines.push("", "Right now I am running in local rule mode. Add an OpenRouter key in Settings whenever you want full conversational intelligence.");
  }
  return sanitizeHumanText(lines.join("\n"));
}

/** Reads "add Sumi 01712345678 as marketing" / "01712345678 add this as sales" style requests. */
function parseAddMember(text: string, timezone: string): { phone: string; name: string; role: string } | null {
  const raw = /(\+?\d[\d\s().-]{8,}\d)/.exec(text)?.[1];
  if (!raw) return null;
  const phone = normalizePhone(raw, timezone);
  if (phoneError(phone)) return null;
  const asIdx = text.toLowerCase().lastIndexOf(" as ");
  const head = asIdx >= 0 ? text.slice(0, asIdx) : text;
  const tail = asIdx >= 0 ? text.slice(asIdx + 4) : "";
  const strip = (v: string) =>
    v
      .replace(/\b(add|this|that|number|whatsapp|contact|person|please|pls|plz|new|to|on|the|a|an|team|member)\b/gi, " ")
      .replace(/[\s"“'.,;:]+/g, " ")
      .trim();
  const headClean = strip(head.replace(raw, " "));
  const quoted = /["“']([^"”']{2,40})["”']/.exec(text)?.[1]?.trim();
  const words = headClean.split(/\s+/).filter((w) => /^[A-Za-z]{2,}$/.test(w));
  const guessedName = words.slice(0, 2).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ");
  const name = (quoted || guessedName).replace(/\s+/g, " ").trim().slice(0, 80);
  const role = (tail ? strip(tail) : headClean.replace(new RegExp(escapeRegex(name), "i"), " ").replace(/\s+/g, " ").trim()).slice(0, 80);
  return { phone, name, role };
}

function offlineOwner(i: OwnerInput): OwnerDecision {
  const t = i.text.trim();
  const base = { usedAI: false, model: "offline" };
  const offline = !getAIConfig().configured;
  const names = i.report.members.map((md) => md.member.name);
  const owner = i.s.ownerName.trim();
  const findNames = (s: string) =>
    /\b(all|everyone|everybody|team|whole team)\b/i.test(s)
      ? ["all"]
      : names.filter((n) => new RegExp(`\\b${escapeRegex(first(n))}\\b`, "i").test(s));
  const label = (ms: string[]) => (ms[0] === "all" ? "everyone on the team" : ms.join(", "));

  // 1. Explicit grammar polish / rewrite / draft request
  const polishMatch =
    /^(?:polish|rewrite|fix(?:\s+grammar)?|proofread|correct|clean\s+up|draft|rephrase)\s*(?::|,|\s+)?([\s\S]+)$/i.exec(t);
  if (polishMatch) {
    const rawDraft = polishMatch[1].replace(/^["“']+|["”']+$/g, "").trim();
    const polished = polishGrammarOffline(rawDraft);
    return {
      ...base,
      reply: sanitizeHumanText(`Here is a clean, natural version you can send:\n\n${polished}`),
      actions: [{ type: "polish_text", polished }],
    };
  }

  // 1b. Meeting notes -> tasks & recap
  const meetingMatch = /^(?:meeting(?:\s+notes)?|standup\s+notes|call\s+notes|sync\s+notes)\s*[:,-]?\s*([\s\S]+)$/i.exec(t);
  if (meetingMatch) {
    return {
      ...base,
      reply: "",
      actions: [{ type: "log_meeting", rawNotes: meetingMatch[1].trim(), shareWithTeam: /\bshare|send to team|everyone\b/i.test(t) }],
    };
  }

  // 1c. Memory / SOP rules ("remember that ...", "keep in mind ...")
  const memoryMatch = /^(?:pls\s+|please\s+)?(?:remember(?:\s+that)?|keep\s+in\s+mind(?:\s+that)?|save\s+rule|note\s+for\s+future)\s*[:,-]?\s*([\s\S]+)$/i.exec(
    t,
  );
  if (memoryMatch) {
    const cleanRule = polishGrammarOffline(memoryMatch[1].trim());
    return {
      ...base,
      reply: sanitizeHumanText(`Noted, I will keep this in mind going forward: "${cleanRule}"`),
      actions: [{ type: "save_memory", category: "rule", content: cleanRule }],
    };
  }

  // 1d. Kudos / appreciation ("kudos to Rafi for ...", "appreciate Nusrat for ...", "thank Karim for ...")
  const kudosMatch =
    /^(?:pls\s+|please\s+)?(?:kudos(?:\s+to)?|appreciate|praise|shoutout(?:\s+to)?|thank)\s+([A-Za-z]+)\s+(?:for|on|about|:)\s*([\s\S]+)$/i.exec(
      t,
    );
  if (kudosMatch) {
    const ms = findNames(kudosMatch[1]).filter((x) => x !== "all");
    if (ms.length === 1) {
      const cleanReason = polishGrammarOffline(kudosMatch[2].trim()).replace(/[.]+$/, "");
      return {
        ...base,
        reply: "",
        actions: [{ type: "give_kudos", member: ms[0], reason: cleanReason, shareWithTeam: /\bshare|everyone|team\b/i.test(t) }],
      };
    }
  }

  // 1e. Auto Deploy / Release / Rollback commands
  if (/^(?:pls\s+|please\s+)?(?:deploy(?:\s+status)?|deployment\s+status|check\s+deploy(?:ments?)?)$/i.test(t)) {
    return {
      ...base,
      reply: "",
      actions: [{ type: "trigger_deploy", target: "default", action: "status" }],
    };
  }
  const rollbackMatch = /^(?:pls\s+|please\s+)?(?:rollback|roll\s+back|revert\s+deploy(?:ment)?)(?:\s+(?:for|on|to))?\s*([A-Za-z0-9\s]*)$/i.exec(t);
  if (rollbackMatch) {
    return {
      ...base,
      reply: "",
      actions: [{ type: "trigger_deploy", target: rollbackMatch[1].trim() || "default", action: "rollback" }],
    };
  }
  const deployCmdMatch = /^(?:pls\s+|please\s+)?(?:auto\s+deploy|deploy|release\s+build|ship\s+release)(?:\s+(?:now|to|for|on))?\s*([A-Za-z0-9\s]*)$/i.exec(
    t,
  );
  if (deployCmdMatch && !/\b(assign|tell|ask|remind|follow)\b/i.test(t)) {
    const cleanTarget = deployCmdMatch[1].replace(/\b(now|right\s+now|please|pls)\b/gi, "").trim() || "default";
    return {
      ...base,
      reply: "",
      actions: [{ type: "trigger_deploy", target: cleanTarget, action: "deploy" }],
    };
  }

  // 1f. Super Brain Gmail Product Collector & Queries
  const ingestEmailMatch = /^(?:collect\s+product|save\s+receipt|save\s+product|gmail\s+receipt|product\s+email)\s*[:,-]\s*([\s\S]+)$/i.exec(t);
  if (ingestEmailMatch) {
    return {
      ...base,
      reply: "",
      actions: [{ type: "gmail_products", action: "ingest", rawText: ingestEmailMatch[1].trim() }],
    };
  }
  if (/\b(?:sync|collect|fetch|pull|scan|import)\b[\s\S]*\b(?:gmail|email|inbox|products?)\b/i.test(t)) {
    return {
      ...base,
      reply: "",
      actions: [{ type: "gmail_products", action: "sync", rawText: "" }],
    };
  }
  if (/\b(?:gmail\s+products?|my\s+products?|subscriptions?|renewals?|active\s+tools?|billing\s+stack|saas\s+stack)\b/i.test(t)) {
    return {
      ...base,
      reply: sanitizeHumanText(i.productsSummary || "No Gmail products have been collected yet. Open Super Brain to sync your Gmail or paste an order email."),
      actions: [],
    };
  }
  if (/\b(?:super\s*brain|executive\s+brief(?:ing)?|full\s+brief(?:ing)?|brain\s+status)\b/i.test(t)) {
    const brief = [
      `Super Brain Briefing for ${i.today}:`,
      i.statusText,
      i.clientsSummary ? `\nClient Accounts: ${i.clientsSummary}` : "",
      i.productsSummary ? `\nProducts and Subscriptions: ${i.productsSummary}` : "",
      i.memoryRules?.length ? `\nActive Standing Rules: ${i.memoryRules.length} saved in memory.` : "",
    ]
      .filter(Boolean)
      .join("\n");
    return {
      ...base,
      reply: sanitizeHumanText(brief),
      actions: [],
    };
  }

  // 1g. Client Account Partner commands (add client, update client, message client, payment nudge, client status)
  const addClientMatch =
    /^(?:pls\s+|please\s+)?(?:add|create|register|onboard)\s+client\s*[:,-]?\s*([A-Za-z0-9\s.'&]+?)(?:\s+(?:for|on|project)\s+([\s\S]+))?$/i.exec(
      t,
    );
  if (addClientMatch) {
    const rawHeader = addClientMatch[1].trim();
    const phoneInHeader = /(\+?\d[\d\s().-]{8,}\d)/.exec(t)?.[1];
    const phone = phoneInHeader ? normalizePhone(phoneInHeader, i.s.timezone) : "";
    const emailInText = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/.exec(t)?.[1] ?? "";
    const cleanName = rawHeader
      .replace(phoneInHeader ?? "", "")
      .replace(emailInText, "")
      .trim()
      .slice(0, 80);
    const project = addClientMatch[2]
      ? polishGrammarOffline(addClientMatch[2].replace(phoneInHeader ?? "", "").replace(emailInText, "").trim()).replace(/[.]+$/, "")
      : "";
    if (cleanName) {
      return {
        ...base,
        reply: "",
        actions: [
          {
            type: "add_client",
            name: cleanName,
            company: "",
            phone: phone && !phoneError(phone) ? phone : "",
            email: emailInText,
            project,
            retainerAmount: "",
          },
        ],
      };
    }
  }

  const clientList = i.clients ?? [];
  const findClientHit = (textToScan: string) =>
    clientList.find(
      (c) =>
        new RegExp(`\\b${escapeRegex(first(c.name))}\\b`, "i").test(textToScan) ||
        (c.company && new RegExp(`\\b${escapeRegex(c.company)}\\b`, "i").test(textToScan)),
    ) ?? null;

  const clientPayMatch =
    /^(?:pls\s+|please\s+)?(?:remind|nudge|follow\s*up\s+with)\s+(?:client\s+)?([\s\S]+?)\s+(?:about|for|on)\s+(?:the\s+)?(?:invoice|payment|billing|retainer)(?:\s*[:,-]?\s*([\s\S]*))?$/i.exec(
      t,
    );
  if (clientPayMatch) {
    const hit = findClientHit(clientPayMatch[1]);
    const clientRef = hit ? hit.name : clientPayMatch[1].trim();
    return {
      ...base,
      reply: "",
      actions: [{ type: "remind_client_payment", client: clientRef, note: clientPayMatch[2]?.trim() || "" }],
    };
  }

  const clientUpdateMatch =
    /^(?:pls\s+|please\s+)?(?:send\s+(?:a\s+)?(?:project\s+|progress\s+)?update\s+to(?:\s+client)?|update\s+client)\s+([\s\S]+?)(?:\s*(?::|,|\bthat\b)\s*([\s\S]+))?$/i.exec(
      t,
    );
  if (clientUpdateMatch) {
    const hit = findClientHit(clientUpdateMatch[1]);
    const clientRef = hit ? hit.name : clientUpdateMatch[1].trim();
    return {
      ...base,
      reply: "",
      actions: [{ type: "send_client_update", client: clientRef, note: clientUpdateMatch[2]?.trim() || "" }],
    };
  }

  const msgClientExplicit =
    /^(?:pls\s+|please\s+)?(?:message|msg|tell|text|inform)\s+client\s+([\s\S]+?)\s*(?::|,|\bthat\b)\s*([\s\S]+)$/i.exec(t);
  if (msgClientExplicit) {
    const hit = findClientHit(msgClientExplicit[1]);
    const clientRef = hit ? hit.name : msgClientExplicit[1].trim();
    const polished = polishGrammarOffline(msgClientExplicit[2].trim());
    return {
      ...base,
      reply: "",
      actions: [{ type: "message_client", client: clientRef, text: polished }],
    };
  }

  if (/\b(?:my\s+clients?|client\s+status|active\s+clients?|client\s+projects?|client\s+invoices?|how\s+are\s+(?:my\s+)?clients)\b/i.test(t)) {
    return {
      ...base,
      reply: sanitizeHumanText(i.clientsSummary || "You have not added any clients yet. Open Clients in the sidebar or say add client Name for Project."),
      actions: [],
    };
  }

  // 2. Forwarded messages
  if (t.startsWith("[Forwarded]")) {
    const body = polishGrammarOffline(t.replace(/^\[Forwarded\]\s*/, ""));
    return {
      ...base,
      reply: sanitizeHumanText(
        `I received the forwarded note: "${body.length > 180 ? `${body.slice(0, 179)}...` : body}". Let me know if you would like me to assign it to ${
          names[0] ? first(names[0]) : "someone on the team"
        }, reply to the sender, or set a reminder.`,
      ),
      actions: [],
    };
  }

  // 3. Summary request
  if (/^(summary|report|daily summary|send (me )?(the |today'?s )?summary|wrap\s*up)\b/i.test(t)) {
    return { ...base, reply: "", actions: [{ type: "send_summary" }] };
  }

  // 4. Scheduled reminders / follow-ups ("remind me tomorrow at 4pm to...", "follow up with Rafi in 2 hours about...")
  const remindMe =
    /^(?:pls\s+|please\s+)?remind\s+me\s+([\s\S]+?)\s+(?:to|about|that)\s+([\s\S]+)$/i.exec(t) ??
    /^(?:pls\s+|please\s+)?set\s+(?:a\s+)?reminder\s+([\s\S]+?)\s+(?:to|about|for)\s+([\s\S]+)$/i.exec(t);
  if (remindMe) {
    const when = parseTimeExpr(remindMe[1], i.now);
    const note = polishGrammarOffline(remindMe[2]);
    return {
      ...base,
      reply: sanitizeHumanText(`Got it, I will remind you on ${when.date} at ${when.time}: ${note}`),
      actions: [{ type: "schedule_followup", target: "owner", member: "", phone: "", note, dueDate: when.date, dueTime: when.time }],
    };
  }

  const followupMember =
    /^(?:pls\s+|please\s+)?(?:follow\s*up\s+with|nudge|remind)\s+([A-Za-z]+)\s+((?:in\s+\d+\s*(?:m|min|mins|minutes?|h|hr|hrs|hours?)|tomorrow|tmrw|at\s+\d[\d:apm\s]*))(?:\s+(?:to|about|that))?\s*([\s\S]+)$/i.exec(
      t,
    );
  if (followupMember) {
    const ms = findNames(followupMember[1]).filter((x) => x !== "all");
    if (ms.length === 1) {
      const when = parseTimeExpr(followupMember[2], i.now);
      const note = polishGrammarOffline(followupMember[3]);
      return {
        ...base,
        reply: sanitizeHumanText(`Scheduled. I will follow up with ${ms[0]} on ${when.date} at ${when.time} regarding: ${note}`),
        actions: [{ type: "schedule_followup", target: "member", member: ms[0], phone: "", note, dueDate: when.date, dueTime: when.time }],
      };
    }
  }

  // 5. Leave / back from leave ("Rafi is on leave until Friday", "Rafi is back today")
  const backFromLeave = /^([A-Za-z]+(?:\s+[A-Za-z]+)?)\s+is\s+back(?:\s+(?:at\s+work|from\s+leave|today))?[.!]*$/i.exec(t);
  if (backFromLeave) {
    const ms = findNames(backFromLeave[1]).filter((x) => x !== "all");
    if (ms.length === 1) {
      return {
        ...base,
        reply: "",
        actions: [{ type: "set_leave", member: ms[0], until: null, reason: "" }],
      };
    }
  }
  const setLeaveMatch =
    /^([A-Za-z]+(?:\s+[A-Za-z]+)?)\s+is\s+(?:on\s+leave|off|out|sick|away)(?:\s+(?:until|till|through|for)\s+([A-Za-z0-9\s-]+))?[.!]*$/i.exec(
      t,
    );
  if (setLeaveMatch) {
    const ms = findNames(setLeaveMatch[1]).filter((x) => x !== "all");
    if (ms.length === 1) {
      const until = (setLeaveMatch[2] ? parseDue(setLeaveMatch[2], i.today) : null) ?? i.today;
      return {
        ...base,
        reply: "",
        actions: [{ type: "set_leave", member: ms[0], until, reason: "Time off noted by manager" }],
      };
    }
  }

  // 6. Message an arbitrary phone number (with automatic grammar polishing)
  const num =
    /^(?:pls\s+|please\s+)?(?:message|msg|text|tell|whatsapp|send(?:\s+a\s+message)?(?:\s+to)?)\s+(\+?\d[\d\s()-]{8,}\d)\s*(?::|,|-|\bthat\b|\bto\b)?\s*([\s\S]+)$/i.exec(
      t,
    );
  if (num) {
    const phone = normalizePhone(num[1], i.s.timezone);
    if (phone.length >= 10 && phone.length <= 15) {
      const polishedBody = polishGrammarOffline(num[2].trim());
      const text = owner
        ? sanitizeHumanText(`Hello, this is ${i.s.assistantName} reaching out on behalf of ${owner}. ${polishedBody}`)
        : polishedBody;
      return {
        ...base,
        reply: sanitizeHumanText(`I polished your note and sent it to +${phone}:\n\n"${text}"`),
        actions: [{ type: "message_number", phone, name: "", text }],
      };
    }
  }

  // 7. Request immediate check-ins
  if (/\b(check\s*in|collect updates|ask (everyone |the team )?for (their )?updates?|request updates?)\b/i.test(t)) {
    const ms = findNames(t);
    return {
      ...base,
      reply: sanitizeHumanText(`Checking in with ${ms.length ? label(ms) : "everyone on the team"} for their update right now.`),
      actions: [{ type: "request_update", members: ms.length ? ms : ["all"] }],
    };
  }

  // 8. Broadcast or direct message to teammates (with grammar fixing!)
  let m = /^(?:pls\s+|please\s+)?(?:broadcast|announce)\s*[:-]?\s*([\s\S]+)$/i.exec(t);
  if (m) {
    const cleanMsg = polishGrammarOffline(m[1].trim());
    return {
      ...base,
      reply: sanitizeHumanText(`I cleaned up the message and shared it with everyone on the team:\n\n"${cleanMsg}"`),
      actions: [{ type: "message_members", members: ["all"], text: cleanMsg }],
    };
  }
  m =
    /^(?:pls\s+|please\s+)?(?:tell|message|msg|text|ask|remind|inform|notify)\s+(?:to\s+)?([\s\S]+?)\s*(?::|,|\s-\s|\bthat\b|\bto\b)\s*([\s\S]+)$/i.exec(
      t,
    ) ??
    /^(?:pls\s+|please\s+)?(?:tell|message|msg|text|ask|remind|inform|notify)\s+(?:to\s+)?(everyone|everybody|all|the team|team|\S+)\s+([\s\S]+)$/i.exec(
      t,
    );
  if (m) {
    const ms = findNames(m[1]);
    if (ms.length) {
      if (/^(?:pls\s+|please\s+)?(?:remind|ask)/i.test(t) && /\b(?:update|status|report)\b/i.test(m[2])) {
        return {
          ...base,
          reply: sanitizeHumanText(`Checking in with ${label(ms)} for a quick status update right now.`),
          actions: [{ type: "request_update", members: ms }],
        };
      }
      const rawBody = m[2].trim();
      // Convert third-person boss shorthand ("he dont sent login fix yet ask him finish tmrw") to second-person polite note
      const secondPerson = rawBody
        .replace(/\b(?:he|she)\s+(?:dont|doesn'?t|didnt|didn'?t|hasnt|hasn'?t)\b/gi, "you haven't")
        .replace(/\bask\s+(?:him|her)\s+(?:to\s+)?/gi, "could you please ")
        .replace(/\btell\s+(?:him|her)\s+(?:to\s+)?/gi, "please ")
        .replace(/\b(?:him|her)\b/gi, "you")
        .replace(/\b(?:his|her)\b/gi, "your");
      const polishedBody = polishGrammarOffline(secondPerson);
      const finalMsg =
        ms[0] === "all"
          ? sanitizeHumanText(`Hi everyone, ${owner ? `${owner} wanted me to share a quick note: ` : ""}${polishedBody}`)
          : sanitizeHumanText(`Hi ${first(ms[0])}, ${owner ? `${owner} asked me to pass this along: ` : ""}${polishedBody}`);
      return {
        ...base,
        reply: sanitizeHumanText(`I polished your message and sent it to ${label(ms)}:\n\n"${finalMsg}"`),
        actions: [{ type: "message_members", members: ms, text: finalMsg }],
      };
    }

    const cliHit = findClientHit(m[1]);
    if (cliHit) {
      const polishedBody = polishGrammarOffline(
        m[2]
          .trim()
          .replace(/\b(?:he|she)\s+(?:dont|doesn'?t|didnt|didn'?t|hasnt|hasn'?t)\b/gi, "you haven't")
          .replace(/\bask\s+(?:him|her)\s+(?:to\s+)?/gi, "could you please ")
          .replace(/\btell\s+(?:him|her)\s+(?:to\s+)?/gi, "please "),
      );
      return {
        ...base,
        reply: "",
        actions: [{ type: "message_client", client: cliHit.name, text: polishedBody }],
      };
    }
  }

  // 9. Assign task (with grammar fixing on title)
  m = /^(?:pls\s+|please\s+)?(?:assign|task)\s+([\s\S]+?)\s*(?::|\bto\b)\s*([\s\S]+?)(?:\s+by\s+([\w\s-]+))?$/i.exec(t);
  if (m) {
    const ms = findNames(m[1]).filter((n) => n !== "all");
    if (ms.length === 1) {
      const due = m[3] ? parseDue(m[3], i.today) : null;
      const cleanTitle = polishGrammarOffline(m[2].trim()).replace(/[.]+$/, "");
      return {
        ...base,
        reply: sanitizeHumanText(
          `Assigned "${cleanTitle}" to ${ms[0]}${due ? `, due ${due},` : ""} and sent them a note right away.`,
        ),
        actions: [{ type: "create_task", member: ms[0], title: cleanTitle.slice(0, 200), description: "", dueDate: due, priority: "medium" }],
      };
    }
  }

  // 10. Add member
  if (/\badd\b|\bnew member\b|\bonboard\b|\bhire\b/i.test(t) || /^\s*\+?\d{8,}\s/.test(t)) {
    const parsed = parseAddMember(t, i.s.timezone);
    if (parsed) {
      if (!parsed.name) {
        return {
          ...base,
          reply: sanitizeHumanText(
            `I have the number +${parsed.phone}. What name should I save them under? For example, say add Sumi ${parsed.phone} as ${
              parsed.role || "marketing"
            }.`,
          ),
          actions: [],
        };
      }
      return {
        ...base,
        reply: "",
        actions: [{ type: "add_member", phone: parsed.phone, name: parsed.name, role: parsed.role }],
      };
    }
  }

  // 11. Who hasn't updated?
  if (/\b(who|which|anyone)\b[\s\S]*\b(not|n'?t|dont|didnt|hasnt|missing|pending|yet)\b/i.test(t)) {
    const missing = i.report.missing.map((x) => x.member.name);
    const away = i.report.onLeave.map((x) => x.member.name);
    return {
      ...base,
      reply: sanitizeHumanText(
        !i.report.members.length
          ? "You have not added any team members yet."
          : missing.length
            ? `Still waiting to hear from ${missing.join(", ")}.${away.length ? ` (${away.join(", ")} on time off today.)` : ""}`
            : `Everyone active has shared their update today.${away.length ? ` (${away.join(", ")} on time off.)` : ""}`,
      ),
      actions: [],
    };
  }

  // 11.5 Open tasks query ("Show my open tasks", "what tasks are open?", "list tasks")
  if (/\b(?:open\s+tasks?|my\s+tasks?|all\s+tasks?|pending\s+tasks?|list\s+tasks?|show\s+(?:my\s+)?tasks?|what\s+tasks)\b/i.test(t)) {
    const open = i.report.openTasks;
    if (!open.length) {
      return {
        ...base,
        reply: sanitizeHumanText("You have zero open tasks right now. Everything on the board is completed."),
        actions: [],
      };
    }
    const lines = open
      .slice(0, 10)
      .map(
        (tk) =>
          `${tk.title} (${tk.assigneeName ?? "unassigned"}, ${tk.status.replace("_", " ")}${tk.dueDate ? `, due ${tk.dueDate}` : ""})`,
      );
    return {
      ...base,
      reply: sanitizeHumanText(
        `You currently have ${open.length} open task${open.length === 1 ? "" : "s"}:\n\n${lines.join("\n")}`,
      ),
      actions: [],
    };
  }

  // 12. Status / standup / blockers
  if (/\b(status|standup|update|upadte|udpate|how|progress|progres|team|blocked|blockers?|today|report)\b/i.test(t)) {
    return { ...base, reply: sanitizeHumanText(i.statusText), actions: [] };
  }

  // 13. Greeting
  if (/^(hi+|hello|hey+|salam|assalamu|good\s(morning|afternoon|evening))\b/i.test(t)) {
    const stat = i.report.members.length
      ? ` ${i.report.submitted.length} of ${i.report.members.length} updates are in so far today.`
      : "";
    return {
      ...base,
      reply: sanitizeHumanText(`Hello${owner ? ` ${first(owner)}` : ""}, hope your day is going smoothly.${stat}\n\n${helpText(i.s, offline)}`),
      actions: [],
    };
  }

  // 14. If the owner typed a rough sentence mentioning a teammate without a command verb ("rafi login page still broken tell him fix today")
  const mentioned = findNames(t).filter((x) => x !== "all");
  if (mentioned.length === 1 && t.split(/\s+/).length >= 4) {
    const cleaned = polishGrammarOffline(
      t
        .replace(new RegExp(`\\b${escapeRegex(first(mentioned[0]))}\\b`, "gi"), "")
        .replace(/\b(?:tell|ask)\s+(?:him|her)\s+(?:to\s+)?/gi, "please "),
    );
    const msgText = sanitizeHumanText(
      `Hi ${first(mentioned[0])}, ${owner ? `${owner} asked me to check in with you: ` : ""}${cleaned}`,
    );
    return {
      ...base,
      reply: sanitizeHumanText(`I polished your note and sent it to ${mentioned[0]}:\n\n"${msgText}"`),
      actions: [{ type: "message_members", members: [mentioned[0]], text: msgText }],
    };
  }

  return { ...base, reply: helpText(i.s, offline), actions: [] };
}

export async function ownerBrain(i: OwnerInput): Promise<OwnerDecision> {
  if (!getAIConfig().configured) return offlineOwner(i);
  try {
    const { json, model } = await askJSON(i.s, ownerPrompt(i), i.history, i.text, 1600);
    return { ...normalizeOwner(json, i), usedAI: true, model };
  } catch (err) {
    console.error("[chitti] owner brain failed, using offline fallback:", errMsg(err));
    return { ...offlineOwner(i), error: errMsg(err) };
  }
}

// ================= DEDICATED CLIENT PARTNER BRAIN =================

export type ClientBrainInput = {
  s: Settings;
  client: Client;
  text: string;
  history: ChatMessage[];
  today: string;
  time: string;
  openTasks: Task[];
  completedTasks: Task[];
  teammates: Member[];
  memoryRules?: string[];
};

export type ClientBrainDecision = {
  intent: "status_inquiry" | "change_request" | "billing" | "meeting_request" | "approval" | "urgent_issue" | "greeting" | "other";
  urgency: "low" | "normal" | "high";
  summary: string;
  reply: string;
  suggestedReply: string;
  newTask: { title: string; description: string; assignee: string; priority: Priority; dueDate: string | null } | null;
  notifyOwner: boolean;
  ownerNote: string;
  usedAI: boolean;
  model: string;
  error?: string;
};

function clientBrainPrompt(i: ClientBrainInput) {
  const owner = i.s.ownerName.trim() || "the founder";
  const openTxt = i.openTasks.length
    ? i.openTasks.map((t) => fmtTask(t, i.today)).join("\n")
    : "(none currently listed)";
  const doneTxt = i.completedTasks.length
    ? i.completedTasks.slice(0, 6).map((t) => t.title).join(", ")
    : "(none logged yet)";
  const teamTxt = i.teammates.length
    ? i.teammates.map((m) => `${m.name}${m.role ? ` (${m.role})` : ""}`).join(", ")
    : "(unassigned)";

  return `${persona(i.s, i.memoryRules)}

# Dedicated Client Conversation
You are chatting on WhatsApp with valued client ${i.client.name}${i.client.company ? ` from ${i.client.company}` : ""}.
You represent ${owner}${i.s.companyName ? ` and ${i.s.companyName}` : ""} directly, speaking with the same warmth, clarity, ownership, and executive polish as ${owner} personally would.
Current date and time: ${i.today} ${i.time}.

# Client Profile & Project Context
Project: ${i.client.project || "Active engagement"}
Account status: ${i.client.status}
Next milestone: ${i.client.nextMilestone || "In progress"}
Retainer: ${i.client.retainerAmount || "Not set"}
Invoice status: ${i.client.invoiceStatus}${i.client.invoiceAmount ? ` (${i.client.invoiceAmount})` : ""}${
    i.client.invoiceDueDate ? `, due ${i.client.invoiceDueDate}` : ""
  }
Account notes: ${i.client.notes || "(none)"}
Completed deliverables: ${doneTxt}
Active deliverables in progress:
${openTxt}
Internal team members available for tasks: ${teamTxt}

# Instructions
1. Respond to ${i.client.name} warmly, knowledgeably, and helpfully as ${i.s.assistantName} working right alongside ${owner}:
   If they ask for project status or progress, give an accurate, reassuring update grounded in their active/completed deliverables and next milestone.
   If they share a new feature request, bug report, revision, or feedback, thank them warmly, confirm you have logged it for the team right away, and populate "new_task" (picking the best matching team member name from the internal team list, or "" if unsure).
   If they ask about billing, invoices, or pricing changes, answer known invoice facts calmly and let them know ${owner} is looped in for any commercial adjustments (never invent new pricing or discounts).
   If they ask for a call or urgent help, reassure them and alert ${owner}.
2. Also provide "suggested_reply": a personal follow-up message ${owner} can send directly in one click if desired.
3. Set "notify_owner" = true whenever the client requests new scope/revisions, asks about billing/contracts, flags an urgent issue, or asks to speak with ${owner}.
4. Remember: ZERO emojis, ZERO hyphens (-), ZERO underscores (_), ZERO asterisks (*). Pure natural human sentences.

# Output ONLY valid JSON:
{
  "intent": "status_inquiry" | "change_request" | "billing" | "meeting_request" | "approval" | "urgent_issue" | "greeting" | "other",
  "urgency": "low" | "normal" | "high",
  "summary": string,
  "reply": string,
  "suggested_reply": string,
  "new_task": null | { "title": string, "description": string, "assignee": string, "priority": "low" | "medium" | "high" | "urgent", "due_date": string | null },
  "notify_owner": boolean,
  "owner_note": string
}`;
}

function offlineClientBrain(i: ClientBrainInput): ClientBrainDecision {
  const t = i.text.trim();
  const owner = i.s.ownerName.trim() || "our lead";
  const rawName = i.client.name.trim();
  const clientFirst =
    (i.client.company && rawName.toLowerCase() === i.client.company.toLowerCase()) ||
    /\b(brand|studio|agency|group|company|labs|beauty|practice|digital|media|store|shop|tech)\b/i.test(rawName)
      ? `${rawName} team`
      : first(rawName);
  const cleanMsg = polishGrammarOffline(t);
  const isUrgent = /\b(urgent|asap|down|broken|emergency|critical|not working|crash|immediately)\b/i.test(t);
  const isChange =
    /\b(please\s+(?:add|change|update|fix|remove|make|adjust)|can\s+(?:you|we)\s+(?:add|change|update|fix|revise|modify)|revision|feedback|bug|issue)\b/i.test(
      t,
    );
  const isStatus = !isChange && /\b(status|update|progress|how\s+is|how's|where\s+are\s+we|timeline|when\s+will|ready|milestone)\b/i.test(t);
  const isBilling = /\b(invoice|payment|paid|bill|billing|retainer|price|quote|cost|receipt)\b/i.test(t);
  const isMeeting = /\b(call|meet|meeting|zoom|google\s+meet|schedule|free|available|talk)\b/i.test(t);
  const isGreeting = /^(hi+|hello|hey+|salam|assalamu|good\s(morning|afternoon|evening))\b/i.test(t) && t.split(/\s+/).length <= 7;

  let intent: ClientBrainDecision["intent"] = "other";
  let reply = "";
  let newTask: ClientBrainDecision["newTask"] = null;
  let notifyOwner = true;

  if (isGreeting) {
    intent = "greeting";
    notifyOwner = false;
    reply = `Hello ${clientFirst}, great to hear from you. Everything on ${
      i.client.project || "your project"
    } is moving forward smoothly with ${owner} and the team. Let me know how I can help today.`;
  } else if (isStatus) {
    intent = "status_inquiry";
    notifyOwner = false;
    const activeBits = i.openTasks.length
      ? `Right now our team is actively working on ${i.openTasks.slice(0, 3).map((x) => x.title).join(", ")}.`
      : i.client.nextMilestone
        ? `We are currently focused on ${i.client.nextMilestone}.`
        : "Our team is actively progressing on the current deliverables.";
    const doneBits = i.completedTasks.length
      ? ` We have already wrapped up ${i.completedTasks.slice(0, 2).map((x) => x.title).join(", ")}.`
      : "";
    reply = `Hi ${clientFirst}, thanks for checking in${
      i.client.project ? ` on ${i.client.project}` : ""
    }.${doneBits} ${activeBits} I will keep you posted as we hit the next milestone.`;
  } else if (isChange || isUrgent) {
    intent = isUrgent ? "urgent_issue" : "change_request";
    notifyOwner = true;
    const defaultAssignee = i.teammates[0]?.name ?? "";
    newTask = {
      title: `${i.client.company || i.client.name}: ${cleanMsg.replace(/[.]+$/, "").slice(0, 140)}`,
      description: `Requested directly by client ${i.client.name}: ${cleanMsg}`,
      assignee: defaultAssignee,
      priority: isUrgent ? "urgent" : "high",
      dueDate: isUrgent ? i.today : null,
    };
    reply = `Thank you for flagging this, ${clientFirst}. I have logged this right away for ${owner} and our team${
      i.client.project ? ` on ${i.client.project}` : ""
    } and we will follow up with you as soon as it is updated.`;
  } else if (isBilling) {
    intent = "billing";
    notifyOwner = true;
    const invInfo =
      i.client.invoiceStatus !== "none" && i.client.invoiceAmount
        ? ` I see your ${i.client.invoiceStatus} invoice of ${i.client.invoiceAmount}${
            i.client.invoiceDueDate ? ` scheduled for ${i.client.invoiceDueDate}` : ""
          } on file.`
        : "";
    reply = `Thanks for your note, ${clientFirst}.${invInfo} I have looped in ${owner} right away so we can take care of this smoothly for you.`;
  } else if (isMeeting) {
    intent = "meeting_request";
    notifyOwner = true;
    reply = `Hi ${clientFirst}, we would be glad to connect. I have shared your request with ${owner} right away to confirm the best time for a quick call.`;
  } else {
    reply = `Hi ${clientFirst}, thank you for the message. I have shared this with ${owner} and our team${
      i.client.project ? ` working on ${i.client.project}` : ""
    }, and we will get right back to you.`;
  }

  return {
    intent,
    urgency: isUrgent ? "high" : isBilling || isMeeting || isChange ? "normal" : "low",
    summary: sanitizeHumanText(`${i.client.name}: ${cleanMsg.slice(0, 140)}`),
    reply: sanitizeHumanText(reply),
    suggestedReply: sanitizeHumanText(
      `Hi ${clientFirst}, following up personally on your note. Everything is in motion on our side and I am happy to jump on a quick call if helpful.`,
    ),
    newTask,
    notifyOwner,
    ownerNote: sanitizeHumanText(
      `Client ${i.client.name}${i.client.company ? ` (${i.client.company})` : ""} messaged: ${cleanMsg.slice(0, 260)}`,
    ),
    usedAI: false,
    model: "offline",
  };
}

export async function clientBrain(i: ClientBrainInput): Promise<ClientBrainDecision> {
  if (!getAIConfig().configured) return offlineClientBrain(i);
  try {
    const { json, model } = await askJSON(i.s, clientBrainPrompt(i), i.history, i.text, 1000);
    const nt = json.new_task ? rec(json.new_task) : null;
    const newTask =
      nt && str(nt.title).trim()
        ? {
            title: sanitizeHumanText(str(nt.title)).replace(/[.]+$/, "").slice(0, 200),
            description: polishGrammarOffline(str(nt.description)).slice(0, 1000),
            assignee: str(nt.assignee).trim(),
            priority: pickEnum(nt.priority, PRIORITIES, "medium"),
            dueDate: str(nt.due_date).trim() ? parseDue(str(nt.due_date).trim(), i.today) : null,
          }
        : null;
    return {
      intent: pickEnum(
        json.intent,
        ["status_inquiry", "change_request", "billing", "meeting_request", "approval", "urgent_issue", "greeting", "other"] as const,
        "other",
      ),
      urgency: pickEnum(json.urgency, ["low", "normal", "high"] as const, "normal"),
      summary: sanitizeHumanText(str(json.summary)).slice(0, 240) || sanitizeHumanText(i.text).slice(0, 140),
      reply: sanitizeHumanText(str(json.reply)).slice(0, 1500),
      suggestedReply: sanitizeHumanText(str(json.suggested_reply)).slice(0, 800),
      newTask,
      notifyOwner: json.notify_owner === true || json.notify_owner === "true",
      ownerNote: sanitizeHumanText(str(json.owner_note)).slice(0, 500),
      usedAI: true,
      model,
    };
  } catch (err) {
    console.error("[chitti] client brain failed, using offline fallback:", errMsg(err));
    return { ...offlineClientBrain(i), error: errMsg(err) };
  }
}

// ================= OUTSIDE CONTACT TRIAGE =================

export type ContactInput = {
  s: Settings;
  name: string;
  phone: string;
  text: string;
  history: ChatMessage[];
  autoRepliedRecently: boolean;
};

export type ContactDecision = {
  category: string;
  urgency: "low" | "normal" | "high";
  needsOwner: boolean;
  summary: string;
  suggestedReply: string;
  reply: string;
  usedAI: boolean;
  model: string;
  error?: string;
};

function contactPrompt(i: ContactInput) {
  const owner = i.s.ownerName.trim() || "your manager";
  const mode = i.s.inboxMode;
  const policy =
    mode === "log"
      ? 'NEVER reply automatically; set "reply" to "".'
      : mode === "acknowledge"
        ? `Send one short, warm human acknowledgement confirming the message was received and ${owner} will get back to them soon (skip if no reply is needed).`
        : 'Reply ONLY when a polite human response is genuinely helpful and safe (greetings, "are you available?", "please call me"). Otherwise set "reply" to "".';
  const where =
    i.s.whatsappMode === "personal"
      ? `sent a WhatsApp message to ${owner}'s number`
      : `sent a WhatsApp message to your assistant line for ${owner}`;
  return `You are ${i.s.assistantName}, working alongside ${owner}${i.s.companyName ? ` (${i.s.companyName})` : ""}. Someone outside the team ${where}. Triage it for ${owner}.${
    i.s.context.trim() ? `\nBackground about ${owner}'s work:\n${i.s.context.trim()}` : ""
  }
${HUMAN_VOICE_RULES}
Contact: ${i.name || "unknown"} (+${i.phone}).
Reply policy: ${policy}
${i.autoRepliedRecently ? 'You already replied to this contact recently, so set "reply" to "" unless they ask a new direct question.' : `If you reply, mention naturally that you assist ${owner}.`}
Also write "suggested_reply": a thoughtful, grammatically clean, natural human reply that ${owner} can send with one click from the dashboard (leave "" for spam).
Rules: never make commitments, prices, or promises on ${owner}'s behalf; never reply to spam, OTPs, or automated messages. Remember: NO emojis, NO hyphens (-), NO underscores (_).

Output ONLY valid JSON: { "category": "client" | "business" | "personal" | "spam" | "other", "urgency": "low" | "normal" | "high", "needs_owner": boolean, "summary": string, "suggested_reply": string, "reply": string }`;
}

function offlineContact(i: ContactInput): ContactDecision {
  const t = i.text.trim();
  const owner = i.s.ownerName.trim();
  const firstContact = i.name && !i.name.startsWith("+") ? first(i.name) : "";
  const spam = /\b(offer|discount|win|winner|prize|lottery|click here|subscribe|promo|otp|verification code|unsubscribe)\b/i.test(t);
  const urgent = /\b(urgent|asap|emergency|immediately|important|call me|right now)\b/i.test(t);
  const question = /\?|\b(can you|could you|are you|when|where|what|how|available)\b/i.test(t);
  const greet = /^(hi+|hello|hey+|salam|assalamu|good\s(morning|afternoon|evening))\b/i.test(t);
  const wantsReply =
    !spam &&
    !i.autoRepliedRecently &&
    (i.s.inboxMode === "acknowledge" || (i.s.inboxMode === "smart" && (question || greet || urgent)));
  const reply = wantsReply
    ? sanitizeHumanText(
        owner
          ? `Hello${firstContact ? ` ${firstContact}` : ""}, thanks for reaching out. This is ${i.s.assistantName}, assisting ${owner}. I have passed your message along and ${owner} will get back to you soon.`
          : `Hello${firstContact ? ` ${firstContact}` : ""}, thanks for reaching out. Your message has been noted and someone will get back to you shortly.`,
      )
    : "";
  const suggestedReply = spam
    ? ""
    : sanitizeHumanText(
        urgent
          ? `Hi${firstContact ? ` ${firstContact}` : ""}, thanks for flagging this. I just saw your note and am available to connect shortly.`
          : question
            ? `Hi${firstContact ? ` ${firstContact}` : ""}, thanks for reaching out. Let me check on that and follow up with you shortly.`
            : `Hi${firstContact ? ` ${firstContact}` : ""}, thanks for your message, good to hear from you.`,
      );
  return {
    category: spam ? "spam" : "other",
    urgency: urgent ? "high" : spam ? "low" : "normal",
    needsOwner: !spam,
    summary: sanitizeHumanText(`${i.name || `+${i.phone}`}: ${polishGrammarOffline(t).slice(0, 120)}`),
    suggestedReply,
    reply,
    usedAI: false,
    model: "offline",
  };
}

export async function contactBrain(i: ContactInput): Promise<ContactDecision> {
  if (!getAIConfig().configured) return offlineContact(i);
  try {
    const { json, model } = await askJSON(i.s, contactPrompt(i), i.history, i.text, 700);
    return {
      category: pickEnum(json.category, ["client", "business", "personal", "spam", "other"] as const, "other"),
      urgency: pickEnum(json.urgency, ["low", "normal", "high"] as const, "normal"),
      needsOwner: json.needs_owner !== false && json.needs_owner !== "false",
      summary: sanitizeHumanText(str(json.summary)).slice(0, 240) || sanitizeHumanText(i.text).slice(0, 140),
      suggestedReply: sanitizeHumanText(str(json.suggested_reply)).slice(0, 800),
      reply: i.s.inboxMode === "log" ? "" : sanitizeHumanText(str(json.reply)).slice(0, 800),
      usedAI: true,
      model,
    };
  } catch (err) {
    console.error("[chitti] contact triage failed, using offline fallback:", errMsg(err));
    return { ...offlineContact(i), error: errMsg(err) };
  }
}

// ================= DAILY SUMMARY INSIGHTS =================

export async function summaryInsights(s: Settings, reportText: string, privateNotes: string): Promise<string[]> {
  if (!getAIConfig().configured) return [];
  try {
    const owner = s.ownerName.trim() || "the manager";
    const { json } = await askJSON(
      s,
      `${persona(s)}

You are writing the "${s.assistantName}'s perspective" section of today's summary for ${owner}. Based on the report and your private notes, write 2 to 4 short, specific, plain human observations: key risks, who needs support and why, patterns, and one clear recommendation for ${owner}. Remember: NO emojis, NO hyphens (-), NO underscores (_), NO bullet characters. Output ONLY valid JSON: { "insights": [string] }`,
      [],
      `TODAY'S REPORT:\n${reportText}\n\nPRIVATE NOTES ON UPDATE QUALITY:\n${privateNotes || "(none)"}`,
      700,
    );
    return arr(json.insights)
      .map(str)
      .map((x) => sanitizeHumanText(x))
      .filter(Boolean)
      .slice(0, 5);
  } catch (err) {
    console.error("[chitti] summary insights failed:", errMsg(err));
    return [];
  }
}
