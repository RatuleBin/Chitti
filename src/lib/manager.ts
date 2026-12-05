import { and, asc, desc, eq, isNull, lte, lt, ne } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import {
  checkins,
  clients,
  followups,
  kudos,
  members,
  messages,
  settings,
  tasks,
  threads,
  updates,
  type Followup,
  type Member,
  type Priority,
  type Settings,
  type TaskStatus,
  type Thread,
} from "@/db/schema";
import { DEFAULT_CHECKIN, fillTemplate } from "./constants";
import {
  activeClients,
  activeMembers,
  clientThread,
  digits,
  firstName,
  isMemberOnLeave,
  isUniqueViolation,
  jidFor,
  logActivity,
  ownerThread,
  preview,
  samePhone,
  sendTo,
  sendToClient,
  sendToMember,
  sendToOwner,
  upsertThread,
} from "./data";
import { jidNumber, markRead, sendTyping, type ParsedWhatsAppMessage } from "./evolution";
import { polishGrammarOffline, polishHumanMessage, sanitizeHumanText } from "./humanize";
import { getSettings, ownerLabel } from "./settings";
import { addDays, formatDay, nextRepeatDate, parseHHMM, zonedNow, type RepeatKind, type ZonedNow } from "./time";

const trunc = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}...` : t);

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

export async function sendCheckins(s: Settings, opts: { date: string; memberIds?: number[]; force?: boolean }) {
  const team = (await activeMembers()).filter((m) => {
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
    sent += 1;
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

export async function sendReminders(s: Settings, date: string) {
  const rows = await db
    .select({ c: checkins, m: members })
    .from(checkins)
    .innerJoin(members, eq(members.id, checkins.memberId))
    .where(and(eq(checkins.date, date), eq(checkins.status, "pending"), isNull(checkins.remindedAt), eq(members.active, true)));
  const make = REMINDERS[s.managerStyle] ?? REMINDERS.balanced;
  let count = 0;
  const remindedNames: string[] = [];
  for (const { c, m } of rows) {
    if (isMemberOnLeave(m, date)) continue;
    await sendToMember(m, make(firstName(m.name)), "reminder");
    await db.update(checkins).set({ remindedAt: new Date() }).where(eq(checkins.id, c.id));
    count += 1;
    remindedNames.push(m.name);
  }
  if (count) await logActivity("reminder", `Followed up with ${remindedNames.join(", ")} for today's update`);
  return count;
}

// ---------- Scheduled followups & reminders ----------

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
    if (await deliverFollowup(s, f)) sent += 1;
  }
  if (sent) await logActivity("followup", `Delivered ${sent} scheduled followup${sent > 1 ? "s" : ""}`);
  return sent;
}

/**
 * Sends one followup on whatever channel it was created for, then marks it sent.
 * Shared by the scheduler and the "Send now" button.
 */
export async function deliverFollowup(s: Settings, f: Followup): Promise<boolean> {
  if (f.targetType === "owner") {
    await sendToOwner(
      s,
      sanitizeHumanText(
        `Hi${s.ownerName ? ` ${firstName(s.ownerName)}` : ""}, quick reminder you asked me to keep track of: ${f.note}`,
      ),
      "followup",
    );
  } else if (f.targetType === "member" && f.memberId) {
    const [m] = await db.select().from(members).where(eq(members.id, f.memberId)).limit(1);
    if (m && m.active) {
      const polished = await polishHumanMessage(s, `Just following up on this: ${f.note}`, {
        recipientName: m.name,
        recipientRole: "member",
      });
      await sendToMember(m, polished.text, "followup", { polished: polished.changed });
    }
  } else if (f.targetType === "client" && f.clientId) {
    const [c] = await db.select().from(clients).where(eq(clients.id, f.clientId)).limit(1);
    if (c && c.active) {
      const polished = await polishHumanMessage(s, f.note, {
        recipientName: c.name,
        recipientRole: "client",
        addSenderContext: true,
      });
      await sendToClient(c, polished.text, "followup", { polished: polished.changed });
    }
  } else if (f.phone) {
    const [existing] = await db.select().from(threads).where(eq(threads.jid, jidFor(f.phone))).limit(1);
    const thread =
      existing ?? (await upsertThread({ jid: jidFor(f.phone), phone: f.phone, name: f.name, kind: "contact" }));
    const polished = await polishHumanMessage(s, f.note, {
      recipientName: f.name || undefined,
      recipientRole: "contact",
      addSenderContext: true,
    });
    await sendTo(thread, polished.text, "followup", { polished: polished.changed });
  }

  await db.update(followups).set({ status: "sent", sentAt: new Date() }).where(eq(followups.id, f.id));
  return true;
}

// ---------- Tasks & messages ----------

