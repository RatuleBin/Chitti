import { normalizeAvatar } from "./avatar";
import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import {
  activity,
  checkins,
  clients,
  followups,
  members,
  messages,
  taskAssignees,
  tasks,
  threads,
  updates,
  type Checkin,
  type Client,
  type Followup,
  type Member,
  type MessageKind,
  type MessageMeta,
  type Priority,
  type Settings,
  type Task,
  type TaskResource,
  type TaskStatus,
  type Thread,
  type ThreadKind,
  type Update,
  type UpdateStatus,
} from "@/db/schema";
import { PRIORITIES, TASK_STATUSES } from "./constants";
import { sanitizeHumanText } from "./humanize";
import { normalizePhone, phoneError } from "./phone";
import { sendWhatsAppText } from "./evolution";
import { introLine } from "./intro";
import { getSettings } from "./settings";
import { REPEAT_KINDS, addDays, isRealDate, parseWorkdays, weekdayOf, type RepeatKind } from "./time";
import { chatSignalsForDay, type ChatNoteView } from "./chat-brain";

export const digits = (s: string) => (s || "").replace(/\D/g, "");

/** Delivery states that mean the note actually reached somewhere a human reads it. */
export const isDelivered = (delivery?: string | null) =>
  delivery === "sent" || delivery === "simulated" || delivery === "dashboard";
/** Demo / sandbox agency members use placeholder numbers (10000000xxx or 8801000000xxx) that must never reach real external lines. */
export const isDemoPhone = (phone: string) => /^(10000000\d{2,3}|8801000000\d{3})$/.test(digits(phone));
export const preview = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, 140);
export const jidFor = (phone: string) => `${digits(phone)}@s.whatsapp.net`;
export const firstName = (name: string) => {
  const clean = name.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  const parts = clean.split(/\s+/);
  if (parts.length >= 2 && /^(mr|mrs|ms|dr|prof|md|engr)\.?$/i.test(parts[0])) {
    return `${parts[0]} ${parts[1]}`;
  }
  return parts[0] || name;
};

/** True when a team member has approved time off covering `date`. */
export function isMemberOnLeave(m: Pick<Member, "leaveUntil">, date: string): boolean {
  return Boolean(m.leaveUntil && m.leaveUntil >= date);
}

/** Matches numbers even if one was saved without the country code (compares the last 10 digits). */
export function samePhone(a: string, b: string) {
  const x = digits(a);
  const y = digits(b);
  if (!x || !y) return false;
  if (x === y) return true;
  return x.length >= 9 && y.length >= 9 && x.slice(-10) === y.slice(-10);
}

export function isUniqueViolation(err: unknown) {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}
// ---------- Threads & messages ----------

export async function logActivity(type: string, text: string) {
  await ensureDb();
  await db.insert(activity).values({ type, text: sanitizeHumanText(text).slice(0, 500) });
}

export async function upsertThread(opts: {
  jid: string;
  phone: string;
  name: string;
  kind: ThreadKind;
  memberId?: number | null;
  clientId?: number | null;
}): Promise<Thread> {
  await ensureDb();
  const set: Partial<typeof threads.$inferInsert> = {
    kind: opts.kind,
    memberId: opts.memberId ?? null,
    ...(opts.clientId !== undefined ? { clientId: opts.clientId } : {}),
  };
  if (opts.name) set.name = opts.name;
  if (opts.phone) set.phone = opts.phone;
  const [row] = await db
    .insert(threads)
    .values({
      jid: opts.jid,
      phone: opts.phone,
      name: opts.name,
      kind: opts.kind,
      memberId: opts.memberId ?? null,
      clientId: opts.clientId ?? null,
    })
    .onConflictDoUpdate({ target: threads.jid, set })
    .returning();
  return row;
}

/** The single chat between Chitti and the boss (WhatsApp number from settings, or dashboard-only). */
export async function ownerThread(s: Settings): Promise<Thread> {
  await ensureDb();
  const phone = digits(s.ownerPhone);
  const jid = phone ? jidFor(phone) : "owner@local";

  // Look before inserting: an upsert can hand back a row id that the write ack
  // promised but that is not readable yet, and then every send would fail its
  // foreign key. Selecting first is boring and reliable.
  const byJid = (await db.select().from(threads).where(eq(threads.jid, jid)).limit(1))[0];
  const byKind = byJid
    ? undefined
    : (
        await db
          .select()
          .from(threads)
          .where(eq(threads.kind, "owner"))
          .orderBy(asc(threads.id))
          .limit(1)
      )[0];

  let thread = byJid ?? byKind;
  if (!thread) {
    thread = await upsertThread({ jid, phone, name: s.ownerName.trim() || "You", kind: "owner" });
  } else if (thread.jid !== jid || thread.kind !== "owner") {
    try {
      const [updated] = await db
        .update(threads)
        .set({ jid, phone, kind: "owner", name: s.ownerName.trim() || thread.name })
        .where(eq(threads.id, thread.id))
        .returning();
      if (updated) thread = updated;
    } catch {
      // keep using the row we found — sending still works
    }
  }

  const stale = await db
    .select({ id: threads.id, jid: threads.jid })
    .from(threads)
    .where(and(eq(threads.kind, "owner"), ne(threads.id, thread.id)));
  for (const t of stale) {
    if (t.jid === "owner@local") {
      // Fold the old dashboard-only chat into the real thread. This must never break
      // sending: a conflict or a stale row just means we leave the old thread alone.
      try {
        await db.transaction(async (tx) => {
          await tx.execute(sql`
            INSERT INTO messages (thread_id, direction, kind, content, external_id, delivery, meta, created_at)
            SELECT ${thread.id}, direction, kind, content, external_id, delivery, meta, created_at
            FROM messages
            WHERE thread_id = ${t.id}
            ON CONFLICT DO NOTHING
          `);
          await tx.delete(messages).where(eq(messages.threadId, t.id));
          await tx.delete(threads).where(eq(threads.id, t.id));
        });
      } catch (err) {
        console.warn(
          "[chitti] skipped merging a stale owner thread:",
          err instanceof Error ? err.message : String(err),
        );
      }
    } else {
      await db.update(threads).set({ kind: "contact" }).where(eq(threads.id, t.id));
    }
  }
  return thread;
}

