import { and, asc, desc, eq, gte, isNull, lt, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  settings,
  checkins,
  members,
  messages,
  summaries,
  tasks,
  threads,
  updates,
  type Member,
  type Priority,
  type Settings,
  type SummaryStats,
  type TaskStatus,
  type Thread,
} from "@/db/schema";
import type { ChatMessage } from "./ai";
import { contactBrain, memberBrain, ownerBrain, summaryInsights, type OwnerAction } from "./brain";
import { DEFAULT_CHECKIN, STATUS_EMOJI, fillTemplate } from "./constants";
import {
  activeMembers,
  digits,
  validateMember,
  firstName,
  getDayReport,
  isUniqueViolation,
  logActivity,
  ownerThread,
  preview,
  recentHistory,
  samePhone,
  sendTo,
  sendToMember,
  sendToOwner,
  upsertThread,
  jidFor,
  memberThread,
  type DayReport,
} from "./data";
import { jidNumber, markRead, sendTyping, type ParsedWhatsAppMessage } from "./evolution";
import { getSettings, ownerLabel } from "./settings";
import { introduceMembers } from "./whatsapp";
import { addDays, formatDay, zonedNow, type ZonedNow } from "./time";

const trunc = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

// ---------- Team status (for the boss) ----------

export function teamStatusText(s: Settings, r: DayReport): string {
  if (!r.members.length) {
    return "You haven't added any team members yet — add them in the dashboard and I'll start collecting their updates.";
  }
  const now = zonedNow(s.timezone);
  const lines = [
    `📋 *Team status* — ${formatDay(r.date)}, ${now.time}`,
    `✅ ${r.submitted.length}/${r.members.length} updated${r.blocked.length ? ` · 🔴 ${r.blocked.length} blocked` : ""}${
      r.missing.length ? ` · ⏳ ${r.missing.length} pending` : ""
    }`,
    "",
  ];
  for (const md of r.members) {
    const u = md.merged;
    if (u) {
      const detail = u.status === "Blocked" ? `Blocked: ${trunc(u.blockers, 120)}` : `Doing: ${trunc(u.inProgress !== "None" ? u.inProgress : u.completed, 120)}`;
      lines.push(`${STATUS_EMOJI[u.status]} *${md.member.name}* — ${detail}`);
    } else {
      lines.push(`⏳ *${md.member.name}* — no update yet${md.checkin?.remindedAt ? " (reminded)" : md.checkin?.sentAt ? " (asked)" : ""}`);
    }
  }
  if (r.overdue.length) {
    lines.push("", `🔥 Overdue: ${r.overdue.slice(0, 3).map((t) => `${t.title} (${t.assigneeName ?? "unassigned"})`).join(", ")}`);
  }
  if (r.inbox.attention.length) lines.push(`📥 ${r.inbox.attention.length} inbox message(s) need your attention`);
  return lines.join("\n");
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
  if (prev[0] && prev[0].inProgress !== "None") extras.push(`Your last plan: _${trunc(prev[0].inProgress, 140)}_`);
  const soon = addDays(date, 1);
  for (const t of open.filter((x) => x.dueDate && x.dueDate <= soon)) {
    const due = t.dueDate as string;
    extras.push(`${due < date ? "🔥 Overdue" : due === date ? "⏰ Due today" : "📅 Due tomorrow"}: ${t.title}`);
  }
  return extras.length ? `${text}\n\n${extras.join("\n")}` : text;
}

export async function sendCheckins(s: Settings, opts: { date: string; memberIds?: number[]; force?: boolean }) {
  const team = (await activeMembers()).filter((m) => !opts.memberIds || opts.memberIds.includes(m.id));
  let sent = 0;
  for (const m of team) {
    const [c] = await db
      .select()
      .from(checkins)
      .where(and(eq(checkins.memberId, m.id), eq(checkins.date, opts.date)))
      .limit(1);
    if (!opts.force && (c?.sentAt || c?.status === "responded")) continue;
    await sendToMember(m, await checkinText(s, m, opts.date), "checkin");
    await db
      .insert(checkins)
      .values({ memberId: m.id, date: opts.date, sentAt: new Date(), status: c?.status ?? "pending" })
      .onConflictDoUpdate({ target: [checkins.memberId, checkins.date], set: { sentAt: new Date() } });
    sent++;
  }
  if (sent) await logActivity("checkin", `Asked ${sent} team member${sent > 1 ? "s" : ""} for their daily update`);
  return sent;
}