export async function createTask(
  s: Settings,
  input: {
    title: string;
    description?: string;
    assigneeId: number | null;
    clientId?: number | null;
    projectId?: number | null;
    milestoneId?: number | null;
    dueDate: string | null;
    priority: Priority;
    createdBy?: string;
    repeatKind?: RepeatKind;
  },
  notify = true,
) {
  await ensureDb();
  const cleanTitle =
    sanitizeHumanText(polishGrammarOffline(input.title)).replace(/[.]+$/, "").slice(0, 200) ||
    input.title.trim().slice(0, 200);
  const cleanDesc = input.description?.trim() ? polishGrammarOffline(input.description).slice(0, 2000) : "";
  const [task] = await db
    .insert(tasks)
    .values({
      title: cleanTitle,
      description: cleanDesc,
      assigneeId: input.assigneeId,
      clientId: input.clientId ?? null,
      projectId: input.projectId ?? null,
      milestoneId: input.milestoneId ?? null,
      dueDate: input.dueDate,
      priority: input.priority,
      createdBy: input.createdBy ?? "owner",
      repeatKind: input.repeatKind ?? "none",
    })
    .returning();
  const [assignee] = input.assigneeId
    ? await db.select().from(members).where(eq(members.id, input.assigneeId)).limit(1)
    : [];
  if (assignee && notify) {
    const parts = [`Hi ${firstName(assignee.name)}, ${ownerLabel(s)} assigned a new task to you: ${task.title}.`];
    if (task.description) parts.push(task.description);
    if (task.dueDate) parts.push(`Target date is ${formatDay(task.dueDate)}.`);
    if (task.priority === "high" || task.priority === "urgent") parts.push(`This one is ${task.priority} priority.`);
    parts.push("Let me know as you make progress or if anything gets in your way.");
    await sendToMember(assignee, sanitizeHumanText(parts.join(" ")), "task");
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

  // A repeating deliverable books its next slot the moment it is ticked off. Reopening and
  // re-completing the same task must not book the same slot twice.
  if (status === "done" && t.repeatKind !== "none" && t.dueDate) {
    const nextDue = nextRepeatDate(t.dueDate, t.repeatKind as RepeatKind, today);
    const [alreadyBooked] = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.title, t.title),
          eq(tasks.repeatKind, t.repeatKind),
          eq(tasks.dueDate, nextDue),
          ne(tasks.status, "done"),
        ),
      )
      .limit(1);
    if (alreadyBooked) return u;
    await db.insert(tasks).values({
      title: t.title,
      description: t.description,
      assigneeId: t.assigneeId,
      clientId: t.clientId,
      projectId: t.projectId,
      milestoneId: t.milestoneId,
      dueDate: nextDue,
      priority: t.priority,
      status: "todo",
      createdBy: t.createdBy,
      repeatKind: t.repeatKind,
    });
    await logActivity("task", `"${t.title}" repeats — next one due ${formatDay(nextDue)}`);
  }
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
    });
  }
  await logActivity(
    "message",
    `${kind === "broadcast" ? "Broadcast" : "Message"} sent to ${targets.map((t) => t.name).join(", ")}`,
  );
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
    .values({ memberId: member.id, fromName: sender, reason: cleanReason, sharedInTeam: shareWithTeam })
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

// ---------- Inbound WhatsApp ----------

async function findEchoMessageId(threadId: number, text: string) {
  const clean = sanitizeHumanText(text).trim();
  if (!clean) return null;
  const rows = await db
    .select({ id: messages.id, content: messages.content })
    .from(messages)
    .where(and(eq(messages.threadId, threadId), eq(messages.direction, "out")))
    .orderBy(desc(messages.id))
    .limit(6);
  const hit = rows.find((r) => r.content.trim() === clean || r.content.includes(clean) || clean.includes(r.content.trim()));
  return hit?.id ?? null;
}

/** Marks an already-logged outbound message as delivered when WhatsApp echoes it back. */
async function handleOwnMessage(s: Settings, m: ParsedWhatsAppMessage, text: string) {
  const [thread] = await db.select().from(threads).where(eq(threads.jid, m.replyTo)).limit(1);
  if (!thread) return { status: "ignored" };
  const id = await findEchoMessageId(thread.id, text);
  if (id) {
    await db
      .update(messages)
      .set({ delivery: "sent", externalId: m.messageId ?? null })
      .where(eq(messages.id, id));
    return { status: "echo", threadId: thread.id };
  }
  const [msg] = await db
    .insert(messages)
    .values({ threadId: thread.id, direction: "out", kind: "manual", content: text, delivery: "sent" })
    .returning();
  await db.update(threads).set({ lastMessageAt: new Date(), lastPreview: preview(text) }).where(eq(threads.id, thread.id));
  await logActivity("message", `You messaged ${thread.name || `+${thread.phone}`} from WhatsApp`);
  return { status: "sent", threadId: msg.threadId };
}

const globalForReplies = globalThis as unknown as {
  __chittiAutoReplies?: Map<number, number>;
};

/** At most one chat reply per teammate per few minutes, so a burst of messages is not answered twice. */
const AUTO_REPLY_GAP_MS = 4 * 60_000;

