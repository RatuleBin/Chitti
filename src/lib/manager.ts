import { and, asc, desc, eq, gte, isNull, lte, lt, ne, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import {
  settings,
  checkins,
  clients,
  followups,
  kudos,
  meetings,
  members,
  memories,
  messages,
  summaries,
  tasks,
  threads,
  updates,
  type Client,
  type Followup,
  type Meeting,
  type Member,
  type Priority,
  type Settings,
  type SummaryStats,
  type TaskStatus,
  type Thread,
} from "@/db/schema";
import type { ChatMessage } from "./ai";
import { runAiMemberBrain } from "./ai-team";
import { clientBrain, contactBrain, memberBrain, ownerBrain, summaryInsights, type OwnerAction } from "./brain";
import {
  composeAndSendClientUpdate,
  getClientsBrainContext,
  resolveClientByName,
  sendClientPaymentNudge,
  validateClientInput,
} from "./clients";
import { listDeployments, listDeployTargets, rollbackDeployTarget, triggerDeployment } from "./deployer";
import { getGmailProductsContext, ingestPastedEmailText, syncGmailInboxNow } from "./gmail";
import { formatMeetingRecapForTeam, parseMeetingNotes } from "./intelligence";
import { DEFAULT_CHECKIN, fillTemplate } from "./constants";
import {
  activeClients,
  activeMembers,
  clientThread,
  digits,
  validateMember,
  firstName,
  getDayReport,
  isMemberOnLeave,
  isUniqueViolation,
  logActivity,
  ownerThread,
  preview,
  recentHistory,
  samePhone,
  sendTo,
  sendToClient,
  sendToMember,
  sendToOwner,
  upsertThread,
  jidFor,
  memberThread,
  type DayReport,
} from "./data";
import { jidNumber, markRead, sendTyping, type ParsedWhatsAppMessage } from "./evolution";
import { polishGrammarOffline, polishHumanMessage, sanitizeHumanText } from "./humanize";
import { getSettings, ownerLabel } from "./settings";
import { introduceMembers } from "./whatsapp";
import { addDays, formatDay, parseHHMM, zonedNow, type ZonedNow } from "./time";

const trunc = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}...` : t);

// ---------- Team status (for the boss) ----------

export function teamStatusText(s: Settings, r: DayReport): string {
  if (!r.members.length) {
    return "You have not added any team members yet. Once you add them in the dashboard, I will start checking in with them daily.";
  }
  const now = zonedNow(s.timezone);
  const parts: string[] = [
    `Team status for ${formatDay(r.date)} at ${now.time}:`,
    `${r.submitted.length} of ${r.members.length} team members have shared their update${
      r.blocked.length ? `, ${r.blocked.length} blocked` : ""
    }${r.missing.length ? `, ${r.missing.length} still pending` : ""}${
      r.onLeave.length ? `, ${r.onLeave.length} on time off` : ""
    }.`,
    "",
  ];
  for (const md of r.members) {
    const u = md.merged;
    if (md.onLeave) {
      parts.push(
        `${md.member.name} is away until ${md.member.leaveUntil ? formatDay(md.member.leaveUntil) : "today"}${
          md.member.leaveReason ? ` (${trunc(md.member.leaveReason, 80)})` : ""
        }.`,
      );
    } else if (u) {
      const detail =
        u.status === "Blocked"
          ? `currently blocked (${trunc(u.blockers, 120)})`
          : `working on ${trunc(u.inProgress !== "None" ? u.inProgress : u.completed, 120)}`;
      parts.push(`${md.member.name} (${u.status}): ${detail}`);
    } else {
      parts.push(
        `${md.member.name}: no update yet${md.checkin?.remindedAt ? " (reminded)" : md.checkin?.sentAt ? " (checked in)" : ""}.`,
      );
    }
  }
  if (r.overdue.length) {
    parts.push(
      "",
      `Overdue tasks: ${r.overdue
        .slice(0, 3)
        .map((t) => `${t.title} (${t.assigneeName ?? "unassigned"})`)
        .join(", ")}.`,
    );
  }
  if (r.inbox.attention.length) {
    parts.push(`${r.inbox.attention.length} outside message(s) waiting for your review.`);
  }
  return sanitizeHumanText(parts.join("\n"));
}

// ---------- Check-ins & reminders ----------

async function checkinText(s: Settings, m: Member, date: string) {
  const text = fillTemplate(s.checkinMessage || DEFAULT_CHECKIN, {
    name: firstName(m.name),
    owner: ownerLabel(s),
    company: s.companyName,
    assistant: s.assistantName,
  });
  const [open, prev] = await Promise.all([
    db
      .select()
      .from(tasks)
      .where(and(eq(tasks.assigneeId, m.id), ne(tasks.status, "done")))
      .orderBy(asc(tasks.dueDate))
      .limit(5),
    db
      .select()
      .from(updates)
      .where(and(eq(updates.memberId, m.id), lt(updates.date, date)))
      .orderBy(desc(updates.date), desc(updates.id))
      .limit(1),
  ]);
  const extras: string[] = [];
  if (prev[0] && prev[0].inProgress !== "None") {
    extras.push(`Last time you mentioned working on: ${trunc(prev[0].inProgress, 140)}`);
  }
  const soon = addDays(date, 1);
  for (const t of open.filter((x) => x.dueDate && x.dueDate <= soon)) {
    const due = t.dueDate as string;
    const label = due < date ? "Overdue task" : due === date ? "Due today" : "Due tomorrow";
    extras.push(`${label}: ${t.title}.`);
  }
  return sanitizeHumanText(extras.length ? `${text}\n\n${extras.join("\n")}` : text);
}

export async function sendCheckins(
  s: Settings,
  opts: { date: string; memberIds?: number[]; force?: boolean; aiOnly?: boolean },
) {
  const team = (await activeMembers()).filter((m) => {
    if (opts.aiOnly && !m.isAi) return false;
    if (opts.memberIds && !opts.memberIds.includes(m.id)) return false;
    if (!opts.force && isMemberOnLeave(m, opts.date)) return false;
    return true;
  });
  let sent = 0;
  for (const m of team) {
    const [c] = await db
      .select()
      .from(checkins)
      .where(and(eq(checkins.memberId, m.id), eq(checkins.date, opts.date)))
      .limit(1);
    if (!opts.force && (c?.sentAt || c?.status === "responded")) continue;
    const prompt = await checkinText(s, m, opts.date);
    await sendToMember(m, prompt, "checkin");
    await db
      .insert(checkins)
      .values({ memberId: m.id, date: opts.date, sentAt: new Date(), status: c?.status ?? "pending" })
      .onConflictDoUpdate({ target: [checkins.memberId, checkins.date], set: { sentAt: new Date() } });
    if (m.isAi) {
      await runAiMemberBrain({ s, member: m, trigger: "checkin", promptText: prompt });
    }
    sent++;
  }
  if (sent) await logActivity("checkin", `Checked in with ${sent} team member${sent > 1 ? "s" : ""} for today's update`);
  return sent;
}

const REMINDERS: Record<string, (n: string) => string> = {
  supportive: (n) =>
    `Hi ${n}, just checking in gently since I have not seen your update yet today. Whenever you have a free moment, could you share what you finished, what you are working on, and if anything is in your way?`,
  balanced: (n) =>
    `Hi ${n}, quick friendly reminder about today's update. Let me know what you completed, what you are focusing on today, and whether anything is blocking you.`,
  strict: (n) =>
    `Hi ${n}, I still need your update for today. Please send over what you completed, today's plan, and any blockers as soon as you can.`,
};