/**
 * The one conversation that belongs to a teammate's main number.
 * Reuses any existing thread for that member first, so replies always land in the
 * conversation the founder is looking at (a teammate's phone can change, or a thread
 * may have been opened from a webhook before the member record existed). The second
 * number's own conversation is never mistaken for the main one.
 */
export async function memberThread(m: Member) {
  await ensureDb();
  const jid = jidFor(m.phone);
  const [byJid] = await db
    .select()
    .from(threads)
    .where(and(eq(threads.kind, "member"), eq(threads.memberId, m.id), eq(threads.jid, jid)))
    .limit(1);
  if (byJid) return byJid;
  // A conversation saved under an older number's jid still belongs to this member — but the
  // second number's thread must stay out of it.
  const p2Jid = digits(m.phone2) ? jidFor(m.phone2) : "";
  const [existing] = await db
    .select()
    .from(threads)
    .where(and(eq(threads.kind, "member"), eq(threads.memberId, m.id), p2Jid ? ne(threads.jid, p2Jid) : undefined))
    .orderBy(desc(threads.lastMessageAt), desc(threads.id))
    .limit(1);
  if (existing) return existing;
  return upsertThread({ jid, phone: digits(m.phone), name: m.name, kind: "member", memberId: m.id });
}

/**
 * A raw thread row carries no photo, but the conversation header shows one beside the
 * name — so resolve it the way the inbox list does: the member's avatar first, then the
 * client's. Plain contacts get "" and the initials fallback takes over.
 */
export async function withThreadAvatar<T extends { memberId?: number | null; clientId?: number | null }>(
  thread: T,
): Promise<T & { avatar: string }> {
  const [m, c] = await Promise.all([
    thread.memberId
      ? db.select({ avatar: members.avatar }).from(members).where(eq(members.id, thread.memberId)).limit(1)
      : Promise.resolve([]),
    thread.clientId
      ? db.select({ avatar: clients.avatar }).from(clients).where(eq(clients.id, thread.clientId)).limit(1)
      : Promise.resolve([]),
  ]);
  return { ...thread, avatar: m[0]?.avatar || c[0]?.avatar || "" };
}

/**
 * One teammate, one inbox — the fold itself. Merges every conversation that still belongs to
 * this member into their primary inbox:
 *
 *   - any thread linked to them (an old number's thread after the profile changed);
 *   - the second number's own conversation, plus any `extraPhones` (the previous second
 *     number when it was edited, so changing or removing it retires the old thread too);
 *   - phantom contacts that carry their name on a number nobody has ever replied from —
 *     leftovers from the scheme where every number got its own conversation.
 *
 * Messages move first so nothing they wrote is ever lost, unread and attention ride along,
 * and the strays are deleted — not renamed, because a contact row with the teammate's name
 * is still a second profile in the inbox. A number that now belongs to someone else, or any
 * client's conversation, is never touched. Read-only when there is nothing to fold;
 * returns how many conversations were merged.
 */
