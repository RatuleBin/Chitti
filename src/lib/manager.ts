import { and, asc, desc, eq, inArray, isNull, lte, lt, ne, or, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import {
  checkins,
  clients,
  followups,
  kudos,
  members,
  messages,
  projects,
  settings,
  tasks,
  taskAssignees,
  threads,
  updates,
  type Followup,
  type Member,
  type Priority,
  type Settings,
  type TaskResource,
  type TaskStatus,
} from "@/db/schema";
import { DEFAULT_CHECKIN, fillTemplate } from "./constants";
import {
  activeClients,
  activeMembers,
  clientThread,
  digits,
  firstName,
  foldMemberThreads,
  isMemberOnLeave,
  isDelivered,
  isUniqueViolation,
  jidFor,
  logActivity,
  memberThread,
  ownerThread,
  preview,
  samePhone,
  sendTo,
  sendToClient,
  sendToMember,
  sendToOwner,
  assigneesByTask,
  memberTaskCondition,
  setTaskAssignees,
  upsertThread,
} from "./data";
import { jidNumber, markRead, sendTyping, type ParsedWhatsAppMessage } from "./evolution";
import { polishGrammarOffline, polishHumanMessage, sanitizeHumanText } from "./humanize";
import { createMemory, forgetMemories, memoryRecallText } from "./memory";
import { getSettings, ownerLabel } from "./settings";
import { getDayReport, type TaskWithAssignee } from "./data";
import { readProgress } from "./progress";
import { summarizeMoney } from "./money";
import { addDays, formatDay, nextRepeatDate, parseHHMM, zonedNow, type RepeatKind, type ZonedNow } from "./time";
import { ensurePortalToken } from "./portal";
import { portalUrl, publicBaseUrl, splitOnUrls } from "./url";
import { definitionOfDone, readAsText, readReport, reviewTask } from "./brain";
import { chatDigest, resolveChatNotesForTask } from "./chat-brain";
import { parseOwnerCommand } from "./owner-commands";
import { andList, linkLines, paragraphs } from "./message-layout";
import { normalizePhone, phoneError } from "./phone";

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
    // Shared tasks count too: a designer on a developer's task is asked about it like her own.
    db
      .select()
      .from(tasks)
      .where(and(await memberTaskCondition(m.id), ne(tasks.status, "done")))
      .orderBy(asc(tasks.dueDate))
      .limit(5),
    db
      .select()
      .from(updates)
      .where(and(eq(updates.memberId, m.id), lt(updates.date, date)))
      .orderBy(desc(updates.date), desc(updates.id))
      .limit(1),
  ]);
  const soon = addDays(date, 1);
  // What they said last time, then what is due, each as its own group under the questions.
  const due = open
    .filter((x) => x.dueDate && x.dueDate <= soon)
    .map((t) => {
      const label = t.dueDate! < date ? "Overdue task" : t.dueDate === date ? "Due today" : "Due tomorrow";
      return `*${label}:* ${t.title}`;
    });
  const last = prev[0] && prev[0].inProgress !== "None" ? `Last time you said you were working on: ${trunc(prev[0].inProgress, 140)}` : "";
  return sanitizeHumanText([text, last, due.join("\n")].filter(Boolean).join("\n\n"));
}

export type SendReport = { sent: number; delivered: number; reason?: string };

export async function sendCheckins(
  s: Settings,
  opts: { date: string; memberIds?: number[]; force?: boolean },
): Promise<SendReport> {
  const team = (await activeMembers()).filter((m) => {
    if (opts.memberIds && !opts.memberIds.includes(m.id)) return false;
    if (!opts.force && isMemberOnLeave(m, opts.date)) return false;
    return true;
  });
  let sent = 0;
  let delivered = 0;
  let failure = "";
  for (const m of team) {
    const [c] = await db
      .select()
      .from(checkins)
      .where(and(eq(checkins.memberId, m.id), eq(checkins.date, opts.date)))
      .limit(1);
    if (!opts.force && (c?.sentAt || c?.status === "responded")) continue;
    const prompt = await checkinText(s, m, opts.date);
    const message = await sendToMember(m, prompt, "checkin");
    sent += 1;
    // Only record the ask when it actually left: a row here tells the board someone was
    // asked, and it must never say that about a message that was never delivered.
    if (!isDelivered(message.delivery)) {
      failure = message.meta?.deliveryError || "WhatsApp is not connected.";
      continue;
    }
    delivered += 1;
    await db
      .insert(checkins)
      .values({ memberId: m.id, date: opts.date, sentAt: new Date(), status: c?.status ?? "pending" })
      .onConflictDoUpdate({ target: [checkins.memberId, checkins.date], set: { sentAt: new Date() } });
  }
  if (delivered) await logActivity("checkin", `Checked in with ${delivered} team member${delivered > 1 ? "s" : ""} for today's update`);
  return { sent, delivered, reason: delivered === 0 && sent > 0 ? failure : undefined };
}

const REMINDERS: Record<string, (n: string) => string> = {
  supportive: (n) =>
    `Hi ${n} 👋, I have not seen your update yet today.\n\nWhenever you have a free moment:\n1. What did you finish?\n2. What are you working on?\n3. Anything in your way?`,
  balanced: (n) =>
    `Hi ${n} 👋, a quick reminder about today's update.\n\n1. What did you complete?\n2. What are you focusing on?\n3. Anything blocking you?`,
  strict: (n) =>
    `Hi ${n}, I still need your update for today.\n\nPlease send:\n1. What you completed\n2. Today's plan\n3. Any blockers\n\nAs soon as you can ✓`,
};

