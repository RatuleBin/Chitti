import { desc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { ownerNotes, type OwnerNote } from "@/db/schema";

export type { OwnerNote };

export const NOTE_LIMITS = { title: 160, body: 5000, tags: 8, tagLength: 30 } as const;

export type OwnerNoteInput = {
  title: string;
  body: string;
  tags: string;
  pinned: boolean;
  done: boolean;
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

  if (partial && Object.keys(data).length === 0) return { error: "Nothing to update." };
  return { data };
}

/** Pinned first, then most recently touched. */
export async function listOwnerNotes(): Promise<OwnerNote[]> {
  await ensureDb();
  return db.select().from(ownerNotes).orderBy(desc(ownerNotes.pinned), desc(ownerNotes.updatedAt), desc(ownerNotes.id));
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
    })
    .returning();
  return row;
}

export async function updateOwnerNote(id: number, patch: Partial<OwnerNoteInput>): Promise<OwnerNote | null> {
  await ensureDb();
  const values: Partial<typeof ownerNotes.$inferInsert> = { ...patch, updatedAt: new Date() };
  if (patch.done !== undefined) values.doneAt = patch.done ? new Date() : null;
  const [row] = await db.update(ownerNotes).set(values).where(eq(ownerNotes.id, id)).returning();
  return row ?? null;
}

export async function deleteOwnerNote(id: number): Promise<boolean> {
  await ensureDb();
  const rows = await db.delete(ownerNotes).where(eq(ownerNotes.id, id)).returning({ id: ownerNotes.id });
  return rows.length > 0;
}