export async function foldMemberThreads(m: Member, extraPhones: string[] = []): Promise<number> {
  await ensureDb();
  const phone = digits(m.phone);
  if (!phone) return 0;
  const jid = jidFor(phone);
  const [inbox] = await db.select().from(threads).where(eq(threads.jid, jid)).limit(1);

  // A phone can be reassigned between people: never fold a number that now belongs to
  // another teammate into this one.
  const ownedByOtherMember = async (candidate: string) => {
    const [other] = await db
      .select({ id: members.id })
      .from(members)
      .where(and(or(eq(members.phone, candidate), eq(members.phone2, candidate)), ne(members.id, m.id)))
      .limit(1);
    return Boolean(other);
  };

  const matchJids = new Set<string>();
  const p2 = digits(m.phone2);
  if (p2 && p2 !== phone && !(await ownedByOtherMember(p2))) matchJids.add(jidFor(p2));
  for (const raw of extraPhones) {
    const num = digits(raw);
    if (num && num !== phone && num !== p2 && !(await ownedByOtherMember(num))) matchJids.add(jidFor(num));
  }

  const where = and(
    isNull(threads.clientId),
    ne(threads.kind, "owner"),
    inbox ? ne(threads.id, inbox.id) : undefined,
    or(eq(threads.memberId, m.id), matchJids.size ? inArray(threads.jid, [...matchJids]) : undefined)!,
  );
  const strays = await db.select().from(threads).where(where).orderBy(desc(threads.lastMessageAt), desc(threads.id));

  // Phantom contacts: their name, a number that is on nobody's profile, and not a single
  // reply ever received — a send-only leftover. A real chat (any message in) stays visible.
  const phantomRows = await db
    .select()
    .from(threads)
    .where(
      and(
        eq(threads.kind, "contact"),
        eq(threads.name, m.name),
        isNull(threads.memberId),
        isNull(threads.clientId),
        ne(threads.jid, jid),
        ne(threads.phone, ""),
        inbox ? ne(threads.id, inbox.id) : undefined,
      ),
    );
  const phantoms: typeof phantomRows = [];
  for (const t of phantomRows) {
    if (await ownedByOtherMember(t.phone)) continue;
    const [clientHit] = await db.select({ id: clients.id }).from(clients).where(eq(clients.phone, t.phone)).limit(1);
    if (clientHit) continue;
    const [inbound] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.threadId, t.id), eq(messages.direction, "in")))
      .limit(1);
    if (inbound) continue;
    phantoms.push(t);
  }

  const queue = [...strays, ...phantoms];
  if (!queue.length) return 0;

  let target: Thread | null = inbox;
  let folded = 0;
  for (const stray of queue) {
    try {
      if (!target) {
        // Their primary number has no conversation yet: the newest stray takes it over, so
        // history follows the person instead of leaving an empty inbox row behind.
        const [adopted] = await db
          .update(threads)
          .set({ jid, phone, name: m.name, kind: "member", memberId: m.id })
          .where(eq(threads.id, stray.id))
          .returning();
        if (!adopted) continue;
        target = adopted;
        folded += 1;
        continue;
      }
      await db.transaction(async (tx) => {
        await tx.execute(sql`
          INSERT INTO messages (thread_id, direction, kind, content, external_id, delivery, meta, created_at)
          SELECT ${target!.id}, direction, kind, content, external_id, delivery, meta, created_at
          FROM messages
          WHERE thread_id = ${stray.id}
          ON CONFLICT DO NOTHING
        `);
        await tx.delete(messages).where(eq(messages.threadId, stray.id));
        await tx.delete(threads).where(eq(threads.id, stray.id));
      });
      // The badge follows the messages: the stray's unread count rides along so the inbox
      // does not go quiet just because the messages arrived from the other conversation.
      const newer = new Date(stray.lastMessageAt).getTime() > new Date(target.lastMessageAt).getTime();
      await db
        .update(threads)
        .set({
          unread: sql`${threads.unread} + ${stray.unread}`,
          ...(stray.needsAttention ? { needsAttention: true } : {}),
          ...(newer ? { lastMessageAt: stray.lastMessageAt, lastPreview: stray.lastPreview } : {}),
        })
        .where(eq(threads.id, target.id));
      folded += 1;
    } catch (err) {
      console.warn(
        "[chitti] could not fold a conversation into the teammate's inbox:",
        err instanceof Error ? err.message : String(err),
      );
    }
  }
  return folded;
}

/**
 * Keeps the teammate's conversation pointed at their current number and name. Editing a
 * member used to leave the old thread in place, so messages kept going to the old phone.
 * Ends with the fold: whatever else is still theirs merges into that one inbox, including
 * the previous second number's thread when the profile's second number changed.
 */
export async function syncMemberThread(m: Member, previousPhone2 = "") {
  await ensureDb();
  const jid = jidFor(m.phone);
  const phone = digits(m.phone);
  const [byJid] = await db.select().from(threads).where(eq(threads.jid, jid)).limit(1);
  const mine = await db
    .select()
    .from(threads)
    .where(and(eq(threads.kind, "member"), eq(threads.memberId, m.id)))
    .orderBy(desc(threads.lastMessageAt), desc(threads.id));

  if (byJid && byJid.memberId !== m.id) {
    // The new number already has a conversation (an inbound message created one): adopt it
    // so the history follows the person instead of being split in two.
    await db
      .update(threads)
      .set({ kind: "member", memberId: m.id, name: m.name, phone })
      .where(eq(threads.id, byJid.id));
  } else if (byJid) {
    // Already this member's conversation — only the display name and number can be stale.
    await db.update(threads).set({ name: m.name, phone }).where(eq(threads.id, byJid.id));
  } else if (mine.length > 0) {
    await db
      .update(threads)
      .set({ jid, phone, name: m.name })
      .where(eq(threads.id, mine[0].id));
  } else {
    await upsertThread({ jid, phone, name: m.name, kind: "member", memberId: m.id });
  }

  const folded = await foldMemberThreads(m, previousPhone2 ? [previousPhone2] : []);
  if (folded) console.log(`[chitti] folded ${folded} stray conversation(s) into ${m.name}'s inbox`);
}

export function clientThread(c: Client) {
  const cleanPhone = digits(c.phone);
  const jid = cleanPhone ? jidFor(cleanPhone) : `client.${c.id}@local`;
  const displayName = c.company ? `${c.name} (${c.company})` : c.name;
  return upsertThread({ jid, phone: cleanPhone, name: displayName, kind: "client", clientId: c.id });
}

