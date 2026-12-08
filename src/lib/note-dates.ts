/**
 * Pure date helpers for Owner notes. Kept apart from `owner-notes.ts` so the browser bundle can
 * use them without pulling in the database and WhatsApp code that lives next door.
 */

/** Dated notes go out at 9:00 in the owner's morning, not in the middle of the night. */
export const NOTE_REMINDER_MINUTES = 9 * 60;

/** "9:00" — shown wherever the UI promises a reminder time. */
export const NOTE_REMINDER_TIME = `${Math.floor(NOTE_REMINDER_MINUTES / 60)}:${String(NOTE_REMINDER_MINUTES % 60).padStart(2, "0")}`;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Accepts "YYYY-MM-DD" (a real calendar date), or null / undefined / "" to clear it.
 * Shared by the API (body field) and anything else that needs to trust a date string.
 */
export function normalizeRemindDate(raw: unknown): { value: string } | { error: string } {
  if (raw === null || raw === undefined || raw === "") return { value: "" };
  if (typeof raw !== "string") return { error: "The reminder date should be a day like 2026-02-18." };
  const value = raw.trim();
  if (!ISO_DATE.test(value)) return { error: "Pick a proper day for the reminder, or leave it empty." };
  const [y, m, d] = value.split("-").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    return { error: "That day does not exist in the calendar — check the date." };
  }
  return { value };
}

/** "2026-02-18" → "18 Feb", read as a calendar date regardless of the viewer's time zone. */
export function formatNoteDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}
