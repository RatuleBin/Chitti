/** Profile pictures are small square data URLs (the browser resizes them before upload). */

const AVATAR_MAX_CHARS = 200_000; // ~150 KB of base64 — a 256px photo is normally 15–40 KB
const DATA_URL = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/;

/** Accepts a data URL, or "" / null / undefined to remove the picture. */
export function normalizeAvatar(raw: unknown): { value: string } | { error: string } {
  if (raw === null || raw === undefined || raw === "") return { value: "" };
  if (typeof raw !== "string") return { error: "That picture could not be read — try another file." };
  const match = DATA_URL.exec(raw.trim());
  if (!match) return { error: "Use a PNG, JPG or WebP picture." };
  if (raw.length > AVATAR_MAX_CHARS) return { error: "That picture is too large — use one under 150 KB." };
  return { value: raw.trim() };
}