/** Minimum cooldown between automatic WhatsApp messages to the same human member (prevents back-to-back chatter/loops). */
const MEMBER_AUTO_COOLDOWN_MS = 15 * 60_000;
/**
 * How long an automatic message with exactly the same wording as the last one is treated as a
 * repeat and skipped. It must stay well under a day: the daily check-in can read exactly like
 * yesterday's (a teammate with no open tasks), and with no window it was skipped every day.
 */
const DUPLICATE_WINDOW_MS = 60 * 60_000;
const MANUAL_KINDS = new Set<MessageKind>(["manual", "task", "progress", "payment"]);
/** Chitti's own chat replies are paced separately so a fresh message is never left on read. */
const SELF_REPLY_KINDS = new Set<MessageKind>(["auto_reply"]);

/**
 * Logs an outbound message first (so webhook echoes can be recognised), then delivers it.
 * All Chitti-authored messages pass through `sanitizeHumanText` so emojis, `-`, and `_` never leak.
 */
export async function sendTo(thread: Thread, text: string, kind: MessageKind, meta: MessageMeta = {}) {
  await ensureDb();
  // What you type in the dashboard goes out exactly as typed. Only Chitti's own wording is
  // passed through the WhatsApp sanitizer, which strips emoji, hyphens and star emphasis.
  const cleaned = kind === "manual" ? text.trim() : sanitizeHumanText(text);
  const body = (cleaned || text.trim()).slice(0, 4000);

  // Demo phone numbers are local sandbox threads: never reach real WhatsApp with them.
  const isDemoThread = isDemoPhone(thread.phone);

  // Anti-spam throttle for real human WhatsApp team members:
  // If Chitti already sent an automatic WhatsApp message to this human member recently, skip firing another automatic message.
  let throttled: "cooldown" | "repeat" | null = null;
  if (!isDemoThread && thread.kind === "member" && !MANUAL_KINDS.has(kind) && !SELF_REPLY_KINDS.has(kind)) {
    const [recentOut] = await db
      .select({ id: messages.id, content: messages.content, createdAt: messages.createdAt })
      .from(messages)
      .where(and(eq(messages.threadId, thread.id), eq(messages.direction, "out"), eq(messages.delivery, "sent")))
      .orderBy(desc(messages.id))
      .limit(1);
    if (recentOut) {
      const elapsed = Date.now() - new Date(recentOut.createdAt).getTime();
      if (elapsed < MEMBER_AUTO_COOLDOWN_MS) throttled = "cooldown";
      else if (elapsed < DUPLICATE_WINDOW_MS && recentOut.content.trim() === body.trim()) throttled = "repeat";
    }
  }

  const [msg] = await db
    .insert(messages)
    .values({ threadId: thread.id, direction: "out", kind, content: body, delivery: "pending", meta })
    .returning();

  let delivery = "skipped";
  let deliveryError: string | undefined;
  let phone2Error: string | undefined;
  if (isDemoThread) {
    delivery = "simulated";
  } else if (throttled) {
    delivery = "skipped";
    // Say why it was held back. Without a reason, every report on this message falls back to
    // "WhatsApp is not connected", and the owner goes looking for a connection problem that
    // is not there. The scheduler's reminder, sent a minute after the check-in, reads like that.
    deliveryError =
      throttled === "repeat"
        ? "Chitti sent them this same message less than an hour ago, so it was not sent again"
        : "Chitti sent them a message less than 15 minutes ago, so this one was held back";
  } else if (thread.jid.endsWith("@local")) deliveryError = "Add your own number in Settings if you want this on WhatsApp too";
  else {
    // One inbox here, optionally two WhatsApp numbers out there: a teammate's message goes to
    // both phones, so neither one misses a notification. It is still one row in this
    // conversation — delivery counts as sent when either number got it, and a failure of the
    // second is kept in meta instead of pretending nothing was sent.
    const jids = [thread.jid];
    if (thread.kind === "member" && thread.memberId) {
      const [mate] = await db
        .select({ phone: members.phone, phone2: members.phone2 })
        .from(members)
        .where(eq(members.id, thread.memberId))
        .limit(1);
      const phone2 = digits(mate?.phone2 ?? "");
      // Compare against the profile's current primary number (the thread row can lag behind),
      // so the second number is skipped whenever it would just duplicate the first send.
      if (phone2 && phone2 !== digits(mate?.phone || thread.phone)) jids.push(jidFor(phone2));
    }
    const results = await Promise.all(jids.map((jid) => sendWhatsAppText(jid, body)));
    const anySent = results.some((r) => r.ok);
    delivery = anySent ? "sent" : results.some((r) => r.skipped) ? "skipped" : "failed";
    deliveryError = results[0].error;
    if (results[1] && !results[1].ok) {
      phone2Error = results[1].error;
      console.error(
        `[chitti] the second WhatsApp number of ${thread.name || `+${thread.phone}`} did not get this message:`,
        phone2Error,
      );
    }
  }

  const finalMeta: MessageMeta = {
    ...meta,
    ...(deliveryError ? { deliveryError } : {}),
    ...(phone2Error ? { phone2Error } : {}),
  };
  const [updated] = await db
    .update(messages)
    .set({ delivery, meta: finalMeta })
    .where(eq(messages.id, msg.id))
    .returning();
  await db.update(threads).set({ lastMessageAt: new Date(), lastPreview: preview(body) }).where(eq(threads.id, thread.id));
  if (delivery === "failed") console.error("[chitti] WhatsApp delivery failed:", deliveryError);
  return updated;
}