/** How Chitti answers a teammate itself: short, warm, no AI, and it never invents facts. */
function teammateReplyText(s: Settings, name: string, incoming: string): string {
  const first = name.trim().split(/\s+/)[0] || name;
  // Short names read more like a person: "Ratul" rather than "Ratul Bin".
  const owner = s.ownerName.trim() ? s.ownerName.trim().split(/\s+/)[0] : ownerLabel(s);
  const asked = /\?\s*$/.test(incoming) || /^(can|could|would|will|are|is|do|does|did|have|has|when|where|what|who|why|how|should|may)\b/i.test(incoming);
  if (asked) {
    return [
      `Good question ${first}. Let me check that with ${owner} and come back to you.`,
      `Let me confirm that with ${owner} and get back to you, ${first}.`,
      `I will check with ${owner} on that and reply here, ${first}.`,
    ][incoming.length % 3];
  }
  return [
    `Thanks ${first}, noted. I will keep ${owner} posted.`,
    `Got it ${first}, thanks for the update. I will pass this on.`,
    `Noted ${first}. Thanks for keeping me in the loop.`,
  ][incoming.length % 3];
}

/**
 * Inbound WhatsApp handling without any AI: store the message, keep the inbox tidy,
 * turn a teammate's daily reply into an update on the board, and answer them briefly.
 */
export async function processInbound(
  m: ParsedWhatsAppMessage,
  opts: { simulated?: boolean; asOwner?: boolean; clientId?: number; silent?: boolean; allowReply?: boolean } = {},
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
  // Include inactive members too: someone on leave still texts, and their reply belongs in their thread.
  const [team, clientList] = isOwner ? [[], []] : await Promise.all([db.select().from(members), activeClients()]);
  const member = team.find((x) => samePhone(x.phone, m.phone));
  const client =
    !isOwner && !member
      ? (opts.clientId ? clientList.find((c) => c.id === opts.clientId) : undefined) ??
        clientList.find((c) => c.phone && samePhone(c.phone, m.phone))
      : undefined;
  const kind = isOwner ? "owner" : member ? "member" : client ? "client" : "contact";
  if (kind === "contact" && s.inboxMode === "off") return { status: "ignored" };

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
    .set({
      lastMessageAt: new Date(),
      lastPreview: preview(text),
      unread: thread.unread + 1,
      needsAttention: kind !== "owner",
    })
    .where(eq(threads.id, thread.id));
  if (member) await db.update(members).set({ lastMessageAt: new Date() }).where(eq(members.id, member.id));
  if (client) await db.update(clients).set({ lastContactAt: new Date() }).where(eq(clients.id, client.id));

  // Pulled-in history is filed silently: no typing indicator or read receipt for old messages.
  const live = !opts.simulated && !opts.silent && !thread.jid.endsWith("@local");
  if (live && kind !== "contact") {
    if (m.messageId) void markRead(m.remoteJid, m.messageId);
    void sendTyping(thread.jid);
  }

  // A teammate replying to today's check-in becomes their update for the day.
  if (member && text && !opts.simulated) {
    const [ck] = await db
      .select()
      .from(checkins)
      .where(and(eq(checkins.memberId, member.id), eq(checkins.date, now.date)))
      .limit(1);
    const [existing] = await db
      .select({ id: updates.id })
      .from(updates)
      .where(and(eq(updates.memberId, member.id), eq(updates.date, now.date)))
      .limit(1);
    if (ck && !existing) {
      await db.insert(updates).values({
        memberId: member.id,
        date: now.date,
        completed: "None",
        inProgress: trunc(text, 600),
        blockers: "None",
        status: "On Track",
        assessment: "Shared on WhatsApp",
        rawMessage: text,
      });
      await db
        .insert(checkins)
        .values({ memberId: member.id, date: now.date, respondedAt: new Date(), status: "responded" })
        .onConflictDoUpdate({
          target: [checkins.memberId, checkins.date],
          set: { respondedAt: new Date(), status: "responded" },
        });
      await logActivity("update", `${member.name} shared their daily update on WhatsApp`);
    }
  }

  // Chitti is the one talking to the team, so answer a teammate instead of leaving them on read.
  const canReply = !opts.simulated && s.memberAutoReply && (!opts.silent || opts.allowReply === true);
  if (member && text && canReply) {
    const seen = globalForReplies.__chittiAutoReplies ?? new Map<number, number>();
    globalForReplies.__chittiAutoReplies = seen;
    const previous = seen.get(member.id) ?? 0;
    if (Date.now() - previous > AUTO_REPLY_GAP_MS) {
      seen.set(member.id, Date.now());
      try {
        await sendToMember(member, teammateReplyText(s, member.name, text), "auto_reply");
      } catch (err) {
        console.error("[chitti] teammate auto reply failed:", err instanceof Error ? err.message : err);
      }
    }
  }

  return { status: "received", threadId: thread.id };
}