const REMINDERS: Record<string, (n: string) => string> = {
  supportive: (n) =>
    `Hi ${n} 🙂 gentle reminder — I haven't seen your update today yet. Whenever you get a moment: what you finished, what you're on, and any blockers?`,
  balanced: (n) =>
    `Hi ${n}, quick reminder ⏰ I still need your update for today — what you completed, what you're working on, and any blockers.`,
  strict: (n) => `Hi ${n}, your daily update is overdue. Please send it now: completed work, today's plan and blockers.`,
};

export async function sendReminders(s: Settings, date: string) {
  const rows = await db
    .select({ c: checkins, m: members })
    .from(checkins)
    .innerJoin(members, eq(members.id, checkins.memberId))
    .where(and(eq(checkins.date, date), eq(checkins.status, "pending"), isNull(checkins.remindedAt), eq(members.active, true)));
  const make = REMINDERS[s.managerStyle] ?? REMINDERS.balanced;
  for (const { c, m } of rows) {
    await sendToMember(m, make(firstName(m.name)), "reminder");
    await db.update(checkins).set({ remindedAt: new Date() }).where(eq(checkins.id, c.id));
  }
  if (rows.length) await logActivity("reminder", `Reminded ${rows.map((r) => r.m.name).join(", ")} to send their update`);
  return rows.length;
}

// ---------- Tasks & messages ----------

export async function createTask(
  s: Settings,
  input: { title: string; description?: string; assigneeId: number | null; dueDate: string | null; priority: Priority; createdBy?: string },
  notify = true,
) {
  const [task] = await db
    .insert(tasks)
    .values({
      title: input.title.trim().slice(0, 200),
      description: (input.description ?? "").trim().slice(0, 2000),
      assigneeId: input.assigneeId,
      dueDate: input.dueDate,
      priority: input.priority,
      createdBy: input.createdBy ?? "owner",
    })
    .returning();
  const [assignee] = input.assigneeId
    ? await db.select().from(members).where(eq(members.id, input.assigneeId)).limit(1)
    : [];
  if (assignee && notify) {
    const lines = [`📌 *New task from ${ownerLabel(s)}*`, `*${task.title}*`];
    if (task.description) lines.push(task.description);
    if (task.dueDate) lines.push(`📅 Due: ${formatDay(task.dueDate)}`);
    if (task.priority === "high" || task.priority === "urgent") lines.push(`⚡ Priority: ${task.priority}`);
    lines.push("", "Reply here with progress or if anything blocks you 🙏");
    await sendToMember(assignee, lines.join("\n"), "task");
  }
  await logActivity("task", `New task “${task.title}”${assignee ? ` assigned to ${assignee.name}` : ""}`);
  return task;
}

export async function setTaskStatus(s: Settings, taskId: number, status: TaskStatus, note?: string, by?: string) {
  const [t] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!t) return null;
  if (t.status === status) return t;
  const today = zonedNow(s.timezone).date;
  const [u] = await db
    .update(tasks)
    .set({
      status,
      lastNote: note || t.lastNote,
      updatedAt: new Date(),
      completedAt: status === "done" ? new Date() : null,
      completedDate: status === "done" ? today : null,
    })
    .where(eq(tasks.id, taskId))
    .returning();
  await logActivity("task", `“${t.title}” → ${status.replace("_", " ")}${by ? ` (${by})` : ""}`);
  return u;
}

export async function messageMembers(s: Settings, targets: Member[], text: string, kind: "broadcast" | "manual") {
  for (const t of targets) await sendToMember(t, fillTemplate(text, { name: firstName(t.name) }), kind);
  await logActivity("message", `${kind === "broadcast" ? "Broadcast" : "Message"} sent to ${targets.map((t) => t.name).join(", ")}`);
}