/**
 * Sends to a team member, in their one conversation — which `sendTo` delivers to both of
 * their WhatsApp numbers when they have two, so a notification (check-in, reminder, task,
 * broadcast, kudos…) never reaches only one of the phones they carry. On Chitti's own number
 * (Option A) the very first message anyone receives carries a short introduction, so nobody
 * gets a confusing message from an unknown number.
 */
export async function sendToMember(m: Member, text: string, kind: MessageKind, meta?: MessageMeta) {
  const needsIntro = kind !== "intro" && !m.introducedAt && !m.lastMessageAt && !isDemoPhone(m.phone);
  const s = needsIntro ? await getSettings() : null;
  const body = s ? `${introLine(s)}\n\n${text}` : text;
  const msg = await sendTo(await memberThread(m), body, kind, meta);
  if (s && body !== text && msg.delivery === "sent") {
    m.introducedAt = new Date();
    await db.update(members).set({ introducedAt: m.introducedAt }).where(eq(members.id, m.id));
  }
  return msg;
}

export async function sendToOwner(s: Settings, text: string, kind: MessageKind, meta?: MessageMeta) {
  return sendTo(await ownerThread(s), text, kind, meta);
}

export async function sendToClient(c: Client, text: string, kind: MessageKind, meta?: MessageMeta) {
  const thread = await clientThread(c);
  const msg = await sendTo(thread, text, kind, meta);
  await db.update(clients).set({ lastContactAt: new Date() }).where(eq(clients.id, c.id));
  return msg;
}

/** How many WhatsApp conversations are still waiting on a reply (used by the top bar badge). */
export async function attentionCount(): Promise<number> {
  await ensureDb();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(threads)
    .where(eq(threads.needsAttention, true));
  return row?.n ?? 0;
}

export async function activeMembers() {
  await ensureDb();
  return db.select().from(members).where(eq(members.active, true)).orderBy(asc(members.name));
}

export async function activeClients() {
  await ensureDb();
  return db.select().from(clients).where(eq(clients.active, true)).orderBy(asc(clients.name));
}

// ---------- Daily report ----------

export type MergedUpdate = { completed: string; inProgress: string; blockers: string; status: UpdateStatus };
export type MemberDay = {
  member: Member;
  checkin: Checkin | null;
  updates: Update[];
  merged: MergedUpdate | null;
  openTasks: TaskWithAssignee[];
  quality: number | null;
  onLeave: boolean;
};
export type TaskWithAssignee = Task & {
  assigneeName: string | null;
  assigneeAvatar?: string | null;
  /** Everyone the task is assigned to, lead first. Empty when unassigned. */
  assignees: TaskAssigneeRef[];
};
export type TaskAssigneeRef = { id: number; name: string; avatar?: string | null };

/** The assignee set as the dashboard sends it: unique, valid member ids, the first one is the lead. */
export function normalizeAssigneeIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const ids = raw.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return [...new Set(ids)].slice(0, 12);
}

/** task id → every member it is assigned to. Rows from before the set existed fall back to the lead. */
export async function assigneesByTask(taskIds: number[]): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>();
  if (!taskIds.length) return map;
  await ensureDb();
  const rows = await db
    .select({ taskId: taskAssignees.taskId, memberId: taskAssignees.memberId, createdAt: taskAssignees.createdAt })
    .from(taskAssignees)
    .where(inArray(taskAssignees.taskId, taskIds))
    .orderBy(asc(taskAssignees.id));
  for (const r of rows) {
    const list = map.get(r.taskId) ?? [];
    if (!list.includes(r.memberId)) list.push(r.memberId);
    map.set(r.taskId, list);
  }
  return map;
}

/** Replaces a task's assignee set. Callers keep `tasks.assignee_id` equal to the first id. */
export async function setTaskAssignees(taskId: number, memberIds: number[]) {
  await ensureDb();
  await db.delete(taskAssignees).where(eq(taskAssignees.taskId, taskId));
  if (memberIds.length) {
    await db.insert(taskAssignees).values(memberIds.map((memberId) => ({ taskId, memberId }))).onConflictDoNothing();
  }
}

/**
 * "This member's tasks": the ones they lead plus the ones they share with others. Used by
 * everything that asks a person about their work, so a shared task is never invisible to
 * half of the people on it.
 */
export async function memberTaskCondition(memberId: number, openOnly = true) {
  await ensureDb();
  const shared = await db
    .select({ taskId: taskAssignees.taskId })
    .from(taskAssignees)
    .innerJoin(tasks, eq(tasks.id, taskAssignees.taskId))
    .where(and(eq(taskAssignees.memberId, memberId), openOnly ? ne(tasks.status, "done") : undefined));
  const ids = shared.map((r) => r.taskId).filter((id) => id);
  return or(eq(tasks.assigneeId, memberId), ids.length ? inArray(tasks.id, ids) : undefined)!;
}