export async function sendReminders(s: Settings, date: string, opts: { aiOnly?: boolean } = {}) {
  const rows = await db
    .select({ c: checkins, m: members })
    .from(checkins)
    .innerJoin(members, eq(members.id, checkins.memberId))
    .where(and(eq(checkins.date, date), eq(checkins.status, "pending"), isNull(checkins.remindedAt), eq(members.active, true)));
  const make = REMINDERS[s.managerStyle] ?? REMINDERS.balanced;
  let count = 0;
  const remindedNames: string[] = [];
  for (const { c, m } of rows) {
    if (opts.aiOnly && !m.isAi) continue;
    if (isMemberOnLeave(m, date)) continue;
    const reminderPrompt = make(firstName(m.name));
    await sendToMember(m, reminderPrompt, "reminder");
    await db.update(checkins).set({ remindedAt: new Date() }).where(eq(checkins.id, c.id));
    if (m.isAi) {
      await runAiMemberBrain({ s, member: m, trigger: "checkin", promptText: reminderPrompt });
    }
    count++;
    remindedNames.push(m.name);
  }
  if (count) await logActivity("reminder", `Followed up with ${remindedNames.join(", ")} for today's update`);
  return count;
}

// ---------- Scheduled Followups & Reminders ----------

export async function createFollowup(input: {
  targetType: "owner" | "member" | "client" | "contact";
  memberId?: number | null;
  clientId?: number | null;
  phone?: string;
  name?: string;
  note: string;
  dueDate: string;
  dueTime: string;
}): Promise<Followup> {
  await ensureDb();
  const [row] = await db
    .insert(followups)
    .values({
      targetType: input.targetType,
      memberId: input.memberId ?? null,
      clientId: input.clientId ?? null,
      phone: input.phone ?? "",
      name: input.name ?? "",
      note: polishGrammarOffline(input.note).slice(0, 500),
      dueDate: input.dueDate,
      dueTime: input.dueTime,
      status: "pending",
    })
    .returning();
  await logActivity(
    "followup",
    `Scheduled followup for ${input.name || input.targetType} on ${formatDay(input.dueDate)} at ${input.dueTime}`,
  );
  return row;
}

export async function runDueFollowups(s: Settings, now: ZonedNow): Promise<number> {
  await ensureDb();
  const pending = await db
    .select()
    .from(followups)
    .where(and(eq(followups.status, "pending"), lte(followups.dueDate, now.date)))
    .orderBy(asc(followups.id))
    .limit(25);

  let sent = 0;
  for (const f of pending) {
    const dueMins = parseHHMM(f.dueTime) ?? 600;
    if (f.dueDate === now.date && now.minutes < dueMins) continue;

    if (f.targetType === "owner") {
      await sendToOwner(
        s,
        sanitizeHumanText(`Hi${s.ownerName ? ` ${firstName(s.ownerName)}` : ""}, quick reminder you asked me to keep track of: ${f.note}`),
        "followup",
      );
    } else if (f.targetType === "member" && f.memberId) {
      const [m] = await db.select().from(members).where(eq(members.id, f.memberId)).limit(1);
      if (m && m.active) {
        const polished = await polishHumanMessage(
          s,
          `Just following up on this: ${f.note}`,
          { recipientName: m.name, recipientRole: "member" },
        );
        await sendToMember(m, polished.text, "followup", { polished: polished.changed });
      }
    } else if (f.targetType === "client" && f.clientId) {
      const [c] = await db.select().from(clients).where(eq(clients.id, f.clientId)).limit(1);
      if (c && c.active) {
        const polished = await polishHumanMessage(
          s,
          f.note,
          { recipientName: c.name, recipientRole: "client", addSenderContext: true },
        );
        await sendToClient(c, polished.text, "followup", { polished: polished.changed });
      }
    } else if (f.phone) {
      const [existing] = await db.select().from(threads).where(eq(threads.jid, jidFor(f.phone))).limit(1);
      const thread = existing ?? (await upsertThread({ jid: jidFor(f.phone), phone: f.phone, name: f.name, kind: "contact" }));
      const polished = await polishHumanMessage(s, f.note, {
        recipientName: f.name || undefined,
        recipientRole: "contact",
        addSenderContext: true,
      });
      await sendTo(thread, polished.text, "followup", { polished: polished.changed });
    }

    await db.update(followups).set({ status: "sent", sentAt: new Date() }).where(eq(followups.id, f.id));
    sent++;
  }
  if (sent) await logActivity("followup", `Delivered ${sent} scheduled followup${sent > 1 ? "s" : ""}`);
  return sent;
}

// ---------- Tasks & messages ----------

export async function createTask(
  s: Settings,
  input: {
    title: string;
    description?: string;
    assigneeId: number | null;
    clientId?: number | null;
    dueDate: string | null;
    priority: Priority;
    createdBy?: string;
  },
  notify = true,
) {
  await ensureDb();
  const cleanTitle = sanitizeHumanText(polishGrammarOffline(input.title)).replace(/[.]+$/, "").slice(0, 200) || input.title.trim().slice(0, 200);
  const cleanDesc = input.description?.trim() ? polishGrammarOffline(input.description).slice(0, 2000) : "";
  const [task] = await db
    .insert(tasks)
    .values({
      title: cleanTitle,
      description: cleanDesc,
      assigneeId: input.assigneeId,
      clientId: input.clientId ?? null,
      dueDate: input.dueDate,
      priority: input.priority,
      createdBy: input.createdBy ?? "owner",
    })
    .returning();
  const [assignee] = input.assigneeId
    ? await db.select().from(members).where(eq(members.id, input.assigneeId)).limit(1)
    : [];
  if (assignee && notify) {
    const parts = [
      `Hi ${firstName(assignee.name)}, ${ownerLabel(s)} assigned a new task to you: ${task.title}.`,
    ];
    if (task.description) parts.push(task.description);
    if (task.dueDate) parts.push(`Target date is ${formatDay(task.dueDate)}.`);
    if (task.priority === "high" || task.priority === "urgent") parts.push(`This one is ${task.priority} priority.`);
    parts.push("Let me know as you make progress or if anything gets in your way.");
    const prompt = sanitizeHumanText(parts.join(" "));
    await sendToMember(assignee, prompt, "task");
    if (assignee.isAi) {
      await runAiMemberBrain({ s, member: assignee, trigger: "task", promptText: prompt, task });
    }
  }
  await logActivity("task", `New task "${task.title}"${assignee ? ` assigned to ${assignee.name}` : ""}`);
  return task;
}

export async function setTaskStatus(s: Settings, taskId: number, status: TaskStatus, note?: string, by?: string) {
  await ensureDb();
  const [t] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!t) return null;
  if (t.status === status) return t;
  const today = zonedNow(s.timezone).date;
  const [u] = await db
    .update(tasks)
    .set({
      status,
      lastNote: note ? sanitizeHumanText(note) : t.lastNote,
      updatedAt: new Date(),
      completedAt: status === "done" ? new Date() : null,
      completedDate: status === "done" ? today : null,
    })
    .where(eq(tasks.id, taskId))
    .returning();
  await logActivity("task", `"${t.title}" moved to ${status.replace("_", " ")}${by ? ` (${by})` : ""}`);
  return u;
}