function resolveMembers(names: string[], list: Member[]): Member[] {
  if (names.some((n) => /^(all|everyone|everybody|team|the team)$/i.test(n.trim()))) return list;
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
  for (const md of r.blocked) out.push(`${md.member.name} is blocked (${trunc(md.merged?.blockers ?? "", 90)}) — consider stepping in.`);
  if (r.workday && r.missing.length) {
    out.push(`${r.missing.map((x) => x.member.name).join(", ")} didn't send an update — I'll follow up at the next check-in.`);
  }
  if (r.overdue.length) out.push(`${r.overdue.length} overdue task(s) — oldest: “${r.overdue[0].title}”.`);
  const vague = r.submitted.filter((md) => (md.quality ?? 5) <= 2).map((md) => md.member.name);
  if (vague.length) out.push(`Updates from ${vague.join(", ")} were vague — ask for more specifics.`);
  if (!out.length && r.submitted.length) out.push("Smooth day — everyone reported and nothing is blocked. 🎉");
  return out.slice(0, 4);
}

export async function composeSummary(s: Settings, date: string): Promise<{ text: string; stats: SummaryStats }> {
  const r = await getDayReport(s, date);
  const L: string[] = [`📊 *Daily Work Summary* — ${formatDay(date)}`, `_${s.companyName} · prepared by ${s.assistantName}_`, ""];
  if (!r.members.length) {
    L.push("No team members yet — add your team in the dashboard and I'll start collecting their updates.");
  } else {
    if (!r.workday && !r.submitted.length) L.push("🏖️ Day off — no check-ins were scheduled today.");
    else {
      L.push(`✅ Updates: *${r.submitted.length}/${r.members.length}*${r.blocked.length ? ` · 🔴 ${r.blocked.length} blocked` : ""}`);
    }
    for (const md of r.submitted) {
      const u = md.merged;
      if (!u) continue;
      L.push("", `${STATUS_EMOJI[u.status]} *${md.member.name}*${md.member.role ? ` · ${md.member.role}` : ""}`);
      if (u.completed !== "None") L.push(`• Done: ${trunc(u.completed, 300)}`);
      if (u.inProgress !== "None") L.push(`• Doing: ${trunc(u.inProgress, 300)}`);
      if (u.blockers !== "None") L.push(`• ⚠️ Blocker: ${trunc(u.blockers, 300)}`);
    }
    if (r.workday && r.missing.length) L.push("", `⏳ *No update from:* ${r.missing.map((x) => x.member.name).join(", ")}`);
  }
  if (r.doneToday.length || r.overdue.length || r.dueSoon.length) {
    L.push("", "📌 *Tasks*");
    if (r.doneToday.length) L.push(`• ✅ Completed: ${r.doneToday.map((t) => t.title).join(", ")}`);
    for (const t of r.overdue.slice(0, 5)) {
      L.push(`• 🔥 Overdue: ${t.title} — ${t.assigneeName ?? "unassigned"} (due ${formatDay(t.dueDate ?? date)})`);
    }
    for (const t of r.dueSoon.slice(0, 5)) {
      L.push(`• ⏰ Due ${t.dueDate === date ? "today" : "tomorrow"}: ${t.title} — ${t.assigneeName ?? "unassigned"}`);
    }
  }
  const notes = r.submitted
    .flatMap((md) => md.updates.filter((u) => u.assessment).map((u) => `${md.member.name}: ${u.assessment} (quality ${u.quality ?? "?"}/5)`))
    .join("\n");
  let insights = r.members.length ? await summaryInsights(s, L.join("\n"), notes) : [];
  if (!insights.length) insights = heuristicInsights(r);
  if (insights.length) L.push("", `🧠 *${s.assistantName}'s take*`, ...insights.map((x) => `• ${x}`));
  if (r.inbox.messages) {
    L.push(
      "",
      `📥 *${s.whatsappMode === "personal" ? "Your WhatsApp inbox" : `Messages to ${s.assistantName} from outside the team`}:* ${r.inbox.messages} message${r.inbox.messages > 1 ? "s" : ""} from ${r.inbox.contacts} contact${
        r.inbox.contacts > 1 ? "s" : ""
      }`,
    );
    for (const t of r.inbox.attention.slice(0, 6)) {
      L.push(`• ${t.urgency === "high" ? "🚨" : "💬"} ${t.name || `+${t.phone}`}: ${trunc(t.summary ?? t.lastPreview ?? "", 140)}`);
    }
  }
  const stats: SummaryStats = {
    members: r.members.length,
    submitted: r.submitted.length,
    blocked: r.blocked.length,
    missing: r.workday ? r.missing.map((x) => x.member.name) : [],
    tasksDone: r.doneToday.length,
    tasksOverdue: r.overdue.length,
    inbox: r.inbox.messages,
    needsAttention: r.inbox.attention.length,
  };
  return { text: L.join("\n"), stats };
}