/** Task rows from any query, each with the full assignee list attached (lead first). */
export async function attachAssignees<T extends { id: number; assigneeId: number | null; assigneeName: string | null; assigneeAvatar?: string | null }>(
  rows: T[],
): Promise<(T & { assignees: TaskAssigneeRef[] })[]> {
  const map = await assigneesByTask(rows.map((r) => r.id));
  const ids = [...new Set(rows.flatMap((r) => map.get(r.id) ?? (r.assigneeId ? [r.assigneeId] : [])))];
  await ensureDb();
  const team = ids.length ? await db.select({ id: members.id, name: members.name, avatar: members.avatar }).from(members).where(inArray(members.id, ids)) : [];
  const byId = new Map(team.map((m) => [m.id, m]));
  return rows.map((r) => {
    const set = map.get(r.id) ?? (r.assigneeId ? [r.assigneeId] : []);
    const refs: TaskAssigneeRef[] = set.map((id) => byId.get(id)).filter((m): m is NonNullable<typeof m> => Boolean(m));
    if (!refs.length && r.assigneeId && r.assigneeName) refs.push({ id: r.assigneeId, name: r.assigneeName, avatar: r.assigneeAvatar ?? null });
    return { ...r, assignees: refs };
  });
}

/** Names and pictures for the assignee refs on a task row, lead first. */
export async function assigneeRefs(ids: number[], lead: TaskAssigneeRef | null): Promise<TaskAssigneeRef[]> {
  if (!ids.length) return lead ? [lead] : [];
  await ensureDb();
  const rows = await db
    .select({ id: members.id, name: members.name, avatar: members.avatar })
    .from(members)
    .where(inArray(members.id, ids));
  const byId = new Map(rows.map((r) => [r.id, r]));
  // The set is stored in insertion order, so the lead (added first) stays first.
  return ids.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
}
export type DayReport = {
  date: string;
  workday: boolean;
  members: MemberDay[];
  submitted: MemberDay[];
  missing: MemberDay[];
  blocked: MemberDay[];
  onLeave: MemberDay[];
  openTasks: TaskWithAssignee[];
  overdue: TaskWithAssignee[];
  dueSoon: TaskWithAssignee[];
  doneToday: TaskWithAssignee[];
  pendingFollowups: Followup[];
  inbox: { messages: number; contacts: number; attention: Thread[] };
  /** What Chitti noticed in today's team chat and the owner has not dealt with yet. */
  chatSignals: ChatNoteView[];
};

export async function getDayReport(s: Settings, date: string): Promise<DayReport> {
  await ensureDb();
  const since = new Date(Date.now() - 24 * 3600_000);
  const [team, cks, ups, open, done, contactThreads, inboxCount, dueFollowups] = await Promise.all([
    activeMembers(),
    db.select().from(checkins).where(eq(checkins.date, date)),
    db.select().from(updates).where(eq(updates.date, date)).orderBy(asc(updates.id)),
    db
      .select({ task: tasks, assigneeName: members.name, assigneeAvatar: members.avatar })
      .from(tasks)
      .leftJoin(members, eq(members.id, tasks.assigneeId))
      .where(ne(tasks.status, "done"))
      .orderBy(asc(tasks.dueDate), asc(tasks.id)),
    db
      .select({ task: tasks, assigneeName: members.name, assigneeAvatar: members.avatar })
      .from(tasks)
      .leftJoin(members, eq(members.id, tasks.assigneeId))
      .where(eq(tasks.completedDate, date)),
    db
      .select()
      .from(threads)
      .where(and(inArray(threads.kind, ["contact", "client"]), gte(threads.lastMessageAt, since)))
      .orderBy(desc(threads.lastMessageAt))
      .limit(30),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(messages)
      .innerJoin(threads, eq(threads.id, messages.threadId))
      .where(and(inArray(threads.kind, ["contact", "client"]), eq(messages.direction, "in"), gte(messages.createdAt, since))),
    db
      .select()
      .from(followups)
      .where(eq(followups.status, "pending"))
      .orderBy(asc(followups.dueDate), asc(followups.dueTime))
      .limit(20),
  ]);

  // Who is on each task, so a shared task shows every name and counts for each of them.
  const assigneeMap = await assigneesByTask([...open.map((r) => r.task.id), ...done.map((r) => r.task.id)]);
  const memberRows = await db.select({ id: members.id, name: members.name, avatar: members.avatar }).from(members);
  const memberById = new Map(memberRows.map((m) => [m.id, m]));
  const toTask = (r: { task: Task; assigneeName: string | null; assigneeAvatar?: string | null }): TaskWithAssignee => {
    const ids = assigneeMap.get(r.task.id) ?? (r.task.assigneeId ? [r.task.assigneeId] : []);
    const refs: TaskAssigneeRef[] = ids.map((id) => memberById.get(id)).filter((m): m is NonNullable<typeof m> => Boolean(m));
    const leadId = r.task.assigneeId;
    const leadName = r.assigneeName;
    if (!refs.length && leadName && leadId) refs.push({ id: leadId, name: leadName, avatar: r.assigneeAvatar ?? null });
    return { ...r.task, assigneeName: r.assigneeName, assigneeAvatar: r.assigneeAvatar, assignees: refs };
  };
  const openTasks = open.map(toTask);
  const memberDays: MemberDay[] = team.map((member) => {
    const list = ups.filter((u) => u.memberId === member.id);
    const latest = list[list.length - 1];
    const onLeave = isMemberOnLeave(member, date);
    return {
      member,
      checkin: cks.find((c) => c.memberId === member.id) ?? null,
      updates: list,
      merged: latest
        ? { completed: latest.completed, inProgress: latest.inProgress, blockers: latest.blockers, status: latest.status }
        : null,
      openTasks: openTasks.filter((t) => t.assigneeId === member.id || t.assignees.some((a) => a.id === member.id)),
      quality: latest?.quality ?? null,
      onLeave,
    };
  });
  const tomorrow = addDays(date, 1);
  const chatSignals = await chatSignalsForDay(date, s.timezone);
  return {
    date,
    workday: parseWorkdays(s.workdays).includes(weekdayOf(date)),
    members: memberDays,
    submitted: memberDays.filter((d) => d.merged),
    missing: memberDays.filter((d) => !d.merged && !d.onLeave),
    blocked: memberDays.filter((d) => d.merged?.status === "Blocked"),
    onLeave: memberDays.filter((d) => d.onLeave),
    openTasks,
    overdue: openTasks.filter((t) => t.dueDate && t.dueDate < date),
    dueSoon: openTasks.filter((t) => t.dueDate && t.dueDate >= date && t.dueDate <= tomorrow),
    doneToday: done.map(toTask),
    pendingFollowups: dueFollowups,
    inbox: {
      messages: inboxCount[0]?.n ?? 0,
      contacts: contactThreads.length,
      attention: contactThreads.filter((t) => t.needsAttention),
    },
    chatSignals,
  };
}