export async function sendReminders(s: Settings, date: string): Promise<SendReport> {
  const rows = await db
    .select({ c: checkins, m: members })
    .from(checkins)
    .innerJoin(members, eq(members.id, checkins.memberId))
    .where(and(eq(checkins.date, date), eq(checkins.status, "pending"), isNull(checkins.remindedAt), eq(members.active, true)));
  const make = REMINDERS[s.managerStyle] ?? REMINDERS.balanced;
  let sent = 0;
  let delivered = 0;
  let reason: string | undefined;
  const remindedNames: string[] = [];
  for (const { c, m } of rows) {
    if (isMemberOnLeave(m, date)) continue;
    const message = await sendToMember(m, make(firstName(m.name)), "reminder");
    sent += 1;
    if (!isDelivered(message.delivery)) {
      reason = message.meta?.deliveryError || "WhatsApp is not connected.";
      continue;
    }
    await db.update(checkins).set({ remindedAt: new Date() }).where(eq(checkins.id, c.id));
    delivered += 1;
    remindedNames.push(m.name);
  }
  if (delivered) await logActivity("reminder", `Followed up with ${remindedNames.join(", ")} for today's update`);
  return { sent, delivered, reason };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The end of day wrap-up for the owner: what got done, what is still open, who has not
 * reported, and what is coming tomorrow. Short lines, real numbers, no filler.
 */
export async function sendDailySummary(s: Settings, today: string) {
  return sendToOwner(s, await summarizeDay(s, today), "summary");
}

/** The day in short, for the owner: finished, open, updates, money, what is due tomorrow. */
export async function summarizeDay(s: Settings, today: string): Promise<string> {
  const report = await getDayReport(s, today);
  const tomorrow = addDays(today, 1);
  const lines: string[] = [];
  const hi = s.ownerName.trim() ? ` ${firstName(s.ownerName)}` : "";

  const done = report.doneToday.length;
  const open = report.openTasks.length;
  const overdue = report.overdue.length;
  const tomorrowDue = report.openTasks.filter((t) => t.dueDate === tomorrow).length;

  // The numbers, one per line with no full stops: a list to glance at, not a paragraph to read.
  lines.push(`Hi${hi}, here is the day in short.`, "");
  lines.push(`Finished today: ${done > 0 ? plural(done, "task") : "nothing"}`);
  if (open > 0) {
    lines.push(`Still open: ${open}, ${overdue > 0 ? `${overdue === 1 ? "one is" : `${overdue} are`} already behind` : "nothing behind"}`);
  }
  const reporters = report.members.filter((m) => !m.onLeave);
  if (reporters.length > 0) {
    const waiting = reporters.filter((m) => !m.merged).map((m) => firstName(m.member.name));
    lines.push(
      waiting.length === 0
        ? `Updates: all ${reporters.length} in`
        : `Updates: ${reporters.length - waiting.length} of ${reporters.length} in, waiting on ${andList(waiting.slice(0, 4))}${waiting.length > 4 ? " and others" : ""}`,
    );
  }
  const money = summarizeMoney(await activeClients(), today);
  if (money.openInvoices > 0) {
    const cash = (n: number) => `${money.symbol}${n.toLocaleString("en-US")}`;
    if (money.overdueInvoices > 0) {
      // Only the overdue share is "past due"; the rest of what is owed is merely waiting.
      const late = money.overdueAmount > 0 ? `${cash(money.overdueAmount)} on ${plural(money.overdueInvoices, "invoice")}` : plural(money.overdueInvoices, "invoice");
      const waiting = money.openInvoiced - money.overdueAmount;
      lines.push(`Money: ${late} past due, worth chasing${waiting > 0 ? `, and ${cash(waiting)} more waiting on payment` : ""}`);
    } else {
      lines.push(`Money: ${money.openInvoiced > 0 ? cash(money.openInvoiced) : plural(money.openInvoices, "invoice")} waiting on payment`);
    }
  }
  if (tomorrowDue > 0) lines.push(`Due tomorrow: ${plural(tomorrowDue, "task")}`);
  if (report.pendingFollowups.length > 0) {
    lines.push(`Followups waiting on you: ${report.pendingFollowups.length}`);
  }
  // The numbers above say what happened; the read says what a senior would do about it.
  const read = readAsText(readReport(report, await activeClients(), s.workdays, (at) => zonedNow(s.timezone, at instanceof Date ? at : new Date(at)).date));
  if (read) lines.push("", read);
  lines.push("", "Reply here if you want me to chase anyone.");

  return sanitizeHumanText(lines.join("\n"));
}

// ---------- The owner's WhatsApp commands ----------
//
// Everything the welcome message promises works here, with no model call: the sentence is read
// by `parseOwnerCommand` and carried out with the same functions the dashboard uses.

/** The teammate the owner named, by first name ("Piash", "piash") or full name. */
export async function findMemberByName(name: string): Promise<{ member: Member | null; ambiguous: Member[] }> {
  const wanted = name.toLowerCase().replace(/[.,!]+$/, "");
  const team = await activeMembers();
  const first = team.filter((m) => firstName(m.name).toLowerCase() === wanted || m.name.toLowerCase() === wanted);
  if (first.length) return { member: first.length === 1 ? first[0] : null, ambiguous: first };
  const partial = team.filter((m) => m.name.toLowerCase().split(/\s+/).some((part) => part.startsWith(wanted)));
  return { member: partial.length === 1 ? partial[0] : null, ambiguous: partial };
}

/** The task the owner named in "review …": by number, or the open task whose title matches best. */
export async function findTaskForReview(query: string): Promise<TaskWithAssignee | null> {
  const q = query.trim();
  if (!q) return null;
  if (/^\d+$/.test(q)) {
    const [byId] = await db
      .select({ task: tasks, assigneeName: members.name })
      .from(tasks)
      .leftJoin(members, eq(members.id, tasks.assigneeId))
      .where(eq(tasks.id, Number(q)))
      .limit(1);
    return byId ? { ...byId.task, assigneeName: byId.assigneeName, assignees: [] } : null;
  }
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  const open = await db
    .select({ task: tasks, assigneeName: members.name })
    .from(tasks)
    .leftJoin(members, eq(members.id, tasks.assigneeId))
    .where(ne(tasks.status, "done"));
  let best: { score: number; row: (typeof open)[number] } | null = null;
  for (const row of open) {
    const title = row.task.title.toLowerCase();
    const score = words.filter((w) => title.includes(w)).length + (title === q.toLowerCase() ? 5 : 0);
    if (score > 0 && (!best || score > best.score)) best = { score, row };
  }
  return best ? { ...best.row.task, assigneeName: best.row.assigneeName, assignees: [] } : null;
}

function ownerHelpText(example: string): string {
  const team = example || "a teammate";
  return [
    "Here is what I can do when you message me:",
    "",
    "How is the team doing: today in short",
    "Who has not updated yet: the teammates still quiet today",
    `Tell ${team} to call me, or tell everyone the meeting moved to 4: I pass it on`,
    `Assign ${team} to fix the login bug by Friday: it goes on the board and ${team} is told, or name two or three people to share it`,
    "Polish, then your rough draft: I clean up the grammar and send it back here",
    "Remind me to call the client on Friday at 5pm: a reminder for you",
    "Send 8801712345678 your message: a text to any number",
    "Ask the team for updates, or remind the team: a nudge to whoever has not replied",
    "What should I watch: my read on today, the way I would raise it in a stand up",
    "Who is blocked, what is due today, who owes money, what changed today: the board in your words",
    "Teach me anything I miss: teach: what is our burn rate => about $42k a month — I keep it and answer it next time",
    "What did the team say: today's team chat as I remember it, blockers and questions first",
    "Review <task>: what done means for that work, and what worries me about it",
    "Remember that Acme prefers email, or remember we decided to hold the launch: I keep it in mind and use it when you ask",
    "What do you remember, or what do you remember about Acme: what I am keeping in mind",
    "Forget Acme prefers email: I let it go",
  ].join("\n");
}

/** What Chitti thinks of one task: the kind of work it is, what done means, and what worries it. Shared by WhatsApp and Gonok. */
export async function taskReviewText(s: Settings, task: TaskWithAssignee, today: string): Promise<string> {
  const [last] = task.assigneeId
    ? await db.select().from(updates).where(eq(updates.memberId, task.assigneeId)).orderBy(desc(updates.date), desc(updates.id)).limit(1)
    : [];
  const review = reviewTask({
    title: task.title,
    description: task.description,
    status: task.status,
    dueDate: task.dueDate,
    today,
    workdays: s.workdays,
    assigneeName: task.assigneeName,
    lastUpdate: last ? { text: last.rawMessage, date: last.date, status: last.status } : null,
  });
  const labels = review.disciplineLabels.slice(0, 3).map((l) => l.toLowerCase());
  const kind = labels.length
    ? labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}${review.disciplineLabels.length > 3 ? ", among others" : ""}`
    : "";
  const lines = [`"${task.title}"${kind ? `, ${kind}` : ""}`];
  if (review.checks.length) lines.push("", "Before it is done", ...review.checks.map((c) => `${c[0].toUpperCase()}${c.slice(1)}.`));
  lines.push("", review.risks.length ? "What worries me" : "Nothing worries me about this one.");
  for (const r of review.risks) lines.push(r.text);
  return lines.join("\n");
}

/** Reads the owner's message, carries it out, and returns what Chitti answers. */
export async function runOwnerCommand(s: Settings, text: string, today: string): Promise<string> {
  const reply = sanitizeHumanText;
  const cmd = parseOwnerCommand(text, today);
  const example = firstName((await activeMembers())[0]?.name ?? "Teammate");

  switch (cmd.type) {
    case "status":
      return reply(await summarizeDay(s, today));

    case "missing": {
      const report = await getDayReport(s, today);
      if (report.missing.length === 0) return reply("Everyone has sent their update in today.");
      const names = report.missing.map((m) => firstName(m.member.name));
      const blocked = report.blocked.map((b) => firstName(b.member.name));
      return reply(
        paragraphs([
          `No update yet from ${andList(names)}.`,
          blocked.length ? `${andList(blocked)} ${blocked.length === 1 ? "is" : "are"} blocked on something.` : "Nobody is blocked.",
          'Reply "remind the team" if you want me to nudge them.',
        ]),
      );
    }

    case "help":
      return reply(ownerHelpText(example));

    case "checkin": {
      const res = await sendCheckins(s, { date: today });
      if (res.delivered > 0) return reply(`Checked in with ${res.delivered} of ${res.sent} teammate${res.sent === 1 ? "" : "s"}.`);
      // Nobody left to ask is not a message that failed: the team heard from Chitti today
      // already, or is away. Saying WhatsApp is not connected here sent the owner looking for
      // a problem that did not exist.
      if (res.sent === 0) return reply("There was nobody left to ask today: the team was asked already, or is away.");
      return reply(`Could not send the checkins: ${res.reason ?? "WhatsApp is not connected."}`);
    }

    case "nudge": {
      const res = await sendReminders(s, today);
      if (res.delivered > 0) return reply(`Reminded ${res.delivered} of ${res.sent} teammate${res.sent === 1 ? "" : "s"}.`);
      if (res.sent > 0) return reply(`Could not send the reminders: ${res.reason ?? "WhatsApp is not connected."}`);
      // Reminders chase a check-in that already went out. Without one, say so instead of
      // claiming everyone replied.
      const report = await getDayReport(s, today);
      return reply(
        report.missing.length === 0
          ? "Nobody needs a reminder: everyone has replied."
          : `No update request has gone out today, so there is nothing to remind about yet. Reply "check in with the team" to send one.`,
      );
    }

    case "tell": {
      if (!cmd.text) return reply("What should I tell them? Reply like: tell Piash to call me.");
      let targets: Member[];
      if (cmd.name === null) {
        targets = await activeMembers();
      } else {
        const found = await findMemberByName(cmd.name);
        if (found.ambiguous.length > 1) return reply(`I know more than one ${cmd.name}: ${found.ambiguous.map((m) => m.name).join(", ")}. Use the full name.`);
        if (!found.member) return reply(`I do not have a teammate called ${cmd.name}. Tell me their name as it appears on the team page.`);
        targets = [found.member];
      }
      // "tell Nadia Rahman to call me": the surname is part of the address, not the message.
      const words = cmd.text.split(" ");
      const surname = targets[0].name.trim().split(/\s+/).slice(1).join(" ").toLowerCase();
      const surnameWords = surname ? surname.split(" ") : [];
      if (targets.length === 1 && surnameWords.length && words.slice(0, surnameWords.length).join(" ").toLowerCase() === surname) {
        cmd.text = words.slice(surnameWords.length).join(" ").replace(/^(to|that)\s+/i, "");
      }
      const res = await messageMembers(s, targets, cmd.text, "manual");
      if (res.delivered === 0) return reply(`I could not deliver that: ${res.reason ?? "WhatsApp is not connected."}`);
      return reply(cmd.name === null ? `Sent to ${res.delivered} teammate${res.delivered === 1 ? "" : "s"}.` : `Sent to ${firstName(targets[0].name)}.`);
    }

    case "assign": {
      if (!cmd.name) return reply("Who should it go to? Reply like: assign Piash to fix the login bug by Friday.");
      // Names are read liberally ("assign Mehedi and test the API" gives Mehedi, test). The
      // first must be a teammate; after that, a word that is not a teammate goes back into
      // the task title with everything that followed it.
      const chosen: Member[] = [];
      let title = cmd.title;
      for (let i = 0; i < cmd.names.length; i++) {
        const wanted = cmd.names[i];
        const found = await findMemberByName(wanted);
        if (found.ambiguous.length > 1) return reply(`I know more than one ${wanted}: ${found.ambiguous.map((m) => m.name).join(", ")}. Use the full name.`);
        if (!found.member) {
          if (i === 0) return reply(`I do not have a teammate called ${wanted}. Tell me their name as it appears on the team page.`);
          title = [wanted, ...cmd.names.slice(i + 1), title].filter(Boolean).join(" ");
          break;
        }
        if (!chosen.some((m) => m.id === found.member!.id)) chosen.push(found.member);
      }
      if (!title) {
        const who = chosen.map((m) => firstName(m.name)).join(" and ");
        return reply(`What is the task for ${who}? Reply like: assign ${who} to fix the login bug${cmd.dueDate ? ` by ${formatDay(cmd.dueDate)}` : " by Friday"}.`);
      }
      const task = await createTask(
        s,
        {
          title,
          assigneeId: chosen[0].id,
          assigneeIds: chosen.map((m) => m.id),
          dueDate: cmd.dueDate,
          priority: cmd.priority,
          createdBy: "owner",
        },
        false,
      );
      // The brief goes out separately so the answer can say whether it actually reached them.
      const sent = await sendTaskNotices(s, task, "assigned", [], { baseUrl: publicBaseUrl(null) });
      const delivered = sent.messages.filter((m) => isDelivered(m.delivery)).length;
      const told =
        delivered === 0 ? ""
        : delivered === sent.messages.length ? " I sent the brief on WhatsApp."
        : ` I sent the brief on WhatsApp to ${delivered} of ${sent.messages.length}.`;
      const who = chosen.map((m) => firstName(m.name));
      const label = who.length <= 1 ? `${who[0]} has` : `${who.slice(0, -1).join(", ")} and ${who[who.length - 1]} have`;
      return reply(`Done. ${label} "${task.title}"${task.dueDate ? `, due ${formatDay(task.dueDate)}` : ""}.${told}`);
    }

    case "polish": {
      const res = await polishHumanMessage(s, cmd.text, { recipientRole: "general" });
      return reply(`${res.changed ? "Here is a cleaner version:" : "That already reads well. Here it is:"}\n\n${res.text}`);
    }

    case "remind": {
      if (!cmd.note) return reply("What should I remind you about? Reply like: remind me to call the client on Friday at 5pm.");
      await createFollowup({ targetType: "owner", note: cmd.note, dueDate: cmd.dueDate ?? today, dueTime: cmd.dueTime });
      return reply(`I will remind you on ${formatDay(cmd.dueDate ?? today)} at ${cmd.dueTime} about: ${cmd.note}.`);
    }

    case "text": {
      if (!cmd.text) return reply("What should the message say? Reply like: send 8801712345678 Meeting is at 5pm.");
      const phone = normalizePhone(cmd.phone, s.timezone);
      const problem = phoneError(phone);
      if (problem) return reply(problem);
      if (digits(s.ownerPhone) === phone) return reply("That is your own number.");
      if (digits(s.chittiNumber) === phone) return reply("That is my own number.");
      // A number that belongs to a teammate or a client goes to their existing conversation,
      // never to a fresh "contact" one (the same rule as composing from the dashboard). Either
      // of a teammate's two numbers opens their one inbox.
      const [mate] = await db.select().from(members).where(or(eq(members.phone, phone), eq(members.phone2, phone))).limit(1);
      const [customer] = mate ? [] : await db.select().from(clients).where(eq(clients.phone, phone)).limit(1);
      const thread = mate
        ? await memberThread(mate)
        : await upsertThread({
            jid: jidFor(phone),
            phone,
            name: customer?.name ?? "",
            kind: customer ? "client" : "contact",
            clientId: customer?.id ?? null,
          });
      const msg = await sendTo(thread, cmd.text, "manual");
      if (!isDelivered(msg.delivery)) return reply(`I could not send that: ${msg.meta?.deliveryError ?? "WhatsApp is not connected."}`);
      return reply(`Sent to +${phone}.`);
    }

    case "chat":
      return reply(await chatDigest(s, today));

    case "remember": {
      const kept = await createMemory({ text: cmd.text, source: "whatsapp" });
      return reply(
        kept.subjectName
          ? `Noted. I will keep that in mind about ${kept.subjectName}: ${kept.text}`
          : `Noted. I will keep that in mind: ${kept.text}`,
      );
    }

    case "forget": {
      if (!cmd.query) return reply("What should I forget? Reply like: forget Acme prefers email.");
      const gone = await forgetMemories(cmd.query);
      if (!gone.length) return reply(`I was not keeping anything about "${cmd.query}".`);
      return reply(paragraphs([`Forgotten. I am no longer keeping ${gone.length === 1 ? "this" : `these ${gone.length}`} in mind:`, ...gone.map((g) => g.text)]));
    }

    case "recall":
      return reply(await memoryRecallText(cmd.about));

    case "read": {
      const report = await getDayReport(s, today);
      const reads = readReport(report, await activeClients(), s.workdays, (at) => zonedNow(s.timezone, at instanceof Date ? at : new Date(at)).date);
      return reply(reads.length ? readAsText(reads, 6) : "Nothing needs your judgement today.");
    }

    case "review": {
      const task = await findTaskForReview(cmd.query);
      if (!task) return reply(`I could not find an open task matching "${cmd.query}". Reply "review" with the task name or its number.`);
      return reply(await taskReviewText(s, task, today));
    }

    default: {
      // A question rather than a command: answer it with the same brain Gonok uses on the
      // dashboard — who is blocked, what is due, who owes money, what changed today, a task
      // or teammate by name. The import is dynamic so manager and gonok never form a static
      // import cycle; both only ever call each other's functions, never at module load.
      try {
        const { askGonok } = await import("./gonok");
        const a = await askGonok(s, text, null);
        if (a.intent !== "unknown") {
          // Page links become tappable URLs — WhatsApp has no link buttons.
          const base = (s.publicUrl || publicBaseUrl(null)).replace(/\/+$/, "");
          const where = base ? a.links.map((l) => `${l.label}: ${base}${l.href}`).join("\n") : "";
          return reply(where ? `${a.answer}\n\n${where}` : a.answer);
        }
      } catch {
        // A question that broke must not break the reply — the help below still goes out.
      }
      return reply(`I did not catch that. ${ownerHelpText(example)}`);
    }
  }
}

/** The owner's message arrived on WhatsApp: carry it out and answer on the same chat. */
export async function handleOwnerMessage(s: Settings, text: string, today: string): Promise<void> {
  await sendToOwner(s, await runOwnerCommand(s, text, today), "auto_reply");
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
    const result = await deliverFollowup(s, f);
    if (result.delivered) sent += 1;
  }
  if (sent) await logActivity("followup", `Delivered ${sent} scheduled followup${sent > 1 ? "s" : ""}`);
  return sent;
}



export type FollowupResult = { delivered: boolean; delivery: string; error?: string };

/**
 * Sends one followup on whatever channel it was created for, then records what really
 * happened. A note that never left the building is marked "failed" instead of "sent", so
 * the board can offer a retry instead of pretending it went out.
 * Shared by the scheduler and the "Send now" button.
 */
export async function deliverFollowup(s: Settings, f: Followup): Promise<FollowupResult> {
  let message: Awaited<ReturnType<typeof sendTo>> | null = null;

  if (f.targetType === "owner") {
    message = await sendToOwner(
      s,
      sanitizeHumanText(
        `Hi${s.ownerName ? ` ${firstName(s.ownerName)}` : ""}, you asked me to remind you about this.\n\n${f.note}`,
      ),
      "followup",
    );
  } else if (f.targetType === "member" && f.memberId) {
    const [m] = await db.select().from(members).where(eq(members.id, f.memberId)).limit(1);
    if (!m || !m.active) {
      await db.update(followups).set({ status: "failed" }).where(eq(followups.id, f.id));
      await logActivity("followup", `Skipped a followup: the teammate is no longer active`);
      return { delivered: false, delivery: "skipped", error: "That teammate is no longer active." };
    }
    const polished = await polishHumanMessage(s, `Just following up on this: ${f.note}`, {
      recipientName: m.name,
      recipientRole: "member",
    });
    message = await sendToMember(m, polished.text, "followup", { polished: polished.changed });
  } else if (f.targetType === "client" && f.clientId) {
    const [c] = await db.select().from(clients).where(eq(clients.id, f.clientId)).limit(1);
    if (!c || !c.active) {
      await db.update(followups).set({ status: "failed" }).where(eq(followups.id, f.id));
      await logActivity("followup", `Skipped a followup: the client is no longer active`);
      return { delivered: false, delivery: "skipped", error: "That client is no longer active." };
    }
    const polished = await polishHumanMessage(s, f.note, {
      recipientName: c.name,
      recipientRole: "client",
      addSenderContext: true,
    });
    message = await sendToClient(c, polished.text, "followup", { polished: polished.changed });
  } else if (f.phone) {
    const [existing] = await db.select().from(threads).where(eq(threads.jid, jidFor(f.phone))).limit(1);
    const thread =
      existing ?? (await upsertThread({ jid: jidFor(f.phone), phone: f.phone, name: f.name, kind: "contact" }));
    const polished = await polishHumanMessage(s, f.note, {
      recipientName: f.name || undefined,
      recipientRole: "contact",
      addSenderContext: true,
    });
    message = await sendTo(thread, polished.text, "followup", { polished: polished.changed });
  } else {
    await db.update(followups).set({ status: "failed" }).where(eq(followups.id, f.id));
    return { delivered: false, delivery: "skipped", error: "This followup has no one to send to." };
  }

  const delivery = message?.delivery ?? "skipped";
  const delivered = isDelivered(delivery);
  await db
    .update(followups)
    .set({ status: delivered ? "sent" : "failed", sentAt: delivered ? new Date() : null })
    .where(eq(followups.id, f.id));
  if (!delivered) {
    const error = message?.meta?.deliveryError ?? "WhatsApp is not connected.";
    await logActivity("followup", `Could not deliver a followup: ${error}`);
    return { delivered: false, delivery, error };
  }
  return { delivered: true, delivery };
}

// ---------- Tasks & messages ----------

/** Project and client names behind a task, for the WhatsApp note. */
async function taskContext(task: { clientId: number | null; projectId: number | null }) {
  const [client] = task.clientId
    ? await db.select({ name: clients.name }).from(clients).where(eq(clients.id, task.clientId)).limit(1)
    : [];
  const [project] = task.projectId
    ? await db.select({ name: projects.name }).from(projects).where(eq(projects.id, task.projectId)).limit(1)
    : [];
  return { clientName: client?.name ?? null, projectName: project?.name ?? null };
}

/** The facts a teammate needs before starting: when it is due, how urgent, for whom. */
/**
 * The facts of a task as one short "Label: value" line each, the way the update notes already read.
 * `omit` skips a fact that another line of the message already says.
 */
function taskFacts(
  task: { dueDate: string | null; priority: Priority; repeatKind: string },
  ctx: { clientName: string | null; projectName: string | null },
  today: string,
  omit: Set<string> = new Set(),
): string[] {
  const facts: string[] = [];
  if (ctx.projectName) facts.push(`Project: ${ctx.projectName}`);
  if (ctx.clientName) facts.push(`Client: ${ctx.clientName}`);
  if (!omit.has("due")) {
    facts.push(
      task.dueDate
        ? `Due: ${formatDay(task.dueDate)}${task.dueDate < today ? ", already behind" : ""}`
        : "Due: no date yet",
    );
  }
  if (!omit.has("priority") && (task.priority === "urgent" || task.priority === "high")) {
    facts.push(`Priority: ${task.priority === "urgent" ? "Urgent" : "High"}`);
  }
  if (!omit.has("repeat") && task.repeatKind && task.repeatKind !== "none") facts.push(`Repeats: ${task.repeatKind}`);
  return facts;
}

const NOTES_LIMIT = 600;

/**
 * The task's notes as their own block under a "Notes:" heading, with the author's line breaks
 * kept so a short list reads like a list. Long notes are cut at the end of a line and never
 * through a web address, so every link in them stays whole and tappable.
 */
function notesBlock(description: string, moreHint: string): string | null {
  const text = description
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) return null;
  if (text.length <= NOTES_LIMIT) return `*Notes*\n${text}`;
  let cut = text.slice(0, NOTES_LIMIT);
  const lastPiece = splitOnUrls(cut).at(-1);
  if (lastPiece?.kind === "url") cut = cut.slice(0, cut.length - lastPiece.text.length);
  const lineEnd = cut.lastIndexOf("\n");
  if (lineEnd > NOTES_LIMIT / 2) cut = cut.slice(0, lineEnd);
  return `*Notes*\n${cut.trimEnd()}\n\n${moreHint}`;
}

/** The link that opens this task in the teammate's portal (the `?task=` part expands and scrolls to it). */
async function taskLink(
  memberId: number,
  taskId: number,
  opts: { portalUrl?: string | null; baseUrl?: string | null },
): Promise<string | null> {
  if (opts.portalUrl) {
    const base = opts.portalUrl.replace(/\/+$/, "");
    return `${base}${base.includes("?") ? "&" : "?"}task=${taskId}`;
  }
  return memberPortalLink(memberId, opts.baseUrl, taskId);
}

export type TaskNotice = "assigned" | "reassigned" | "updated" | "cancelled";

/** One described field change; `key` lets the note skip repeating the same fact twice. */
export type TaskChange = {
  key: "status" | "priority" | "due" | "title" | "notes" | "repeat" | "project" | "client" | "resources";
  label: string;
  value: string;
};

/**
 * The WhatsApp note about a task: short lines, plain words, the facts that matter, and the
 * teammate's own link so they can open everything from their phone. Everyone on the task
 * gets their own copy (the link is personal); `only` narrows it to some of them.
 */
export async function sendTaskNotices(
  s: Settings,
  task: {
    id: number;
    title: string;
    assigneeId: number | null;
    clientId: number | null;
    projectId: number | null;
    dueDate: string | null;
    priority: Priority;
    description: string;
    repeatKind: string;
    /** The task's Resource links — sent with the brief so the reference travels with the work. */
    resources?: TaskResource[] | null;
  },
  kind: TaskNotice,
  changes: TaskChange[] = [],
  opts: { portalUrl?: string | null; baseUrl?: string | null } = {},
  only?: number[],
): Promise<{ messages: Awaited<ReturnType<typeof sendToMember>>[]; names: string[] }> {
  const set = (await assigneesByTask([task.id])).get(task.id) ?? (task.assigneeId ? [task.assigneeId] : []);
  const ids = (only ? set.filter((id) => only.includes(id)) : set).slice();
  // Who else is on the task, for the line that says it is shared (even when only some of
  // them are being written to).
  const othersOnTask = new Set(set);
  // The lead comes first in the set; a task that predates the set still reaches its assignee.
  if (!ids.length && task.assigneeId && !only) ids.push(task.assigneeId);
  if (!ids.length) return { messages: [], names: [] };
  const team = await db.select().from(members);
  const targets = ids.map((id) => team.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => Boolean(m));
  if (!targets.length) return { messages: [], names: [] };
  const today = zonedNow(s.timezone).date;
  const ctx = await taskContext(task);
  const owner = ownerLabel(s);
  const messages: Awaited<ReturnType<typeof sendToMember>>[] = [];
  for (const member of targets) {
    const first = firstName(member.name);
    const others = team
      .filter((t) => t.id !== member.id && othersOnTask.has(t.id))
      .map((t) => firstName(t.name));
    const lines: string[] = [];

    if (kind === "assigned" || kind === "reassigned") {
      // One idea per line: who and what, then the facts, then the brief, then the way in.
      lines.push(kind === "assigned" ? `Hi ${first} 👋, ${owner} has put a new task on your plate:` : `Hi ${first} 👋, this one is yours now:`);
      lines.push("", `📌 ${task.title}`, ...taskFacts(task, ctx, today));
      // The reference material travels with the brief: doc, design, repo — one line each.
      const resources = task.resources ?? [];
      if (resources.length) {
        lines.push("", "*Resources*");
        for (const r of resources) lines.push(`• ${r.title}: ${r.url}`);
      }
      if (others.length) {
        lines.push("", others.length === 1 ? `You are on this with ${others[0]}.` : `You are on this with ${others.slice(0, -1).join(", ")} and ${others[others.length - 1]}.`);
      }
      const link = await taskLink(member.id, task.id, opts);
      const notes = notesBlock(task.description, link ? "The rest of the notes are behind the link below." : "The rest of the notes are in the full task.");
      if (notes) lines.push("", notes);
      // What "done" means in this kind of work, so the first version comes back finished.
      const checks = definitionOfDone(task.title, task.description, 3);
      if (checks.length) lines.push("", "*Before you call it done*", ...checks.map((c) => `• ${c[0].toUpperCase()}${c.slice(1)}.`));
      lines.push("", ...linkLines("Open it here", link, "Open it in your portal."));
      lines.push("", "Reply here if anything is unclear 💬");
    } else if (kind === "updated") {
      if (changes.length === 0) break;
      lines.push(`Hi ${first}, a quick update on ${task.title}:`, "");
      // Only what actually moved. Nothing that was already in the brief gets said twice.
      for (const c of changes) lines.push(`*${c.label}:* ${c.value}`);
      // When the Resource list itself changed, the current links follow so the teammate can
      // tap straight through without opening the dashboard.
      if (changes.some((c) => c.key === "resources") && (task.resources?.length ?? 0) > 0) {
        lines.push("", "*Resources*");
        for (const r of task.resources ?? []) lines.push(`• ${r.title}: ${r.url}`);
      }
      const link = await taskLink(member.id, task.id, opts);
      lines.push("", ...linkLines("Open it here", link, "Open it in your portal."), "", "Reply here if that changes anything for you.");
    } else {
      lines.push(`Hi ${first}, ${owner} has cancelled ${task.title}, so you can drop it.`);
      lines.push("", "Thanks for the work you put into it 🙏");
    }

    messages.push(await sendToMember(member, sanitizeHumanText(lines.join("\n")), "task"));
  }
  return { messages, names: targets.map((t) => t.name) };
}

/** The same note, returning only the lead's copy, for callers that just check it went out. */
export async function sendTaskNotice(
  s: Settings,
  task: {
    id: number;
    title: string;
    assigneeId: number | null;
    clientId: number | null;
    projectId: number | null;
    dueDate: string | null;
    priority: Priority;
    description: string;
    repeatKind: string;
    resources?: TaskResource[] | null;
  },
  kind: TaskNotice,
  changes: TaskChange[] = [],
  opts: { portalUrl?: string | null; baseUrl?: string | null } = {},
) {
  return (await sendTaskNotices(s, task, kind, changes, opts)).messages[0] ?? null;
}

/** The teammate's private link, minted on first use. Null when no public address is known. */
export async function memberPortalLink(memberId: number, baseUrl?: string | null, taskId?: number | null): Promise<string | null> {
  // The address teammates can reach: this request's own host, the public URL from Settings, then APP_URL.
  const base = (baseUrl || (await getSettings()).publicUrl || publicBaseUrl(null)).replace(/\/+$/, "");
  if (!base) return null;
  const token = await ensurePortalToken(memberId);
  return token ? portalUrl(base, token, taskId) : null;
}

export async function sendTaskHandover(_s: Settings, task: { title: string }, previousAssigneeId: number, newName: string) {
  const [member] = await db.select().from(members).where(eq(members.id, previousAssigneeId)).limit(1);
  if (!member) return null;
  const text = [
    `Hi ${firstName(member.name)}, the task has moved to ${newName}:`,
    "",
    `📌 ${task.title}`,
    "",
    "You can drop it. Thanks for the work you put into it 🙏",
  ].join("\n");
  return sendToMember(member, sanitizeHumanText(text), "task");
}

export async function createTask(
  s: Settings,
  input: {
    title: string;
    description?: string;
    assigneeId: number | null;
    /** The whole set when several people share the task; the lead is kept in assigneeId by callers. */
    assigneeIds?: number[];
    clientId?: number | null;
    projectId?: number | null;
    milestoneId?: number | null;
    dueDate: string | null;
    priority: Priority;
    createdBy?: string;
    repeatKind?: RepeatKind;
    /** The task's "Resource" links (title + url), saved with the rest of the form. */
    resources?: TaskResource[];
  },
  notify = true,
  baseUrl?: string | null,
) {
  await ensureDb();
  // Chitti's grammar pass is for the messages *it* writes. When the owner types a task in the
  // dashboard, that text is data: it keeps its own capitalisation, bullets, emoji, code and blank
  // lines. Polishing it used to silently turn "- fix login\n- fix signup" into "Fix login\nFix
  // signup." and "if (a < b)" into "If (a < b)", which reads as "my description was not saved".
  const ownerAuthored = (input.createdBy ?? "owner") === "owner";
  const cleanTitle = ownerAuthored
    ? input.title.trim().slice(0, 200)
    : sanitizeHumanText(polishGrammarOffline(input.title)).replace(/[.]+$/, "").slice(0, 200) ||
      input.title.trim().slice(0, 200);
  const rawDesc = input.description?.trim() ?? "";
  const cleanDesc = rawDesc
    ? ownerAuthored
      ? rawDesc.slice(0, 8000)
      : polishGrammarOffline(rawDesc).slice(0, 2000)
    : "";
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
      resources: input.resources ?? [],
    })
    .returning();
  // Everyone on the task, lead first. The lead is what the board groups by; the set is what
  // the check-in, the portal and the briefs use.
  const ids = input.assigneeIds?.length ? input.assigneeIds : input.assigneeId ? [input.assigneeId] : [];
  await setTaskAssignees(task.id, ids);
  const assignees = ids.length ? await db.select().from(members).where(inArray(members.id, ids)) : [];
  if (assignees.length && notify) {
    // Same brief the edit route sends, so a new task and a changed task read the same way.
    await sendTaskNotice(s, task, "assigned", [], { baseUrl });
  }
  const names = assignees.map((m) => m.name);
  await logActivity("task", `New task "${task.title}"${names.length ? ` assigned to ${names.join(", ")}` : ""}`);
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
  if (status === "done") {
    // Chitti remembers when someone says in the chat that a task is done; the board closing it
    // is the moment that memory stops being news.
    await resolveChatNotesForTask(t.id).catch(() => null);
  }

  // A repeating deliverable books its next slot the moment it is ticked off. Reopening and
  // re-completing the same task must not book the same slot twice. A repeat with no due date
  // still has a rhythm: anchor the next slot on today instead of silently booking nothing.
  if (status === "done" && t.repeatKind !== "none") {
    const nextDue = nextRepeatDate(t.dueDate ?? today, t.repeatKind as RepeatKind, today);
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
    const [clone] = await db
      .insert(tasks)
      .values({
        title: t.title,
        description: t.description,
        resources: t.resources,
        assigneeId: t.assigneeId,
        clientId: t.clientId,
        projectId: t.projectId,
        milestoneId: t.milestoneId,
        dueDate: nextDue,
        priority: t.priority,
        status: "todo",
        createdBy: t.createdBy,
        repeatKind: t.repeatKind,
      })
      .returning();
    // The next occurrence is the same deliverable: same resource links, same whole team —
    // not just the lead whose id lives on the task row.
    if (clone) {
      const crew = await db.select().from(taskAssignees).where(eq(taskAssignees.taskId, t.id));
      if (crew.length) {
        await db
          .insert(taskAssignees)
          .values(crew.map((a) => ({ taskId: clone.id, memberId: a.memberId })));
      }
    }
    await logActivity("task", `"${t.title}" repeats — next one due ${formatDay(nextDue)}`);
  }
  return u;
}

export async function messageMembers(
  s: Settings,
  targets: Member[],
  text: string,
  kind: "broadcast" | "manual",
): Promise<SendReport> {
  let delivered = 0;
  let reason: string | undefined;
  for (const t of targets) {
    const filled = fillTemplate(text, { name: firstName(t.name), owner: ownerLabel(s), company: s.companyName });
    const polished = await polishHumanMessage(s, filled, {
      recipientName: kind === "manual" ? t.name : undefined,
      recipientRole: kind === "broadcast" ? "team" : "member",
    });
    const message = await sendToMember(t, polished.text, kind, {
      originalDraft: text !== polished.text ? text : undefined,
      polished: polished.changed,
    });
    if (isDelivered(message.delivery)) delivered += 1;
    else reason = message.meta?.deliveryError || "WhatsApp is not connected.";
  }
  await logActivity(
    "message",
    delivered > 0
      ? `${kind === "broadcast" ? "Broadcast" : "Message"} delivered to ${delivered} of ${targets.length} (${targets.map((t) => t.name).join(", ")})`
      : `Could not deliver the ${kind === "broadcast" ? "broadcast" : "message"}: ${reason ?? "nothing was sent"}`,
  );
  return { sent: targets.length, delivered, reason };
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
  // Inside the sentence ("great work on ...") the reason starts lowercase; on its own, in the
  // member's page and portal, it keeps the way the owner wrote it.
  const cleanReason =
    cleanReasonRaw.length > 1 && !/^I\b/.test(cleanReasonRaw)
      ? cleanReasonRaw[0].toLowerCase() + cleanReasonRaw.slice(1)
      : cleanReasonRaw;
  const [row] = await db
    .insert(kudos)
    .values({ memberId: member.id, fromName: sender, reason: cleanReasonRaw, sharedInTeam: shareWithTeam })
    .returning();

  const personalNote = await polishHumanMessage(
    s,
    `Hi ${firstName(member.name)}, ${sender} wanted to thank you and recognize your great work on ${cleanReason}. Really appreciate your effort 🎉`,
    { recipientName: member.name, recipientRole: "member" },
  );
  await sendToMember(member, personalNote.text, "kudos", { polished: personalNote.changed });

  if (shareWithTeam) {
    const team = (await activeMembers()).filter((t) => t.id !== member.id);
    if (team.length) {
      const shoutout = sanitizeHumanText(
        `Hi everyone, quick appreciation note from ${sender} for ${member.name} on ${cleanReason}. Great work, ${firstName(member.name)} 👏`,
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
async function handleOwnMessage(_s: Settings, m: ParsedWhatsAppMessage, text: string) {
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

/**
 * Reads a teammate's reply and pushes it onto the board: task statuses move, the daily update
 * row is filled from what they actually said, and they get a one line receipt so a wrong guess
 * can be corrected. Returns what changed so the caller can stay quiet when nothing did.
 */
export async function applyProgressFromMessage(
  s: Settings,
  member: Member,
  message: string,
  date: string,
  opts: { confirm?: boolean } = {},
) {
  const nothing = { changed: false, done: [] as string[], started: [] as string[], blocked: [] as string[] };
  const text = message.trim();
  if (!s.autoProgress) return nothing;
  if (!text || text.startsWith("[") || text.length < 4) return nothing;

  const open = await db
    .select({ id: tasks.id, title: tasks.title, status: tasks.status, dueDate: tasks.dueDate })
    .from(tasks)
    .where(and(await memberTaskCondition(member.id), ne(tasks.status, "done")));

  // Read the message even when there is nothing on the board to move: the update still belongs in
  // the day's report, and the check-in it answers still needs closing.
  const plan = readProgress(text, open);
  if (!plan.confident && !plan.reported) return nothing;

  const rank: Record<string, number> = { done: 3, blocked: 2, in_progress: 1 };
  const wanted = new Map<number, TaskStatus>();
  for (const task of plan.done) wanted.set(task.id, "done");
  for (const task of plan.blocked) if (!wanted.has(task.id)) wanted.set(task.id, "blocked");
  for (const task of plan.started) if (!wanted.has(task.id)) wanted.set(task.id, "in_progress");

  const note = text.length > 200 ? `${text.slice(0, 197)}...` : text;
  const moved: Array<{ title: string; to: TaskStatus }> = [];
  for (const [id, to] of wanted) {
    const task = open.find((t) => t.id === id);
    if (!task || task.status === to) continue;
    if ((rank[task.status] ?? 0) > (rank[to] ?? 0)) continue;
    const updated = await setTaskStatus(s, id, to, `Reported on WhatsApp: ${note}`, member.name);
    if (updated) moved.push({ title: updated.title, to });
  }

  const merge = (before: string, now: string) => {
    if (!now || now === "None") return before;
    if (!before || before === "None") return now;
    return before.includes(now) ? before : `${before}; ${now}`.slice(0, 1200);
  };
  const [existing] = await db
    .select()
    .from(updates)
    .where(and(eq(updates.memberId, member.id), eq(updates.date, date)))
    .limit(1);
  if (existing) {
    await db
      .update(updates)
      .set({
        completed: merge(existing.completed, plan.completed),
        inProgress: merge(existing.inProgress, plan.inProgress),
        blockers: merge(existing.blockers, plan.blockers),
        status: plan.status === "Blocked" || existing.status === "Blocked" ? "Blocked" : plan.status,
        rawMessage: existing.rawMessage === text ? existing.rawMessage : `${existing.rawMessage}\n${text}`.slice(0, 4000),
      })
      .where(eq(updates.id, existing.id));
  } else {
    await db.insert(updates).values({
      memberId: member.id,
      date,
      completed: plan.completed,
      inProgress: plan.inProgress,
      blockers: plan.blockers,
      status: plan.status,
      assessment: "Read from WhatsApp",
      rawMessage: text,
    });
  }

  const [ck] = await db
    .select({ id: checkins.id })
    .from(checkins)
    .where(and(eq(checkins.memberId, member.id), eq(checkins.date, date)))
    .limit(1);
  if (ck) await db.update(checkins).set({ respondedAt: new Date(), status: "responded" }).where(eq(checkins.id, ck.id));

  const done = plan.done.map((t) => t.title);
  const started = plan.started.map((t) => t.title);
  const blocked = plan.blocked.map((t) => t.title);

  if (opts.confirm && moved.length) {
    const first = firstName(member.name);
    const parts: string[] = [];
    if (done.length) parts.push(`Done: ${done.join(", ")}`);
    if (started.length) parts.push(`In progress: ${started.join(", ")}`);
    if (blocked.length) parts.push(`Blocked: ${blocked.join(", ")}`);
    const receipt = [
      `Thanks ${first}, I have updated the board ✓`,
      "",
      ...parts,
      "",
      "Tell me if that is wrong.",
    ].join("\n");
    await sendToMember(member, receipt, "progress").catch((err) => {
      console.error("[chitti] progress receipt failed:", err instanceof Error ? err.message : err);
    });
  }

  return { changed: moved.length > 0, done, started, blocked };
}

/**
 * Inbound WhatsApp handling without any AI: store the message, keep the inbox tidy,
 * and turn a teammate's daily reply into an update on the board.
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
  // Either of a teammate's numbers is them: a reply from the second phone belongs in their
  // conversation and counts as their update, exactly like one from the first.
  const member = team.find((x) => samePhone(x.phone, m.phone) || samePhone(x.phone2, m.phone));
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
        : member
          ? // One inbox per teammate: a reply from either of their numbers lands in the same
            // conversation, whichever phone it was written on.
            await memberThread(member)
          : await upsertThread({
              jid: m.replyTo,
              phone: m.phone,
              name: m.name,
              kind: "contact",
            });

  // One inbox per teammate: fold any second-number or leftover conversation into it now, so
  // a reply from either phone can never leave two profiles standing in the inbox.
  if (member) {
    try {
      await foldMemberThreads(member);
    } catch (err) {
      console.warn("[chitti] could not fold the teammate's conversations:", err instanceof Error ? err.message : err);
    }
  }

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
      // Counted in SQL: two messages arriving together must both be counted.
      unread: sql`${threads.unread} + 1`,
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

  // A teammate's reply is read for progress: what they finished, what they are on, what is
  // blocking them. That moves the task board for them, so nobody has to retype it later.
  if (member && kind === "member" && text && !text.startsWith("[")) {
    try {
      const result = await applyProgressFromMessage(s, member, text, now.date, { confirm: live });
      if (result.changed) {
        // A task move is a real event for the owner; keep one line about it in the feed.
        await logActivity(
          "update",
          `${member.name} reported progress on WhatsApp (${[result.done.length ? `${result.done.length} done` : "", result.started.length ? `${result.started.length} started` : "", result.blocked.length ? `${result.blocked.length} blocked` : ""]
            .filter(Boolean)
            .join(", ")})`,
        );
      }
    } catch (err) {
      console.error("[chitti] could not read progress from that message:", err instanceof Error ? err.message : err);
    }
  }

  // Chitti no longer chats back with teammates: their message simply lands in the dashboard
  // inbox, flagged for a reply, so the conversation stays human to human. The owner, though,
  // can ask for things by message ("who has not updated yet", "tell Piash …"), and only for a
  // message that just arrived: an old one pulled in by the inbox sync must never be carried out
  // hours late.
  const fresh = !opts.simulated && (!opts.silent || opts.allowReply === true);
  if (kind === "owner" && text && !text.startsWith("[") && fresh) {
    try {
      await handleOwnerMessage(s, text, now.date);
    } catch (err) {
      console.error("[chitti] could not carry out the owner's message:", err instanceof Error ? err.message : err);
      await sendToOwner(s, "That did not work. Please try again, or do it from the dashboard.", "auto_reply").catch(() => null);
    }
  }
  return { status: "received", threadId: thread.id };
}