export async function sendDailySummary(s: Settings, date: string, manual = false) {
  const { text, stats } = await composeSummary(s, date);
  const msg = await sendToOwner(s, text, "summary");
  const [row] = await db.insert(summaries).values({ date, content: text, stats, delivery: msg.delivery }).returning();
  if (!manual) {
    await db.update(checkins).set({ status: "missed" }).where(and(eq(checkins.date, date), eq(checkins.status, "pending")));
  }
  await logActivity("summary", `Daily summary ${manual ? "sent on request" : "sent"} — ${stats.submitted}/${stats.members} updates`);
  return row;
}

// ---------- Inbound message handling ----------

async function handleMember(s: Settings, member: Member, thread: Thread, text: string, history: ChatMessage[], now: ZonedNow) {
  const [ck, todayUpdates, prev, openTasks, team] = await Promise.all([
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
  });

  if (d.update) {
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
    await logActivity("update", `${member.name} sent an update — ${STATUS_EMOJI[d.update.status]} ${d.update.status}`);
  }
  for (const tu of d.taskUpdates) await setTaskStatus(s, tu.taskId, tu.status, tu.note, member.name);
  if (d.reply) await sendTo(thread, d.reply, "chat", { model: d.model, usedAI: d.usedAI, error: d.error, type: d.type });
  if (s.allowCoordination) {
    for (const c of d.coordinate.slice(0, 3)) {
      const target = teammates.find((x) => x.name === c.member);
      if (!target) continue;
      await sendToMember(target, c.message, "coordination");
      await logActivity("coordination", `Asked ${target.name} to help unblock ${member.name}`);
    }
  }
  if (d.notifyOwner && d.ownerNote) {
    await sendToOwner(s, `🔔 *${member.name}*: ${d.ownerNote}`, "alert");
    await logActivity("alert", `Alerted you about ${member.name}: ${trunc(d.ownerNote, 160)}`);
  }
}

async function executeOwnerAction(s: Settings, a: OwnerAction, today: string): Promise<string> {
  const team = await activeMembers();
  switch (a.type) {
    case "message_members": {
      const targets = resolveMembers(a.members, team);
      if (!targets.length) return `⚠️ I couldn't find ${a.members.join(", ")} on the team.`;
      const all = a.members.some((n) => /^(all|everyone|everybody|team|the team)$/i.test(n.trim()));
      await messageMembers(s, targets, a.text, all ? "broadcast" : "manual");
      return `✅ Sent to ${targets.map((t) => t.name).join(", ")}`;
    }
    case "request_update": {
      const targets = resolveMembers(a.members, team);
      if (!targets.length) return "⚠️ No matching team members to ask.";
      const n = await sendCheckins(s, { date: today, memberIds: targets.map((t) => t.id), force: true });
      return `✅ Asked ${n} member(s) for an update`;
    }
    case "create_task": {
      const [target] = resolveMembers([a.member], team);
      if (!target) return `⚠️ I couldn't find ${a.member} on the team.`;
      const task = await createTask(s, {
        title: a.title,
        description: a.description,
        assigneeId: target.id,
        dueDate: a.dueDate,
        priority: a.priority,
        createdBy: "owner",
      });
      return `✅ Task #${task.id} assigned to ${target.name}`;
    }
    case "update_task": {
      const t = await setTaskStatus(s, a.taskId, a.status, "Updated by the boss", ownerLabel(s));
      return t ? `✅ “${t.title}” → ${a.status.replace("_", " ")}` : `⚠️ Task #${a.taskId} not found`;
    }
    case "reply_contact": {
      const [t] = await db
        .select()
        .from(threads)
        .where(and(eq(threads.id, a.contactId), eq(threads.kind, "contact")))
        .limit(1);
      if (!t) return "⚠️ I couldn't find that contact.";
      await sendTo(t, a.text, "manual");
      await db.update(threads).set({ needsAttention: false }).where(eq(threads.id, t.id));
      await logActivity("message", `Replied to ${t.name || `+${t.phone}`} on your behalf`);
      return `✅ Replied to ${t.name || `+${t.phone}`}`;
    }
    case "message_number": {
      if (s.chittiNumber && samePhone(a.phone, s.chittiNumber)) return "⚠️ That's my own number.";
      const member = team.find((x) => samePhone(x.phone, a.phone));
      let thread: Thread;
      if (member) thread = await memberThread(member);
      else if (s.ownerPhone && samePhone(a.phone, s.ownerPhone)) thread = await ownerThread(s);
      else {
        const [existing] = await db.select().from(threads).where(eq(threads.jid, jidFor(a.phone))).limit(1);
        thread = existing ?? (await upsertThread({ jid: jidFor(a.phone), phone: a.phone, name: a.name, kind: "contact" }));
      }
      const msg = await sendTo(thread, a.text, "relay");
      const who = member?.name || thread.name || `+${a.phone}`;
      await logActivity("message", `Messaged ${who} on your behalf`);
      return msg.delivery === "sent" || msg.delivery === "dashboard" ? `✅ Sent to ${who}` : `⚠️ Couldn't deliver to ${who} (${msg.delivery})`;
    }
    case "add_member": {
      const v = validateMember({ name: a.name, phone: a.phone, role: a.role }, false, s.timezone);
      if ("error" in v) return `⚠️ ${v.error}`;
      const phone = v.data.phone ?? "";
      if (s.ownerPhone && samePhone(phone, s.ownerPhone)) return "⚠️ That's your own number — it's already the owner line.";
      if (s.chittiNumber && samePhone(phone, s.chittiNumber)) return `⚠️ That's ${s.assistantName}'s own number.`;
      try {
        const [member] = await db
          .insert(members)
          .values({ name: v.data.name ?? "", phone, role: v.data.role ?? "", responsibilities: "", active: true })
          .returning();
        let introNote = "";
        if (s.autoIntroduce && s.whatsappMode === "dedicated") {
          const r = await introduceMembers(s, [member.id]);
          introNote = r.sent ? ` I've introduced myself to ${member.name} 👋` : "";
        }
        await logActivity("team", `${member.name} added to the team from WhatsApp`);
        return `✅ ${member.name} is on the team (${member.role || "no role set"}) — they'll get daily check-ins.${introNote}`;
      } catch (err) {
        if (isUniqueViolation(err)) return "⚠️ That number is already on the team.";
        throw err;
      }
    }
    case "send_summary": {
      await sendDailySummary(s, today, true);
      return "✅ Summary sent";
    }
    default:
      return "";
  }
}