// ---------- Validation ----------

export function validateMember(
  body: Record<string, unknown>,
  partial = false,
  timezone = "",
): { data: Partial<typeof members.$inferInsert> } | { error: string } {
  const out: Partial<typeof members.$inferInsert> = {};
  if (body.name !== undefined || !partial) {
    const v = typeof body.name === "string" ? body.name.trim() : "";
    if (!v) return { error: "Name is required" };
    out.name = v.slice(0, 80);
  }
  if (body.phone !== undefined || !partial) {
    const p = normalizePhone(typeof body.phone === "string" ? body.phone : "", timezone);
    const err = phoneError(p);
    if (err) return { error: err };
    out.phone = p;
  }
  if (body.phone2 !== undefined) {
    // Optional: blank clears the second number, anything else must be a real number of its own.
    const raw = typeof body.phone2 === "string" ? body.phone2.trim() : "";
    if (!raw) {
      out.phone2 = "";
    } else {
      const p2 = normalizePhone(raw, timezone);
      const err = phoneError(p2);
      if (err) return { error: `Second WhatsApp number: ${err}` };
      if (out.phone && samePhone(out.phone, p2)) {
        return { error: "The second WhatsApp number must be different from the first one" };
      }
      out.phone2 = p2;
    }
  }
  if (body.avatar !== undefined) {
    const avatar = normalizeAvatar(body.avatar);
    if ("error" in avatar) return { error: avatar.error };
    out.avatar = avatar.value;
  }
  if (typeof body.role === "string") out.role = body.role.trim().slice(0, 80);
  if (typeof body.department === "string") out.department = body.department.trim().slice(0, 60) || "General";
  if (body.experienceYears !== undefined) {
    const yrs = Number(body.experienceYears);
    if (Number.isFinite(yrs) && yrs >= 0 && yrs <= 60) out.experienceYears = Math.round(yrs);
  }
  if (typeof body.keyStrengths === "string") out.keyStrengths = body.keyStrengths.trim().slice(0, 320);
  if (typeof body.responsibilities === "string") out.responsibilities = body.responsibilities.trim().slice(0, 1000);
  if (typeof body.active === "boolean") out.active = body.active;
  if (body.leaveUntil !== undefined) {
    const d = typeof body.leaveUntil === "string" ? body.leaveUntil.trim() : "";
    out.leaveUntil = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
  }
  if (typeof body.leaveReason === "string") out.leaveReason = body.leaveReason.trim().slice(0, 240);
  return { data: out };
}

/**
 * A second number must be free: not the member's own first number, and not another teammate's
 * first or second number. Returns the error to show, or null when it can be saved.
 */
/**
 * A primary number must not collide with anyone's second number (the database only guards
 * each column against its own), or one WhatsApp number would belong to two profiles:
 * notifications cross over and replies get attributed to the wrong teammate.
 */
export async function phoneCrossConflict(phone: string, selfId?: number): Promise<string | null> {
  const p = digits(phone);
  if (!p) return null;
  await ensureDb();
  const rows = await db
    .select({ id: members.id, name: members.name, phone2: members.phone2 })
    .from(members);
  const self = rows.find((r) => r.id === selfId);
  if (self?.phone2 && samePhone(self.phone2, p)) return "The first WhatsApp number must be different from the second one";
  const other = rows.find((r) => r.id !== selfId && r.phone2 && samePhone(r.phone2, p));
  if (other) return `That WhatsApp number is already on ${other.name}'s second number`;
  return null;
}

