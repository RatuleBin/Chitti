import { and, asc, desc, eq, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { ownerNotes, type OwnerNote } from "@/db/schema";
import { formatNoteDate, normalizeRemindDate, NOTE_REMINDER_MINUTES } from "./note-dates";
import { firstName, logActivity, sendToOwner } from "./data";
import type { Settings } from "@/db/schema";
import type { ZonedNow } from "./time";

export type { OwnerNote };
export { formatNoteDate, NOTE_REMINDER_MINUTES };

export const NOTE_LIMITS = { title: 160, body: 5000, tags: 8, tagLength: 30 } as const;

export type OwnerNoteInput = {
  title: string;
  body: string;
  tags: string;
  pinned: boolean;
  done: boolean;
  /** Owner-local date "YYYY-MM-DD" to message the owner with this note; "" = no reminder. */
  remindOn: string;
};

function clean(raw: unknown): string {
  return typeof raw === "string"
    ? raw
        .replace(/\u0000/g, "")
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((line) => line.trimEnd())
        .join("\n")
        .trim()
    : "";
}

/** "Lead, follow up, lead" → "Lead, follow up" — trimmed, de-duplicated, bounded. */
export function normalizeTags(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n]/)) {
    const tag = part.trim().slice(0, NOTE_LIMITS.tagLength);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= NOTE_LIMITS.tags) break;
  }
  return out.join(", ");
}

export function parseTags(tags: string | null | undefined): string[] {
  return (tags ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * The first line of what the owner typed is the title; everything after it is the body.
 * With `partial`, only the fields that are present are checked and returned.
 */
export function validateOwnerNote(
  body: Record<string, unknown>,
  partial = false,
): { data: Partial<OwnerNoteInput> } | { error: string } {
  const data: Partial<OwnerNoteInput> = {};

  if (!partial || body.title !== undefined) {
    const title = clean(body.title);
    if (!title) return { error: "Write a few words first — the first line is the title." };
    if (title.length > NOTE_LIMITS.title) {
      return { error: `Keep the title under ${NOTE_LIMITS.title} characters and put the rest in the details.` };
    }
    data.title = title.split("\n")[0];
  }
  if (body.body !== undefined) {
    const detail = clean(body.body);
    if (detail.length > NOTE_LIMITS.body) return { error: "That note is too long to save." };
    data.body = detail;
  }
  if (body.tags !== undefined) data.tags = normalizeTags(body.tags);
  if (typeof body.pinned === "boolean") data.pinned = body.pinned;
  if (typeof body.done === "boolean") data.done = body.done;
  if (body.remindOn !== undefined) {
    const date = normalizeRemindDate(body.remindOn);
    if ("error" in date) return { error: date.error };
    data.remindOn = date.value;
  }

  if (partial && Object.keys(data).length === 0) return { error: "Nothing to update." };
  return { data };
}

/**
 * Pinned first, then notes with the nearest date (the next thing to remember), then most recently touched.
 */
export async function listOwnerNotes(): Promise<OwnerNote[]> {
  await ensureDb();
  const dated = sql`case when ${ownerNotes.remindOn} = '' then 1 else 0 end`;
  return db
    .select()
    .from(ownerNotes)
    .orderBy(
      desc(ownerNotes.pinned),
      sql`case when ${ownerNotes.remindOn} = '' then null else ${ownerNotes.remindOn} end`,
      dated,
      desc(ownerNotes.updatedAt),
      desc(ownerNotes.id),
    );
}

export async function createOwnerNote(input: Partial<OwnerNoteInput>): Promise<OwnerNote> {
  await ensureDb();
  const done = input.done ?? false;
  const [row] = await db
    .insert(ownerNotes)
    .values({
      title: input.title ?? "",
      body: input.body ?? "",
      tags: input.tags ?? "",
      pinned: input.pinned ?? false,
      done,
      doneAt: done ? new Date() : null,
      remindOn: input.remindOn ?? "",
    })
    .returning();
  return row;
}

export async function updateOwnerNote(id: number, patch: Partial<OwnerNoteInput>): Promise<OwnerNote | null> {
  await ensureDb();
  const values: Partial<typeof ownerNotes.$inferInsert> = { ...patch, updatedAt: new Date() };
  if (patch.done !== undefined) values.doneAt = patch.done ? new Date() : null;
  // A new date re-arms the reminder: it goes out again on that morning.
  if (patch.remindOn !== undefined) values.remindedAt = null;
  const [row] = await db.update(ownerNotes).set(values).where(eq(ownerNotes.id, id)).returning();
  return row ?? null;
}

/**
 * The owner's own memory: on the morning of a dated note, message them with it — once per date.
 * Runs every minute from the scheduler. Notes marked done never remind; a note whose date passed
 * while the server was off still goes out when the server is back (late beats never).
 */
export async function sendDueNoteReminders(s: Settings, now: ZonedNow): Promise<number> {
  await ensureDb();
  // Before 9:00 only catch up on dates that were missed; from 9:00, today's notes are due too.
  const morning = now.minutes >= NOTE_REMINDER_MINUTES;
  const due = await db
    .select()
    .from(ownerNotes)
    .where(
      and(
        eq(ownerNotes.done, false),
        ne(ownerNotes.remindOn, ""),
        lte(ownerNotes.remindOn, now.date),
        isNull(ownerNotes.remindedAt),
        morning ? undefined : lt(ownerNotes.remindOn, now.date),
      ),
    )
    .orderBy(asc(ownerNotes.remindOn), asc(ownerNotes.id))
    .limit(10);

  let sent = 0;
  for (const note of due) {
    const late = note.remindOn < now.date ? ` (planned for ${formatNoteDate(note.remindOn)})` : "";
    const lines = [`Reminder from your notes${late}:`, "", note.title];
    const detail = note.body.trim().slice(0, 1200);
    if (detail) lines.push("", detail);
    if (note.tags) lines.push("", `Tags: ${note.tags}`);
    const message = await sendToOwner(s, lines.join("\n"), "reminder", { ownerNoteId: note.id });
    // Marked on the first attempt, delivered or not: an undelivered reminder still sits in the
    // owner's inbox thread for a manual retry, and nobody wants one attempt per minute.
    await db.update(ownerNotes).set({ remindedAt: new Date() }).where(eq(ownerNotes.id, note.id));
    if (message.delivery === "sent" || message.delivery === "simulated") sent += 1;
  }
  if (due.length) {
    await logActivity("owner", `Owner note reminder${due.length > 1 ? "s" : ""}: ${due.length} due, ${sent} sent`);
  }
  return sent;
}

export async function deleteOwnerNote(id: number): Promise<boolean> {
  await ensureDb();
  const rows = await db.delete(ownerNotes).where(eq(ownerNotes.id, id)).returning({ id: ownerNotes.id });
  return rows.length > 0;
}
