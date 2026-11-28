import { desc, gte, eq, asc } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { checkins, kudos, members, tasks, updates, type MeetingActionItem, type Member, type Priority, type Settings } from "@/db/schema";
import { chatCompletion, getAIConfig, resolveModel } from "./ai";
import { PRIORITIES } from "./constants";
import { firstName } from "./data";
import { polishGrammarOffline, sanitizeHumanText } from "./humanize";
import { addDays, formatDay, parseDue, zonedNow } from "./time";

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

function extractJson(text: string): Rec | null {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  const candidates = start >= 0 && end > start ? [cleaned, cleaned.slice(start, end + 1)] : [cleaned];
  for (const c of candidates) {
    try {
      const p = JSON.parse(c);
      if (p && typeof p === "object" && !Array.isArray(p)) return p as Rec;
    } catch {
      // continue
    }
  }
  return null;
}

// ---------- 1. Meeting Notes -> Decisions + Action Items ----------

export type ParsedMeeting = {
  title: string;
  summary: string;
  decisions: string[];
  actionItems: MeetingActionItem[];
  usedAI: boolean;
};

function parseMeetingOffline(rawNotes: string, team: Member[], today: string): ParsedMeeting {
  const cleaned = rawNotes.trim();
  const lines = cleaned
    .split(/\n+|(?<=[.!?])\s+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const decisions: string[] = [];
  const actionItems: MeetingActionItem[] = [];

  for (const line of lines) {
    // Check if any teammate is mentioned with an action verb or obligation
    const hit = team.find(
      (m) =>
        new RegExp(`\\b${firstName(m.name)}\\b`, "i").test(line) ||
        new RegExp(`\\b${m.name}\\b`, "i").test(line),
    );
    const hasActionVerb =
      /\b(will|needs?\s+to|should|going\s+to|assigned|handle|fix|build|prepare|finish|send|deploy|review|design|update|complete|check|own|take)\b/i.test(
        line,
      );

    if (hit && hasActionVerb) {
      const byMatch = /\b(?:by|before|due|on|until)\s+(today|tomorrow|tmrw|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next\s+\w+|in\s+\d+\s+days?|\d{4}-\d{2}-\d{2})\b/i.exec(
        line,
      );
      const dueDate = byMatch ? parseDue(byMatch[1], today) : null;
      const priority: Priority = /\b(urgent|critical|asap|blocker)\b/i.test(line)
        ? "urgent"
        : /\b(important|high|priority)\b/i.test(line)
          ? "high"
          : "medium";
      let taskTitle = line
        .replace(new RegExp(`^${hit.name}\\s*(?:pls|please|plz|will|needs?\\s+to|should|to|:|,)+\\s*`, "i"), "")
        .replace(new RegExp(`^${firstName(hit.name)}\\s*(?:pls|please|plz|will|needs?\\s+to|should|to|:|,)+\\s*`, "i"), "")
        .replace(/\b(?:by|before|due|until)\s+(?:today|tomorrow|tmrw|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next\s+\w+|in\s+\d+\s+days?|\d{4}-\d{2}-\d{2})\b/gi, "")
        .replace(/\b(?:urgent|high\s+priority|low\s+priority|asap)\b/gi, "")
        .trim();
      taskTitle = sanitizeHumanText(polishGrammarOffline(taskTitle)).replace(/[.]+$/, "");
      if (taskTitle.length >= 4) {
        actionItems.push({
          member: hit.name,
          title: taskTitle.slice(0, 180),
          dueDate,
          priority,
        });
      }
    } else if (/\b(decided|agreed|decision|moving|launch|postponed|approved|confirmed|schedule|standup|target|deadline)\b/i.test(line)) {
      decisions.push(polishGrammarOffline(line));
    }
  }

  if (!decisions.length && lines.length) {
    decisions.push(polishGrammarOffline(lines[0]));
  }

  const summaryParts: string[] = [];
  if (decisions.length) {
    summaryParts.push(`We reviewed the team's priorities and noted: ${decisions[0]}`);
  } else {
    summaryParts.push(`We reviewed ${lines.length > 1 ? "the team's current priorities." : "today's sync notes."}`);
  }
  if (actionItems.length) {
    summaryParts.push(
      `Next steps were assigned to ${Array.from(new Set(actionItems.map((a) => firstName(a.member)))).join(", ")}.`,
    );
  }

  return {
    title: sanitizeHumanText(`Team Sync on ${formatDay(today)}`),
    summary: sanitizeHumanText(summaryParts.join(" ")),
    decisions: decisions.slice(0, 6).map(sanitizeHumanText),
    actionItems: actionItems.slice(0, 10),
    usedAI: false,
  };
}

export async function parseMeetingNotes(
  s: Settings,
  rawNotes: string,
  team: Member[],
  today: string,
  customTitle?: string,
): Promise<ParsedMeeting> {
  if (!getAIConfig().configured) {
    const res = parseMeetingOffline(rawNotes, team, today);
    if (customTitle?.trim()) res.title = sanitizeHumanText(customTitle.trim());
    return res;
  }

  try {
    const teamList = team.length ? team.map((m) => `${m.name}${m.role ? ` (${m.role})` : ""}`).join(", ") : "none";
    const completion = await chatCompletion({
      model: resolveModel(s.model),
      json: true,
      temperature: 0.25,
      maxTokens: 1200,
      messages: [
        {
          role: "system",
          content: `You are ${s.assistantName}, a thoughtful human chief of staff turning rough meeting notes into a clean recap and concrete action items.
Today's date: ${today}.
Active team members: ${teamList}.

STRICT RULES:
1. Fix all grammar, typos, and shorthand into warm, clear, natural human sentences.
2. NEVER use emojis, hyphens (-), underscores (_), asterisks (*), or bullet characters anywhere.
3. Match action item "member" names to the active team members list when possible. Resolve relative deadlines like "Friday" or "tomorrow" to YYYY-MM-DD relative to ${today} in raw JSON only; prose fields must use plain words like "29 Nov" instead of hyphens.

Return ONLY valid JSON:
{
  "title": string,
  "summary": string,
  "decisions": [string],
  "action_items": [{ "member": string, "title": string, "due_date": string | null, "priority": "low" | "medium" | "high" | "urgent" }]
}`,
        },
        { role: "user", content: rawNotes },
      ],
    });

    const json = extractJson(completion.content);
    if (!json) throw new Error("Invalid meeting JSON");

    const actionItems: MeetingActionItem[] = arr(json.action_items)
      .map(rec)
      .map((a) => {
        const rawMember = str(a.member).trim();
        const matched =
          team.find((m) => m.name.toLowerCase() === rawMember.toLowerCase()) ??
          team.find((m) => firstName(m.name).toLowerCase() === firstName(rawMember).toLowerCase());
        const due = str(a.due_date).trim();
        const prio = (PRIORITIES as readonly string[]).includes(str(a.priority).toLowerCase())
          ? (str(a.priority).toLowerCase() as Priority)
          : "medium";
        return {
          member: matched?.name ?? sanitizeHumanText(rawMember),
          title: sanitizeHumanText(str(a.title)).replace(/[.]+$/, "").slice(0, 180),
          dueDate: due ? parseDue(due, today) : null,
          priority: prio,
        };
      })
      .filter((a) => a.title.length >= 3);

    return {
      title: sanitizeHumanText(customTitle?.trim() || str(json.title) || `Team Sync on ${formatDay(today)}`),
      summary: sanitizeHumanText(str(json.summary) || polishGrammarOffline(rawNotes.slice(0, 300))),
      decisions: arr(json.decisions).map(str).map(sanitizeHumanText).filter(Boolean).slice(0, 8),
      actionItems: actionItems.slice(0, 12),
      usedAI: true,
    };
  } catch {
    const res = parseMeetingOffline(rawNotes, team, today);
    if (customTitle?.trim()) res.title = sanitizeHumanText(customTitle.trim());
    return res;
  }
}

export function formatMeetingRecapForTeam(
  s: Settings,
  meeting: { title: string; summary: string; decisions: string[]; actionItems: MeetingActionItem[] },
): string {
  const parts: string[] = [
    `Hi everyone, here is a quick recap from ${meeting.title}.`,
    "",
    meeting.summary,
  ];
  if (meeting.decisions.length) {
    parts.push("", `Key takeaways: ${meeting.decisions.join(" ")}`);
  }
  if (meeting.actionItems.length) {
    const items = meeting.actionItems.map(
      (a) =>
        `${firstName(a.member)} will take care of ${a.title}${a.dueDate ? ` by ${formatDay(a.dueDate)}` : ""}.`,
    );
    parts.push("", `Next steps: ${items.join(" ")}`);
  }
  return sanitizeHumanText(parts.join("\n"));
}

// ---------- 2. Team Pulse, Analytics & 1-on-1 Prep ----------

export type MemberPulse = {
  id: number;
  name: string;
  role: string;
  active: boolean;
  onLeave: boolean;
  leaveUntil: string | null;
  updates7d: number;
  responseRate14d: number | null;
  avgQuality: number | null;
  blockedDays14d: number;
  openTasks: number;
  overdueTasks: number;
  doneTasks14d: number;
  kudosCount: number;
  health: "thriving" | "steady" | "stretched" | "at_risk";
  coachingNote: string;
  oneOnOneAgenda: string[];
};

export type TeamPulseReport = {
  today: string;
  overallScore: number;
  overallSummary: string;
  members: MemberPulse[];
  recentKudos: { id: number; memberName: string; fromName: string; reason: string; createdAt: Date }[];
};

export async function buildTeamPulse(s: Settings): Promise<TeamPulseReport> {
  await ensureDb();
  const today = zonedNow(s.timezone).date;
  const since14 = addDays(today, -13);
  const since7 = addDays(today, -6);

  const [allMembers, ups14, cks14, allTasks, recentKudosRows] = await Promise.all([
    db.select().from(members).orderBy(asc(members.name)),
    db.select().from(updates).where(gte(updates.date, since14)).orderBy(desc(updates.date)),
    db.select().from(checkins).where(gte(checkins.date, since14)),
    db.select().from(tasks),
    db
      .select({ k: kudos, memberName: members.name })
      .from(kudos)
      .innerJoin(members, eq(members.id, kudos.memberId))
      .orderBy(desc(kudos.id))
      .limit(15),
  ]);

  const allKudos = await db.select().from(kudos);

  const memberPulses: MemberPulse[] = allMembers.map((m) => {
    const mUps = ups14.filter((u) => u.memberId === m.id);
    const dates7 = new Set(mUps.filter((u) => u.date >= since7).map((u) => u.date));
    const uniqueDayUps = new Map<string, (typeof mUps)[number]>();
    for (const u of mUps) if (!uniqueDayUps.has(u.date)) uniqueDayUps.set(u.date, u);
    const dayList = Array.from(uniqueDayUps.values());

    const qualities = dayList.map((u) => u.quality).filter((q): q is number => typeof q === "number");
    const avgQuality = qualities.length ? qualities.reduce((a, b) => a + b, 0) / qualities.length : null;
    const blockedDays14d = dayList.filter((u) => u.status === "Blocked").length;

    const mCks = cks14.filter((c) => c.memberId === m.id && c.sentAt);
    const respondedCks = mCks.filter((c) => c.status === "responded").length;
    const responseRate14d = mCks.length ? Math.round((respondedCks / mCks.length) * 100) : null;

    const mTasks = allTasks.filter((t) => t.assigneeId === m.id);
    const open = mTasks.filter((t) => t.status !== "done");
    const overdue = open.filter((t) => t.dueDate && t.dueDate < today);
    const done14 = mTasks.filter((t) => t.status === "done" && t.completedDate && t.completedDate >= since14);
    const mKudos = allKudos.filter((k) => k.memberId === m.id).length;
    const onLeave = Boolean(m.leaveUntil && m.leaveUntil >= today);

    let health: MemberPulse["health"] = "steady";
    if (overdue.length >= 2 || blockedDays14d >= 3 || (responseRate14d !== null && responseRate14d < 50)) {
      health = "at_risk";
    } else if (open.length >= 4 || overdue.length === 1 || blockedDays14d >= 1) {
      health = "stretched";
    } else if ((avgQuality ?? 3.5) >= 3.8 && (done14.length >= 1 || dates7.size >= 3 || mKudos >= 1)) {
      health = "thriving";
    }

    const agenda: string[] = [];
    if (done14.length) {
      agenda.push(
        sanitizeHumanText(
          `Acknowledge recent wins on ${done14
            .slice(0, 2)
            .map((t) => t.title)
            .join(" and ")}.`,
        ),
      );
    } else if (dayList[0]?.completed && dayList[0].completed !== "None") {
      agenda.push(sanitizeHumanText(`Recognize progress on ${dayList[0].completed.slice(0, 100)}.`));
    }
    if (blockedDays14d > 0) {
      const latestBlocker = dayList.find((u) => u.blockers !== "None")?.blockers;
      agenda.push(
        sanitizeHumanText(
          `Discuss recurring roadblocks${latestBlocker ? ` around ${latestBlocker.slice(0, 90)}` : ""} and how to clear them permanently.`,
        ),
      );
    }
    if (overdue.length > 0) {
      agenda.push(
        sanitizeHumanText(
          `Reset realistic target dates or scope for ${overdue
            .slice(0, 2)
            .map((t) => t.title)
            .join(" and ")}.`,
        ),
      );
    } else if (open.length >= 3) {
      agenda.push(sanitizeHumanText(`Prioritize the top focus out of ${open.length} open tasks so workload stays sustainable.`));
    }
    if ((avgQuality ?? 4) <= 2.5) {
      agenda.push("Encourage slightly more concrete daily notes so progress and risks are easier to support.");
    }
    if (!agenda.length) {
      agenda.push(
        sanitizeHumanText(
          `Check in on how ${firstName(m.name)} is feeling about upcoming priorities and career growth goals.`,
        ),
      );
    }

    const coachingNote = sanitizeHumanText(
      health === "at_risk"
        ? `${firstName(m.name)} has ${overdue.length ? `${overdue.length} overdue item(s)` : "repeated blockers"}, so a quick supportive check in today will go a long way.`
        : health === "stretched"
          ? `${firstName(m.name)} is juggling ${open.length} open task(s)${blockedDays14d ? " and hit a blocker recently" : ""}. Help clear dependencies early.`
          : health === "thriving"
            ? `${firstName(m.name)} is delivering consistently strong updates. Great moment to send a quick appreciation note.`
            : `${firstName(m.name)} is moving steadily with ${open.length} active task(s).`,
    );

    return {
      id: m.id,
      name: m.name,
      role: m.role,
      active: m.active,
      onLeave,
      leaveUntil: m.leaveUntil,
      updates7d: dates7.size,
      responseRate14d,
      avgQuality,
      blockedDays14d,
      openTasks: open.length,
      overdueTasks: overdue.length,
      doneTasks14d: done14.length,
      kudosCount: mKudos,
      health,
      coachingNote,
      oneOnOneAgenda: agenda.slice(0, 4),
    };
  });

  const activePulses = memberPulses.filter((p) => p.active);
  const scoreMap: Record<MemberPulse["health"], number> = { thriving: 95, steady: 82, stretched: 64, at_risk: 42 };
  const overallScore = activePulses.length
    ? Math.round(activePulses.reduce((acc, p) => acc + scoreMap[p.health], 0) / activePulses.length)
    : 100;

  const atRisk = activePulses.filter((p) => p.health === "at_risk").map((p) => firstName(p.name));
  const stretched = activePulses.filter((p) => p.health === "stretched").map((p) => firstName(p.name));
  const thriving = activePulses.filter((p) => p.health === "thriving").map((p) => firstName(p.name));

  const summaryBits: string[] = [];
  if (!activePulses.length) {
    summaryBits.push("Add your team members to see live workload balance, momentum, and one on one coaching notes.");
  } else {
    if (thriving.length) summaryBits.push(`${thriving.join(", ")} ${thriving.length === 1 ? "is" : "are"} in a strong rhythm.`);
    if (stretched.length) summaryBits.push(`${stretched.join(", ")} ${stretched.length === 1 ? "has" : "have"} a full plate right now.`);
    if (atRisk.length) summaryBits.push(`${atRisk.join(", ")} could use a quick check in from you to clear overdue work or blockers.`);
    if (!summaryBits.length) summaryBits.push("The team is operating at a steady, balanced pace this week.");
  }

  return {
    today,
    overallScore,
    overallSummary: sanitizeHumanText(summaryBits.join(" ")),
    members: memberPulses,
    recentKudos: recentKudosRows.map((r) => ({
      id: r.k.id,
      memberName: r.memberName,
      fromName: r.k.fromName,
      reason: r.k.reason,
      createdAt: r.k.createdAt,
    })),
  };
}