export async function phone2Conflict(phone2: string, selfId?: number): Promise<string | null> {
  const p = digits(phone2);
  if (!p) return null;
  await ensureDb();
  const rows = await db
    .select({ id: members.id, name: members.name, phone: members.phone, phone2: members.phone2 })
    .from(members);
  const self = rows.find((r) => r.id === selfId);
  if (self && samePhone(self.phone, p)) return "The second WhatsApp number must be different from the first one";
  const other = rows.find((r) => r.id !== selfId && (samePhone(r.phone, p) || (r.phone2 ? samePhone(r.phone2, p) : false)));
  if (other) return `That WhatsApp number is already on ${other.name}'s profile`;
  return null;
}

/** True only for a real calendar date written as YYYY-MM-DD. */
export function isRealIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  return isRealDate(y, m, d);
}

export function validateTask(
  body: Record<string, unknown>,
  partial = false,
): { data: Partial<typeof tasks.$inferInsert> } | { error: string } {
  const out: Partial<typeof tasks.$inferInsert> = {};
  if (body.title !== undefined || !partial) {
    const v = typeof body.title === "string" ? body.title.trim() : "";
    if (!v) return { error: "Task title is required" };
    out.title = v.slice(0, 200);
  }
  if (typeof body.description === "string") {
    const description = body.description.trim();
    // Long notes are normal (meeting notes, acceptance criteria). Anything past this is refused
    // out loud rather than quietly cut in half.
    if (description.length > 8000) {
      return { error: "That description is too long — keep it under 8000 characters." };
    }
    out.description = description;
  }
  if (body.resources !== undefined) {
    // The "Resource" section: a short list of named links. Refused out loud when a title or a
    // URL is missing, so a half-filled row never lands on the task.
    if (!Array.isArray(body.resources)) return { error: "Resources must be a list of title-and-URL pairs." };
    if (body.resources.length > 25) return { error: "Keep it to 25 resources or fewer on one task." };
    const list: TaskResource[] = [];
    for (const item of body.resources) {
      const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const title = typeof r.title === "string" ? r.title.trim().slice(0, 200) : "";
      const url = typeof r.url === "string" ? r.url.trim().slice(0, 2000) : "";
      if (!title || !url) return { error: "Every resource needs both a title and a URL." };
      if (!/^https?:\/\/\S+$/i.test(url)) {
        return { error: `Resource links must start with http:// or https:// — check "${title}".` };
      }
      list.push({ title, url });
    }
    out.resources = list;
  }
  if (Array.isArray(body.assigneeIds)) {
    // The whole set; the first name is the lead the board and the briefs show.
    const ids = normalizeAssigneeIds(body.assigneeIds);
    if (ids.some((n) => !Number.isInteger(n) || n <= 0)) return { error: "Unknown teammate in the assignee list" };
    out.assigneeId = ids[0] ?? null;
  } else if (body.assigneeId !== undefined) {
    const n = Number(body.assigneeId);
    out.assigneeId = body.assigneeId === null || body.assigneeId === "" || !Number.isInteger(n) || n <= 0 ? null : n;
  }
  if (body.clientId !== undefined) {
    const n = Number(body.clientId);
    out.clientId = body.clientId === null || body.clientId === "" || !Number.isInteger(n) || n <= 0 ? null : n;
  }
  if (body.projectId !== undefined) {
    const n = Number(body.projectId);
    out.projectId = body.projectId === null || body.projectId === "" || !Number.isInteger(n) || n <= 0 ? null : n;
  }
  if (body.milestoneId !== undefined) {
    const n = Number(body.milestoneId);
    out.milestoneId = body.milestoneId === null || body.milestoneId === "" || !Number.isInteger(n) || n <= 0 ? null : n;
  }
  if (body.dueDate !== undefined) {
    const d = typeof body.dueDate === "string" ? body.dueDate.trim() : "";
    if (!d) {
      out.dueDate = null;
    } else if (!isRealIsoDate(d)) {
      return { error: "Due date must be a real date, like 2026-12-05." };
    } else {
      out.dueDate = d;
    }
  }
  if (typeof body.priority === "string" && body.priority.trim()) {
    if (!(PRIORITIES as readonly string[]).includes(body.priority)) {
      return { error: `Priority must be one of: ${PRIORITIES.join(", ")}.` };
    }
    out.priority = body.priority as Priority;
  }
  if (typeof body.status === "string" && body.status.trim()) {
    if (!(TASK_STATUSES as readonly string[]).includes(body.status)) {
      return { error: `Status must be one of: ${TASK_STATUSES.join(", ")}.` };
    }
    out.status = body.status as TaskStatus;
  }
  if (typeof body.repeatKind === "string" && body.repeatKind.trim()) {
    if (!(REPEAT_KINDS as readonly string[]).includes(body.repeatKind)) {
      return { error: `Repeat must be one of: ${REPEAT_KINDS.join(", ")}.` };
    }
    out.repeatKind = body.repeatKind as RepeatKind;
  }
  if (typeof body.lastNote === "string") {
    out.lastNote = body.lastNote.trim().slice(0, 500) || null;
  }
  return { data: out };
}