export async function messageMembers(s: Settings, targets: Member[], text: string, kind: "broadcast" | "manual") {
  for (const t of targets) {
    const filled = fillTemplate(text, { name: firstName(t.name), owner: ownerLabel(s), company: s.companyName });
    const polished = await polishHumanMessage(s, filled, {
      recipientName: kind === "manual" ? t.name : undefined,
      recipientRole: kind === "broadcast" ? "team" : "member",
    });
    await sendToMember(t, polished.text, kind, {
      originalDraft: text !== polished.text ? text : undefined,
      polished: polished.changed,
      usedAI: polished.usedAI,
    });
    if (t.isAi && kind === "manual") {
      await runAiMemberBrain({ s, member: t, trigger: "message", promptText: polished.text });
    }
  }
  await logActivity("message", `${kind === "broadcast" ? "Broadcast" : "Message"} sent to ${targets.map((t) => t.name).join(", ")}`);
}

function resolveMembers(names: string[], list: Member[]): Member[] {
  if (names.some((n) => /^(all|everyone|everybody|team|the team|whole team)$/i.test(n.trim()))) return list;
  const out: Member[] = [];
  for (const raw of names) {
    const n = raw.trim().toLowerCase();
    if (!n) continue;
    const hit =
      list.find((m) => m.name.toLowerCase() === n) ??
      list.find((m) => firstName(m.name).toLowerCase() === n) ??
      list.find((m) => m.name.toLowerCase().startsWith(n) || n.startsWith(firstName(m.name).toLowerCase()));
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

// ---------- Daily summary ----------

function heuristicInsights(r: DayReport): string[] {
  const out: string[] = [];
  for (const md of r.blocked) {
    out.push(`${md.member.name} is currently blocked (${trunc(md.merged?.blockers ?? "", 90)}), so a quick check from you may help unblock them.`);
  }
  if (r.workday && r.missing.length) {
    out.push(`${r.missing.map((x) => x.member.name).join(", ")} did not share an update today, so I will follow up at the next checkin.`);
  }
  if (r.overdue.length) {
    out.push(`There ${r.overdue.length === 1 ? "is 1 overdue task" : `are ${r.overdue.length} overdue tasks`}, starting with "${r.overdue[0].title}".`);
  }
  const vague = r.submitted.filter((md) => (md.quality ?? 5) <= 2).map((md) => md.member.name);
  if (vague.length) out.push(`Updates from ${vague.join(", ")} were quite brief today, so asking for concrete next steps would help.`);
  if (!out.length && r.submitted.length) out.push("Smooth day across the team, everyone reported clearly and nothing is blocked.");
  return out.slice(0, 4).map(sanitizeHumanText);
}

export async function composeSummary(s: Settings, date: string): Promise<{ text: string; stats: SummaryStats }> {
  const r = await getDayReport(s, date);
  const L: string[] = [
    `Daily Work Summary for ${formatDay(date)}`,
    `Prepared for ${s.ownerName.trim() || "you"} at ${s.companyName} by ${s.assistantName}.`,
    "",
  ];
  if (!r.members.length) {
    L.push("No team members have been added yet. Add your team in the dashboard and I will begin collecting daily updates.");
  } else {
    if (!r.workday && !r.submitted.length) {
      L.push("Today is a scheduled day off, so no checkins were sent.");
    } else {
      L.push(
        `Updates received: ${r.submitted.length} of ${r.members.length}${
          r.blocked.length ? `, with ${r.blocked.length} blocked` : ""
        }${r.onLeave.length ? `, and ${r.onLeave.length} away on leave` : ""}.`,
      );
    }
    for (const md of r.submitted) {
      const u = md.merged;
      if (!u) continue;
      L.push("", `${md.member.name}${md.member.role ? ` (${md.member.role})` : ""}, ${u.status}:`);
      if (u.completed !== "None") L.push(`Completed: ${trunc(u.completed, 300)}`);
      if (u.inProgress !== "None") L.push(`Working on: ${trunc(u.inProgress, 300)}`);
      if (u.blockers !== "None") L.push(`Blocker: ${trunc(u.blockers, 300)}`);
    }
    if (r.onLeave.length) {
      L.push("", `Away on leave today: ${r.onLeave.map((x) => x.member.name).join(", ")}.`);
    }
    if (r.workday && r.missing.length) {
      L.push("", `Still waiting on updates from: ${r.missing.map((x) => x.member.name).join(", ")}.`);
    }
  }
  if (r.doneToday.length || r.overdue.length || r.dueSoon.length) {
    L.push("", "Tasks overview:");
    if (r.doneToday.length) L.push(`Completed today: ${r.doneToday.map((t) => t.title).join(", ")}.`);
    for (const t of r.overdue.slice(0, 5)) {
      L.push(`Overdue: ${t.title} for ${t.assigneeName ?? "unassigned"} (was due ${formatDay(t.dueDate ?? date)}).`);
    }
    for (const t of r.dueSoon.slice(0, 5)) {
      L.push(`Due ${t.dueDate === date ? "today" : "tomorrow"}: ${t.title} for ${t.assigneeName ?? "unassigned"}.`);
    }
  }
  const notes = r.submitted
    .flatMap((md) => md.updates.filter((u) => u.assessment).map((u) => `${md.member.name}: ${u.assessment} (quality ${u.quality ?? "?"}/5)`))
    .join("\n");
  let insights = r.members.length ? await summaryInsights(s, L.join("\n"), notes) : [];
  if (!insights.length) insights = heuristicInsights(r);
  if (insights.length) {
    L.push("", `${s.assistantName}'s perspective:`, ...insights);
  }
  if (r.inbox.messages) {
    L.push(
      "",
      `Outside messages: ${r.inbox.messages} message${r.inbox.messages > 1 ? "s" : ""} from ${r.inbox.contacts} contact${
        r.inbox.contacts > 1 ? "s" : ""
      }.`,
    );
    for (const t of r.inbox.attention.slice(0, 6)) {
      L.push(`${t.name || `+${t.phone}`}${t.urgency === "high" ? " (urgent)" : ""}: ${trunc(t.summary ?? t.lastPreview ?? "", 140)}`);
    }
  }
  const stats: SummaryStats = {
    members: r.members.length,
    submitted: r.submitted.length,
    blocked: r.blocked.length,
    missing: r.workday ? r.missing.map((x) => x.member.name) : [],
    onLeave: r.onLeave.map((x) => x.member.name),
    tasksDone: r.doneToday.length,
    tasksOverdue: r.overdue.length,
    inbox: r.inbox.messages,
    needsAttention: r.inbox.attention.length,
  };
  return { text: sanitizeHumanText(L.join("\n")), stats };
}

export async function sendDailySummary(s: Settings, date: string, manual = false) {
  const { text, stats } = await composeSummary(s, date);
  const msg = await sendToOwner(s, text, "summary");
  const [row] = await db.insert(summaries).values({ date, content: text, stats, delivery: msg.delivery }).returning();
  if (!manual) {
    await db.update(checkins).set({ status: "missed" }).where(and(eq(checkins.date, date), eq(checkins.status, "pending")));
  }
  await logActivity("summary", `Daily summary ${manual ? "sent on request" : "sent"} (${stats.submitted} of ${stats.members} updates)`);
  return row;
}

// ---------- Standup Digest (shareable with the team) ----------

export async function composeStandupDigest(s: Settings, date: string): Promise<string> {
  const r = await getDayReport(s, date);
  if (!r.submitted.length) {
    return sanitizeHumanText(`Hi everyone, no daily updates have come in yet for ${formatDay(date)}. Please share a quick note on your progress whenever you are ready.`);
  }
  const lines: string[] = [
    `Hi everyone, here is a quick standup roundup for ${formatDay(date)} so we are all on the same page.`,
    "",
  ];
  for (const md of r.submitted) {
    const u = md.merged;
    if (!u) continue;
    const summaryBits: string[] = [];
    if (u.completed !== "None") summaryBits.push(`wrapped up ${trunc(u.completed, 140)}`);
    if (u.inProgress !== "None") summaryBits.push(`is working on ${trunc(u.inProgress, 140)}`);
    if (u.blockers !== "None") summaryBits.push(`needs a hand with ${trunc(u.blockers, 120)}`);
    lines.push(`${firstName(md.member.name)} ${summaryBits.join(", and ")}.`);
  }
  if (r.onLeave.length) {
    lines.push("", `${r.onLeave.map((x) => firstName(x.member.name)).join(", ")} away today.`);
  }
  lines.push("", "Have a productive rest of the day, everyone.");
  return sanitizeHumanText(lines.join("\n"));
}

// ---------- Meetings, Kudos & Memory ----------

export async function getMemoryRules(): Promise<string[]> {
  await ensureDb();
  const rows = await db.select().from(memories).orderBy(desc(memories.id)).limit(25);
  return rows.map((r) => `[${r.category}] ${r.content}`);
}

export async function saveMemoryRule(category: string, content: string) {
  await ensureDb();
  const clean = polishGrammarOffline(content).slice(0, 600);
  const [row] = await db.insert(memories).values({ category: category || "rule", content: clean }).returning();
  await logActivity("memory", `Saved team knowledge: "${trunc(clean, 140)}"`);
  return row;
}

export async function sendKudos(
  s: Settings,
  member: Member,
  reason: string,
  fromName?: string,
  shareWithTeam = false,
) {
  await ensureDb();
  const sender = fromName?.trim() || ownerLabel(s);
  const cleanReasonRaw = polishGrammarOffline(reason).replace(/[.]+$/, "");
  const cleanReason =
    cleanReasonRaw.length > 1 && !/^I\b/.test(cleanReasonRaw)
      ? cleanReasonRaw[0].toLowerCase() + cleanReasonRaw.slice(1)
      : cleanReasonRaw;
  const [row] = await db
    .insert(kudos)
    .values({
      memberId: member.id,
      fromName: sender,
      reason: cleanReason,
      sharedInTeam: shareWithTeam,
    })
    .returning();

  const personalNote = await polishHumanMessage(
    s,
    `Hi ${firstName(member.name)}, ${sender} wanted to thank you and recognize your great work on ${cleanReason}. Really appreciate your effort.`,
    { recipientName: member.name, recipientRole: "member" },
  );
  await sendToMember(member, personalNote.text, "kudos", { polished: personalNote.changed });

  if (shareWithTeam) {
    const team = (await activeMembers()).filter((t) => t.id !== member.id);
    if (team.length) {
      const shoutout = sanitizeHumanText(
        `Hi everyone, quick appreciation note from ${sender} for ${member.name} on ${cleanReason}. Great work, ${firstName(member.name)}.`,
      );
      await messageMembers(s, team, shoutout, "broadcast");
    }
  }
  await logActivity("kudos", `Sent appreciation to ${member.name} for ${trunc(cleanReason, 120)}`);
  return row;
}

export async function processMeetingNotes(
  s: Settings,
  input: { rawNotes: string; title?: string; createTasks?: boolean; shareWithTeam?: boolean },
): Promise<Meeting> {
  await ensureDb();
  const today = zonedNow(s.timezone).date;
  const team = await activeMembers();
  const parsed = await parseMeetingNotes(s, input.rawNotes, team, today, input.title);

  const enrichedActions = [...parsed.actionItems];
  if (input.createTasks !== false) {
    for (const item of enrichedActions) {
      const [assignee] = resolveMembers([item.member], team);
      const created = await createTask(
        s,
        {
          title: item.title,
          description: `From ${parsed.title}`,
          assigneeId: assignee?.id ?? null,
          dueDate: item.dueDate,
          priority: item.priority,
          createdBy: "meeting",
        },
        Boolean(assignee),
      );
      item.taskId = created.id;
    }
  }

  const [saved] = await db
    .insert(meetings)
    .values({
      title: parsed.title,
      date: today,
      rawNotes: input.rawNotes.trim().slice(0, 8000),
      summary: parsed.summary,
      decisions: parsed.decisions,
      actionItems: enrichedActions,
      sharedWithTeam: Boolean(input.shareWithTeam),
    })
    .returning();

  if (input.shareWithTeam && team.length) {
    const recap = formatMeetingRecapForTeam(s, saved);
    for (const m of team) {
      await sendToMember(m, recap, "meeting");
    }
  }

  await logActivity(
    "meeting",
    `Logged "${saved.title}" with ${enrichedActions.length} action item${enrichedActions.length === 1 ? "" : "s"}`,
  );
  return saved;
}

// ---------- Inbound message handling ----------

async function handleMember(s: Settings, member: Member, thread: Thread, text: string, history: ChatMessage[], now: ZonedNow) {
  const [ck, todayUpdates, prev, openTasks, team, memoryRules] = await Promise.all([
    db.select().from(checkins).where(and(eq(checkins.memberId, member.id), eq(checkins.date, now.date))).limit(1),
    db.select().from(updates).where(and(eq(updates.memberId, member.id), eq(updates.date, now.date))).orderBy(asc(updates.id)),
    db
      .select()
      .from(updates)
      .where(and(eq(updates.memberId, member.id), lt(updates.date, now.date)))
      .orderBy(desc(updates.date), desc(updates.id))
      .limit(1),
    db.select().from(tasks).where(and(eq(tasks.assigneeId, member.id), ne(tasks.status, "done"))).orderBy(asc(tasks.dueDate)),
    activeMembers(),
    getMemoryRules(),
  ]);
  const teammates = team.filter((x) => x.id !== member.id);
  const d = await memberBrain({
    s,
    member,
    text,
    history,
    today: now.date,
    time: now.time,
    todayUpdates,
    previousUpdate: prev[0] ?? null,
    openTasks,
    teammates,
    checkin: ck[0] ?? null,
    memoryRules,
  });

  if (d.leaveUntil) {
    await db
      .update(members)
      .set({ leaveUntil: d.leaveUntil, leaveReason: d.leaveReason || "Time off" })
      .where(eq(members.id, member.id));
    await logActivity("team", `${member.name} marked on time off until ${formatDay(d.leaveUntil)}`);
  }

  if (d.update) {
    // If a member submits work progress while marked on leave today, clear stale leave automatically
    if (member.leaveUntil && member.leaveUntil <= now.date) {
      await db.update(members).set({ leaveUntil: null, leaveReason: "" }).where(eq(members.id, member.id));
    }
    await db.insert(updates).values({
      memberId: member.id,
      date: now.date,
      completed: d.update.completed,
      inProgress: d.update.inProgress,
      blockers: d.update.blockers,
      status: d.update.status,
      quality: d.quality,
      assessment: d.assessment || null,
      rawMessage: text,
    });
    await db
      .insert(checkins)
      .values({ memberId: member.id, date: now.date, respondedAt: new Date(), status: "responded" })
      .onConflictDoUpdate({ target: [checkins.memberId, checkins.date], set: { respondedAt: new Date(), status: "responded" } });
    await logActivity("update", `${member.name} sent an update (${d.update.status})`);
  }
  for (const tu of d.taskUpdates) await setTaskStatus(s, tu.taskId, tu.status, tu.note, member.name);

  // Do not reply endlessly back-and-forth on WhatsApp: only send a reply if Chitti has not already auto-replied in the last 10 minutes
  const repliedRecently =
    Boolean(thread.lastAutoReplyAt) && Date.now() - new Date(thread.lastAutoReplyAt!).getTime() < 10 * 60_000;
  if (d.reply && !repliedRecently) {
    await sendTo(thread, d.reply, "chat", { model: d.model, usedAI: d.usedAI, error: d.error, type: d.type });
    await db.update(threads).set({ lastAutoReplyAt: new Date() }).where(eq(threads.id, thread.id));
  }
  if (s.allowCoordination) {
    for (const c of d.coordinate.slice(0, 3)) {
      const target = teammates.find((x) => x.name === c.member);
      if (!target) continue;
      await sendToMember(target, c.message, "coordination");
      await logActivity("coordination", `Asked ${target.name} to help unblock ${member.name}`);
    }
  }
  if (d.notifyOwner && d.ownerNote) {
    await sendToOwner(s, sanitizeHumanText(`Quick heads up regarding ${member.name}: ${d.ownerNote}`), "alert");
    await logActivity("alert", `Alerted you about ${member.name}: ${trunc(d.ownerNote, 160)}`);
  }
}

async function executeOwnerAction(s: Settings, a: OwnerAction, now: ZonedNow): Promise<string> {
  const [team, clientList] = await Promise.all([activeMembers(), activeClients()]);
  const today = now.date;
  switch (a.type) {
    case "message_members": {
      const targets = resolveMembers(a.members, team);
      if (!targets.length) return `Warning: I could not find ${a.members.join(", ")} on the team.`;
      const all = a.members.some((n) => /^(all|everyone|everybody|team|the team|whole team)$/i.test(n.trim()));
      await messageMembers(s, targets, a.text, all ? "broadcast" : "manual");
      return `Sent to ${targets.map((t) => t.name).join(", ")}.`;
    }
    case "request_update": {
      const targets = resolveMembers(a.members, team);
      if (!targets.length) return "Warning: No matching team members found to check in with.";
      const isGenericAll = a.members.some((n) => /^(all|everyone|everybody|team|the team|whole team)$/i.test(n.trim()));
      const n = await sendCheckins(s, {
        date: today,
        memberIds: targets.map((t) => t.id),
        force: true,
        aiOnly: isGenericAll && !s.checkinEnabled,
      });
      return `Checked in with ${n} team member${n === 1 ? "" : "s"} for an update.`;
    }
    case "create_task": {
      const [target] = resolveMembers([a.member], team);
      if (!target) return `Warning: I could not find ${a.member} on the team.`;
      const linkedClient = a.client ? resolveClientByName(a.client, clientList) : null;
      const task = await createTask(s, {
        title: a.title,
        description: a.description,
        assigneeId: target.id,
        clientId: linkedClient?.id ?? null,
        dueDate: a.dueDate,
        priority: a.priority,
        createdBy: "owner",
      });
      return `Assigned task #${task.id} ("${task.title}") to ${target.name}${linkedClient ? ` for client ${linkedClient.name}` : ""}.`;
    }
    case "update_task": {
      const t = await setTaskStatus(s, a.taskId, a.status, "Updated by manager", ownerLabel(s));
      return t ? `Moved "${t.title}" to ${a.status.replace("_", " ")}.` : `Warning: Task #${a.taskId} was not found.`;
    }
    case "add_client": {
      const v = validateClientInput(
        {
          name: a.name,
          company: a.company,
          phone: a.phone,
          email: a.email,
          project: a.project,
          retainerAmount: a.retainerAmount,
          status: "active",
        },
        false,
        s.timezone,
      );
      if ("error" in v) return `Warning: ${v.error}`;
      const [created] = await db
        .insert(clients)
        .values({
          name: v.data.name ?? a.name,
          company: v.data.company ?? "",
          phone: v.data.phone ?? "",
          email: v.data.email ?? "",
          project: v.data.project ?? "",
          retainerAmount: v.data.retainerAmount ?? "",
          status: "active",
          autoReply: true,
          active: true,
        })
        .returning();
      await clientThread(created);
      await logActivity("client", `Added client ${created.name}${created.company ? ` (${created.company})` : ""}`);
      return sanitizeHumanText(
        `Added client ${created.name}${created.company ? ` (${created.company})` : ""}${
          created.project ? ` on ${created.project}` : ""
        }. I will manage their updates, inquiries, and followups alongside you.`,
      );
    }
    case "message_client": {
      const target = resolveClientByName(a.client, clientList);
      if (!target) return `Warning: I could not find a saved client matching "${a.client}".`;
      const alreadyHasIntro = new RegExp(`\\b${s.assistantName}\\b`, "i").test(a.text);
      const polished = await polishHumanMessage(s, a.text, {
        recipientName: target.name,
        recipientRole: "client",
        addSenderContext: !alreadyHasIntro,
      });
      await sendToClient(target, polished.text, "relay", {
        originalDraft: a.text !== polished.text ? a.text : undefined,
        polished: polished.changed,
      });
      await logActivity("client", `Messaged client ${target.name} on your behalf`);
      return sanitizeHumanText(`Polished and sent to client ${target.name}: "${polished.text}"`);
    }
    case "send_client_update": {
      const target = resolveClientByName(a.client, clientList);
      if (!target) return `Warning: I could not find a saved client matching "${a.client}".`;
      const res = await composeAndSendClientUpdate(s, target, a.note, true);
      return sanitizeHumanText(`Sent project progress update to ${target.name}: "${res.text}"`);
    }
    case "remind_client_payment": {
      const target = resolveClientByName(a.client, clientList);
      if (!target) return `Warning: I could not find a saved client matching "${a.client}".`;
      const res = await sendClientPaymentNudge(s, target, a.note);
      return sanitizeHumanText(`Sent polite payment followup to ${target.name}: "${res.text}"`);
    }
    case "reply_contact": {
      const [t] = await db
        .select()
        .from(threads)
        .where(and(eq(threads.id, a.contactId), eq(threads.kind, "contact")))
        .limit(1);
      if (!t) return "Warning: I could not find that contact.";
      const polished = await polishHumanMessage(s, a.text, {
        recipientName: t.name || undefined,
        recipientRole: "contact",
      });
      await sendTo(t, polished.text, "manual", {
        originalDraft: a.text !== polished.text ? a.text : undefined,
        polished: polished.changed,
      });
      await db.update(threads).set({ needsAttention: false }).where(eq(threads.id, t.id));
      await logActivity("message", `Replied to ${t.name || `+${t.phone}`} on your behalf`);
      return `Replied to ${t.name || `+${t.phone}`}.`;
    }
    case "message_number": {
      if (s.chittiNumber && samePhone(a.phone, s.chittiNumber)) return "Warning: That is my own WhatsApp number.";
      const member = team.find((x) => samePhone(x.phone, a.phone));
      let thread: Thread;
      if (member) thread = await memberThread(member);
      else if (s.ownerPhone && samePhone(a.phone, s.ownerPhone)) thread = await ownerThread(s);
      else {
        const [existing] = await db.select().from(threads).where(eq(threads.jid, jidFor(a.phone))).limit(1);
        thread = existing ?? (await upsertThread({ jid: jidFor(a.phone), phone: a.phone, name: a.name, kind: "contact" }));
      }
      const alreadyHasIntro = new RegExp(`\\b${s.assistantName}\\b`, "i").test(a.text);
      const polished = await polishHumanMessage(s, a.text, {
        recipientName: member?.name || a.name || undefined,
        recipientRole: member ? "member" : "contact",
        addSenderContext: !member && !alreadyHasIntro,
      });
      const msg = await sendTo(thread, polished.text, "relay", {
        originalDraft: a.text !== polished.text ? a.text : undefined,
        polished: polished.changed,
      });
      const who = member?.name || thread.name || `+${a.phone}`;
      await logActivity("message", `Messaged ${who} on your behalf`);
      return msg.delivery === "sent" || msg.delivery === "dashboard" || msg.delivery === "simulated"
        ? `Sent to ${who}.`
        : `Saved message for ${who} (${msg.delivery}).`;
    }
    case "add_member": {
      const v = validateMember({ name: a.name, phone: a.phone, role: a.role }, false, s.timezone);
      if ("error" in v) return `Warning: ${v.error}`;
      const phone = v.data.phone ?? "";
      if (s.ownerPhone && samePhone(phone, s.ownerPhone)) return "Warning: That is your own number, which is already set as the owner line.";
      if (s.chittiNumber && samePhone(phone, s.chittiNumber)) return `Warning: That is ${s.assistantName}'s own number.`;
      try {
        const roleLower = (v.data.role ?? "").toLowerCase();
        const inferredDept =
          /qa|test|security/i.test(roleLower)
            ? "QA Tester Team"
            : /market|seo|growth|content|ad/i.test(roleLower)
              ? "Marketing Team"
              : /design|ux|ui|creative|motion/i.test(roleLower)
                ? "Design Team"
                : /research|data|insight|analyst/i.test(roleLower)
                  ? "Research Team"
                  : /manager|lead|head|director/i.test(roleLower)
                    ? "Management"
                    : "Developer Team";
        const [member] = await db
          .insert(members)
          .values({
            name: v.data.name ?? "",
            phone,
            role: v.data.role ?? "",
            department: inferredDept,
            experienceYears: 0,
            seniorityTier: "Team Member",
            aiSpecialty: "",
            responsibilities: "",
            isAi: false,
            active: true,
          })
          .returning();
        let introNote = "";
        if (!member.isAi && s.autoIntroduce && s.whatsappMode === "dedicated") {
          const r = await introduceMembers(s, [member.id]);
          introNote = r.sent ? ` I have also sent a warm introduction to ${member.name}.` : "";
        }
        await logActivity("team", `${member.name} (Human) added to the team`);
        return sanitizeHumanText(
          `${member.name} has been added as a human team member${member.role ? ` (${member.role})` : ""} and will receive WhatsApp checkins.${introNote}`,
        );
      } catch (err) {
        if (isUniqueViolation(err)) return "Warning: That number is already on the team.";
        throw err;
      }
    }
    case "schedule_followup": {
      let memberId: number | null = null;
      let clientId: number | null = null;
      let targetName = "";
      if (a.target === "member" && a.member) {
        const [target] = resolveMembers([a.member], team);
        if (!target) return `Warning: I could not find ${a.member} on the team.`;
        memberId = target.id;
        targetName = target.name;
      } else if (a.target === "client" && (a.client || a.member)) {
        const target = resolveClientByName(a.client || a.member, clientList);
        if (!target) return `Warning: I could not find client ${a.client || a.member}.`;
        clientId = target.id;
        targetName = target.name;
      } else if (a.target === "contact") {
        targetName = a.phone ? `+${a.phone}` : "contact";
      } else {
        targetName = s.ownerName.trim() || "you";
      }
      await createFollowup({
        targetType: a.target,
        memberId,
        clientId,
        phone: a.phone,
        name: targetName,
        note: a.note,
        dueDate: a.dueDate,
        dueTime: a.dueTime,
      });
      return sanitizeHumanText(`Scheduled reminder for ${targetName} on ${formatDay(a.dueDate)} at ${a.dueTime}.`);
    }
    case "set_leave": {
      const [target] = resolveMembers([a.member], team);
      if (!target) return `Warning: I could not find ${a.member} on the team.`;
      await db
        .update(members)
        .set({ leaveUntil: a.until, leaveReason: a.until ? a.reason || "Time off" : "" })
        .where(eq(members.id, target.id));
      await logActivity(
        "team",
        a.until ? `${target.name} marked on leave until ${formatDay(a.until)}` : `${target.name} marked back at work`,
      );
      return sanitizeHumanText(
        a.until
          ? `Got it, I have marked ${target.name} on time off through ${formatDay(a.until)}, so I will pause their daily checkins until then.`
          : `Welcome back noted. ${target.name} is active for daily checkins again.`,
      );
    }
    case "save_memory": {
      const saved = await saveMemoryRule(a.category, a.content);
      return sanitizeHumanText(`Saved to memory: "${saved.content}"`);
    }
    case "give_kudos": {
      const [target] = resolveMembers([a.member], team);
      if (!target) return `Warning: I could not find ${a.member} on the team.`;
      await sendKudos(s, target, a.reason, ownerLabel(s), a.shareWithTeam);
      return sanitizeHumanText(
        `Sent a warm appreciation note to ${target.name} for ${a.reason}${a.shareWithTeam ? " and shared it with the team" : ""}.`,
      );
    }
    case "log_meeting": {
      const mtg = await processMeetingNotes(s, {
        rawNotes: a.rawNotes,
        createTasks: true,
        shareWithTeam: a.shareWithTeam,
      });
      return sanitizeHumanText(
        `Saved "${mtg.title}". Summary: ${mtg.summary}${
          mtg.actionItems.length
            ? ` Assigned ${mtg.actionItems.length} task${mtg.actionItems.length === 1 ? "" : "s"} (${mtg.actionItems
                .map((x) => `${firstName(x.member)}: ${x.title}`)
                .join(", ")}).`
            : ""
        }`,
      );
    }
    case "trigger_deploy": {
      if (a.action === "status") {
        const [targets, recent] = await Promise.all([listDeployTargets(), listDeployments(3)]);
        if (!targets.length) return "No auto deploy targets are set up yet.";
        const tLines = targets.map(
          (tg) =>
            `${tg.name} (${tg.environment}, branch ${tg.branch}): ${tg.lastStatus}${
              tg.lastDeployedCommit ? ` at revision ${tg.lastDeployedCommit.slice(0, 7)}` : ""
            }, auto deploy ${tg.autoDeploy ? "enabled" : "paused"}`,
        );
        const latestNote = recent[0] ? ` Latest run: ${recent[0].summary}` : "";
        return sanitizeHumanText(`Current deployment status: ${tLines.join(". ")}.${latestNote}`);
      }
      if (a.action === "rollback") {
        const dep = await rollbackDeployTarget(a.target, ownerLabel(s));
        return sanitizeHumanText(dep.summary);
      }
      const dep = await triggerDeployment({
        targetId: a.target,
        triggeredBy: "chat",
        actor: ownerLabel(s),
      });
      return sanitizeHumanText(dep.summary);
    }
    case "gmail_products": {
      if (a.action === "ingest" && a.rawText) {
        const { added } = await ingestPastedEmailText(a.rawText);
        if (!added.length) return "That product or receipt is already saved in my Super Brain.";
        return sanitizeHumanText(
          `Collected ${added.length} product${added.length === 1 ? "" : "s"} into Super Brain: ${added
            .map((p) => `${p.name}${p.price ? ` (${p.price})` : ""}`)
            .join(", ")}.`,
        );
      }
      if (a.action === "sync") {
        const hasCreds = Boolean(
          (s.gmailEmail || process.env.GMAIL_EMAIL || "").trim() &&
            (s.gmailAppPassword || process.env.GMAIL_APP_PASSWORD || "").trim(),
        );
        if (!hasCreds) {
          return sanitizeHumanText(
            "To automatically pull products straight from your Gmail inbox, open Super Brain in the dashboard and save your Gmail address and 16 character Gmail App Password (or connect your Gmail app). You can also paste any receipt or subscription email directly.",
          );
        }
        const res = await syncGmailInboxNow(s);
        return sanitizeHumanText(
          `Scanned ${res.scanned} recent Gmail order and billing emails and added ${res.added.length} new product${
            res.added.length === 1 ? "" : "s"
          } into Super Brain${res.skipped ? ` (${res.skipped} already saved)` : ""}.`,
        );
      }
      const ctx = await getGmailProductsContext();
      return sanitizeHumanText(ctx.humanSummary);
    }
    case "polish_text": {
      return a.polished;
    }
    case "send_summary": {
      await sendDailySummary(s, today, true);
      return "Summary sent.";
    }
    default:
      return "";
  }
}

async function handleOwner(s: Settings, thread: Thread, text: string, history: ChatMessage[], now: ZonedNow) {
  const [report, contacts, last, memoryRules, gmailCtx, clientsCtx] = await Promise.all([
    getDayReport(s, now.date),
    db
      .select({
        id: threads.id,
        name: threads.name,
        phone: threads.phone,
        summary: threads.summary,
        suggestedReply: threads.suggestedReply,
        needsAttention: threads.needsAttention,
        lastPreview: threads.lastPreview,
      })
      .from(threads)
      .where(and(eq(threads.kind, "contact"), gte(threads.lastMessageAt, new Date(Date.now() - 48 * 3600_000))))
      .orderBy(desc(threads.lastMessageAt))
      .limit(15),
    db.select({ content: summaries.content }).from(summaries).orderBy(desc(summaries.id)).limit(1),
    getMemoryRules(),
    getGmailProductsContext(),
    getClientsBrainContext(),
  ]);
  const d = await ownerBrain({
    s,
    text,
    history,
    now,
    today: now.date,
    time: now.time,
    report,
    statusText: teamStatusText(s, report),
    contacts,
    lastSummary: last[0]?.content ?? null,
    memoryRules,
    productsPrompt: gmailCtx.promptBlock,
    productsSummary: gmailCtx.humanSummary,
    clients: clientsCtx.clients,
    clientsPrompt: clientsCtx.promptBlock,
    clientsSummary: clientsCtx.humanSummary,
  });
  const results: string[] = [];
  for (const a of d.actions.slice(0, 8)) {
    try {
      results.push(await executeOwnerAction(s, a, now));
    } catch (err) {
      results.push(`Warning: Could not complete ${a.type}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const failures = results.filter((r) => r.startsWith("Warning:"));
  const onlySummary = d.actions.length > 0 && d.actions.every((a) => a.type === "send_summary");
  let reply = d.reply;
  if (!reply && !onlySummary) reply = results.filter(Boolean).join("\n") || "All taken care of.";
  else if (failures.length) reply = `${reply}\n\n${failures.join("\n")}`.trim();
  if (reply) await sendTo(thread, reply, "chat", { model: d.model, usedAI: d.usedAI, error: d.error });
}

async function handleClient(
  s: Settings,
  client: Client,
  thread: Thread,
  text: string,
  history: ChatMessage[],
  now: ZonedNow,
) {
  const [openTasks, completedTasks, team, memoryRules] = await Promise.all([
    db.select().from(tasks).where(and(eq(tasks.clientId, client.id), ne(tasks.status, "done"))).orderBy(asc(tasks.dueDate)),
    db.select().from(tasks).where(and(eq(tasks.clientId, client.id), eq(tasks.status, "done"))).orderBy(desc(tasks.id)).limit(6),
    activeMembers(),
    getMemoryRules(),
  ]);

  const d = await clientBrain({
    s,
    client,
    text,
    history,
    today: now.date,
    time: now.time,
    openTasks,
    completedTasks,
    teammates: team,
    memoryRules,
  });

  let createdTaskTitle = "";
  if (d.newTask) {
    const [assignee] = d.newTask.assignee ? resolveMembers([d.newTask.assignee], team) : [team[0]];
    const created = await createTask(
      s,
      {
        title: d.newTask.title,
        description: d.newTask.description || `Requested by client ${client.name}`,
        assigneeId: assignee?.id ?? null,
        clientId: client.id,
        dueDate: d.newTask.dueDate,
        priority: d.newTask.priority,
        createdBy: `client:${client.name}`,
      },
      Boolean(assignee),
    );
    createdTaskTitle = created.title;
  }

  await db
    .update(threads)
    .set({
      category: "client",
      urgency: d.urgency,
      summary: d.summary,
      suggestedReply: d.suggestedReply || null,
      needsAttention: d.notifyOwner,
    })
    .where(eq(threads.id, thread.id));

  await db.update(clients).set({ lastContactAt: new Date() }).where(eq(clients.id, client.id));

  if (client.autoReply && s.inboxMode !== "log" && d.reply) {
    await sendTo(thread, d.reply, "chat", { model: d.model, usedAI: d.usedAI, error: d.error, type: d.intent });
    await db.update(threads).set({ lastAutoReplyAt: new Date() }).where(eq(threads.id, thread.id));
  }

  if (d.notifyOwner && (d.ownerNote || createdTaskTitle)) {
    const taskAddon = createdTaskTitle ? ` I also created task "${createdTaskTitle}" for the team.` : "";
    await sendToOwner(
      s,
      sanitizeHumanText(`Client update regarding ${client.name}${client.company ? ` (${client.company})` : ""}: ${d.ownerNote}${taskAddon}`),
      "alert",
    );
  }

  await logActivity(
    "client",
    `Client ${client.name}: ${trunc(d.summary, 140)}${client.autoReply && d.reply ? " (handled directly)" : ""}`,
  );
}

async function handleContact(s: Settings, thread: Thread, text: string, history: ChatMessage[]) {
  const recently = !!thread.lastAutoReplyAt && Date.now() - new Date(thread.lastAutoReplyAt).getTime() < 6 * 3600_000;
  const d = await contactBrain({ s, name: thread.name, phone: thread.phone, text, history, autoRepliedRecently: recently });
  await db
    .update(threads)
    .set({
      category: d.category,
      urgency: d.urgency,
      summary: d.summary,
      suggestedReply: d.suggestedReply || null,
      needsAttention: d.needsOwner && d.category !== "spam",
    })
    .where(eq(threads.id, thread.id));
  const canReply = (s.inboxMode === "acknowledge" || s.inboxMode === "smart") && !!d.reply && d.category !== "spam" && !recently;
  if (canReply) {
    await sendTo(thread, d.reply, "auto_reply", { model: d.model, usedAI: d.usedAI, error: d.error });
    await db.update(threads).set({ lastAutoReplyAt: new Date() }).where(eq(threads.id, thread.id));
  }
  if (s.alertUrgent && d.urgency === "high" && d.needsOwner && d.category !== "spam") {
    await sendToOwner(
      s,
      sanitizeHumanText(`Urgent message from ${thread.name || `+${thread.phone}`}: "${trunc(text, 280)}". Summary: ${d.summary}`),
      "alert",
    );
  }
  await logActivity("inbox", `${thread.name || `+${thread.phone}`}: ${trunc(d.summary, 140)}${canReply ? " (replied)" : ""}`);
}

const normalizeText = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0980-\u09ff\u0600-\u06ff\u0e00-\u0e7f]+/g, " ").trim();

async function findEchoMessageId(threadId: number, text: string) {
  const t = normalizeText(text);
  if (t.length < 8) return null;
  const rows = await db
    .select({ id: messages.id, content: messages.content })
    .from(messages)
    .where(and(eq(messages.threadId, threadId), eq(messages.direction, "out"), gte(messages.createdAt, new Date(Date.now() - 30 * 60_000))))
    .orderBy(desc(messages.id))
    .limit(25);
  for (const r of rows) {
    const n = normalizeText(r.content);
    if (n === t) return r.id;
    if (t.length > 18 && (n.startsWith(t.slice(0, 60)) || t.startsWith(n.slice(0, 60)))) return r.id;
  }
  return null;
}

async function handleOwnMessage(s: Settings, m: ParsedWhatsAppMessage, text: string) {
  if (!text) return { status: "ignored" };
  const [thread] = await db.select().from(threads).where(eq(threads.jid, m.replyTo)).limit(1);
  if (thread) {
    const echoedId = await findEchoMessageId(thread.id, text);
    if (echoedId) {
      if (m.messageId) {
        await db
          .update(messages)
          .set({ externalId: m.messageId })
          .where(and(eq(messages.id, echoedId), isNull(messages.externalId)))
          .catch(() => undefined);
      }
      return { status: "own-echo" };
    }
  }
  const ownerSet = digits(s.ownerPhone).length > 0;
  const instanceIsOwner = ownerSet && !!m.instanceJid && samePhone(m.instanceJid.split("@")[0], s.ownerPhone);
  if (s.whatsappMode === "personal" && instanceIsOwner && samePhone(m.phone, s.ownerPhone)) {
    return processInbound({ ...m, fromMe: false }, { asOwner: true });
  }
  if (!thread) return { status: "ignored" };
  await db
    .insert(messages)
    .values({ threadId: thread.id, direction: "out", kind: "manual", content: text, externalId: m.messageId, delivery: "sent", meta: { type: "owner_phone" } })
    .onConflictDoNothing();
  await db
    .update(threads)
    .set({ needsAttention: false, unread: 0, lastMessageAt: new Date(), lastPreview: preview(text) })
    .where(eq(threads.id, thread.id));
  return { status: "owner-manual", threadId: thread.id };
}

export async function processInbound(
  m: ParsedWhatsAppMessage,
  opts: { simulated?: boolean; asOwner?: boolean; clientId?: number } = {},
): Promise<{ status: string; threadId?: number }> {
  await ensureDb();
  const s = await getSettings();
  if (m.messageId) {
    const dup = await db.select({ id: messages.id }).from(messages).where(eq(messages.externalId, m.messageId)).limit(1);
    if (dup.length) return { status: "duplicate" };
  }
  const text = (m.text || (m.mediaType ? `[${m.mediaType}]` : "")).trim().slice(0, 4000);
  const instanceNumber = m.instanceJid ? jidNumber(m.instanceJid) : "";
  if (instanceNumber.length >= 10 && instanceNumber !== s.chittiNumber && s.whatsappMode === "dedicated") {
    await db.update(settings).set({ chittiNumber: instanceNumber }).where(eq(settings.id, 1));
  }
  if (m.fromMe) return handleOwnMessage(s, m, text);

  const now = zonedNow(s.timezone);
  const isOwner = opts.asOwner || (digits(s.ownerPhone).length > 0 && samePhone(m.phone, s.ownerPhone));
  const [team, clientList] = isOwner ? [[], []] : await Promise.all([activeMembers(), activeClients()]);
  const member = team.find((x) => samePhone(x.phone, m.phone));
  const client =
    !isOwner && !member
      ? (opts.clientId ? clientList.find((c) => c.id === opts.clientId) : undefined) ??
        clientList.find((c) => c.phone && samePhone(c.phone, m.phone))
      : undefined;
  const kind = isOwner ? "owner" : member ? "member" : client ? "client" : "contact";
  if (kind === "contact" && s.inboxMode === "off") return { status: "ignored" };
  if (member && m.phone.length >= 10 && digits(member.phone) !== m.phone) {
    await db.update(members).set({ phone: m.phone }).where(eq(members.id, member.id)).catch(() => undefined);
  }
  if (client && m.phone.length >= 10 && digits(client.phone) !== m.phone) {
    await db.update(clients).set({ phone: m.phone }).where(eq(clients.id, client.id)).catch(() => undefined);
  }

  const thread =
    kind === "owner"
      ? await ownerThread(s)
      : kind === "client" && client
        ? await clientThread(client)
        : await upsertThread({
            jid: m.replyTo,
            phone: m.phone,
            name: member?.name ?? m.name,
            kind,
            memberId: member?.id ?? null,
            clientId: client?.id ?? null,
          });
  const history = await recentHistory(thread.id, 12);
  try {
    await db.insert(messages).values({
      threadId: thread.id,
      direction: "in",
      kind: "chat",
      content: text,
      externalId: m.messageId,
      meta: {
        ...(m.mediaType ? { mediaType: m.mediaType } : {}),
        ...(opts.simulated ? { simulated: true } : {}),
        ...(m.forwarded ? { forwarded: true } : {}),
      },
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { status: "duplicate" };
    throw err;
  }
  await db
    .update(threads)
    .set({ lastMessageAt: new Date(), lastPreview: preview(text), unread: sql`${threads.unread} + 1` })
    .where(eq(threads.id, thread.id));
  if (member) await db.update(members).set({ lastMessageAt: new Date() }).where(eq(members.id, member.id));
  if (client) await db.update(clients).set({ lastContactAt: new Date() }).where(eq(clients.id, client.id));

  const live = !opts.simulated && !thread.jid.endsWith("@local");
  if (live && kind !== "contact") {
    if (m.messageId) void markRead(m.remoteJid, m.messageId);
    void sendTyping(thread.jid);
  }

  if (m.mediaType && !m.text) {
    if (kind !== "contact") {
      await sendTo(thread, "I can only read written messages right now. Could you type a quick summary for me?", "chat");
    } else {
      await handleContact(s, thread, text, history);
    }
    return { status: "media", threadId: thread.id };
  }

  if (kind === "owner") await handleOwner(s, thread, m.forwarded ? `[Forwarded] ${text}` : text, history, now);
  else if (kind === "member" && member) await handleMember(s, member, thread, text, history, now);
  else if (kind === "client" && client) await handleClient(s, client, thread, text, history, now);
  else await handleContact(s, thread, text, history);
  return { status: "handled", threadId: thread.id };
}