async function handleOwner(s: Settings, thread: Thread, text: string, history: ChatMessage[], now: ZonedNow) {
  const [report, contacts, last] = await Promise.all([
    getDayReport(s, now.date),
    db
      .select({
        id: threads.id,
        name: threads.name,
        phone: threads.phone,
        summary: threads.summary,
        needsAttention: threads.needsAttention,
        lastPreview: threads.lastPreview,
      })
      .from(threads)
      .where(and(eq(threads.kind, "contact"), gte(threads.lastMessageAt, new Date(Date.now() - 48 * 3600_000))))
      .orderBy(desc(threads.lastMessageAt))
      .limit(15),
    db.select({ content: summaries.content }).from(summaries).orderBy(desc(summaries.id)).limit(1),
  ]);
  const d = await ownerBrain({
    s,
    text,
    history,
    today: now.date,
    time: now.time,
    report,
    statusText: teamStatusText(s, report),
    contacts,
    lastSummary: last[0]?.content ?? null,
  });
  const results: string[] = [];
  for (const a of d.actions.slice(0, 8)) {
    try {
      results.push(await executeOwnerAction(s, a, now.date));
    } catch (err) {
      results.push(`⚠️ Couldn't complete “${a.type}”: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const failures = results.filter((r) => r.startsWith("⚠️"));
  const onlySummary = d.actions.length > 0 && d.actions.every((a) => a.type === "send_summary");
  let reply = d.reply;
  if (!reply && !onlySummary) reply = results.join("\n") || "👍";
  else if (failures.length) reply = `${reply}\n\n${failures.join("\n")}`.trim();
  if (reply) await sendTo(thread, reply, "chat", { model: d.model, usedAI: d.usedAI, error: d.error });
}

async function handleContact(s: Settings, thread: Thread, text: string, history: ChatMessage[]) {
  const recently = !!thread.lastAutoReplyAt && Date.now() - new Date(thread.lastAutoReplyAt).getTime() < 6 * 3600_000;
  const d = await contactBrain({ s, name: thread.name, phone: thread.phone, text, history, autoRepliedRecently: recently });
  await db
    .update(threads)
    .set({ category: d.category, urgency: d.urgency, summary: d.summary, needsAttention: d.needsOwner && d.category !== "spam" })
    .where(eq(threads.id, thread.id));
  const canReply = (s.inboxMode === "acknowledge" || s.inboxMode === "smart") && !!d.reply && d.category !== "spam" && !recently;
  if (canReply) {
    await sendTo(thread, d.reply, "auto_reply", { model: d.model, usedAI: d.usedAI, error: d.error });
    await db.update(threads).set({ lastAutoReplyAt: new Date() }).where(eq(threads.id, thread.id));
  }
  if (s.alertUrgent && d.urgency === "high" && d.needsOwner && d.category !== "spam") {
    await sendToOwner(s, `🚨 *Urgent message from ${thread.name || `+${thread.phone}`}*\n“${trunc(text, 300)}”\n\n${d.summary}`, "alert");
  }
  await logActivity("inbox", `${thread.name || `+${thread.phone}`}: ${trunc(d.summary, 140)}${canReply ? " — auto-replied" : ""}`);
}

const normalizeText = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0980-\u09ff\u0600-\u06ff\u0e00-\u0e7f]+/g, " ").trim();

/**
 * True when this outgoing-seen message is just WhatsApp echoing back something Chitti already sent
 * (matched loosely: WhatsApp can reflow/markdown-strip the text). Critical in Option B, where the
 * owner's self-chat is the command channel and an echo must never be read as a new command.
 */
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

/** The boss's own outgoing messages (fromMe): Chitti's echoes, manual replies, or self-chat commands. */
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
    // "Message yourself" chat on the boss's own number → a command for Chitti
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
  opts: { simulated?: boolean; asOwner?: boolean } = {},
): Promise<{ status: string; threadId?: number }> {
  const s = await getSettings();
  if (m.messageId) {
    const dup = await db.select({ id: messages.id }).from(messages).where(eq(messages.externalId, m.messageId)).limit(1);
    if (dup.length) return { status: "duplicate" };
  }
  const text = (m.text || (m.mediaType ? `[${m.mediaType}]` : "")).trim().slice(0, 4000);
  // Option A: learn Chitti's own number from the webhook's "sender" field.
  const instanceNumber = m.instanceJid ? jidNumber(m.instanceJid) : "";
  if (instanceNumber.length >= 10 && instanceNumber !== s.chittiNumber && s.whatsappMode === "dedicated") {
    await db.update(settings).set({ chittiNumber: instanceNumber }).where(eq(settings.id, 1));
  }
  if (m.fromMe) return handleOwnMessage(s, m, text);

  const now = zonedNow(s.timezone);
  const isOwner = opts.asOwner || (digits(s.ownerPhone).length > 0 && samePhone(m.phone, s.ownerPhone));
  const team = isOwner ? [] : await activeMembers();
  const member = team.find((x) => samePhone(x.phone, m.phone));
  const kind = isOwner ? "owner" : member ? "member" : "contact";
  if (kind === "contact" && s.inboxMode === "off") return { status: "ignored" };
  if (member && m.phone.length >= 10 && digits(member.phone) !== m.phone) {
    await db.update(members).set({ phone: m.phone }).where(eq(members.id, member.id)).catch(() => undefined);
  }

  const thread =
    kind === "owner"
      ? await ownerThread(s)
      : await upsertThread({ jid: m.replyTo, phone: m.phone, name: member?.name ?? m.name, kind, memberId: member?.id ?? null });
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

  const live = !opts.simulated && !thread.jid.endsWith("@local");
  if (live && kind !== "contact") {
    if (m.messageId) void markRead(m.remoteJid, m.messageId);
    void sendTyping(thread.jid);
  }

  if (m.mediaType && !m.text) {
    if (kind !== "contact") await sendTo(thread, "I can only read text messages for now 🙏 Could you type it out for me?", "chat");
    else await handleContact(s, thread, text, history);
    return { status: "media", threadId: thread.id };
  }

  if (kind === "owner") await handleOwner(s, thread, m.forwarded ? `[Forwarded] ${text}` : text, history, now);
  else if (kind === "member" && member) await handleMember(s, member, thread, text, history, now);
  else await handleContact(s, thread, text, history);
  return { status: "handled", threadId: thread.id };
}
