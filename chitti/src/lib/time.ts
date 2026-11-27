/** Timezone-aware date helpers (dates are local "YYYY-MM-DD" strings in the owner's timezone). */
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const FULL_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export function isValidTimezone(tz: string) {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const safeZone = (tz: string) => (isValidTimezone(tz) ? tz : "UTC");

export type ZonedNow = { date: string; minutes: number; weekday: number; time: string };

export function zonedNow(tz: string, at: Date = new Date()): ZonedNow {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: safeZone(tz),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: hour * 60 + minute,
    weekday: WEEKDAYS.indexOf(get("weekday")),
    time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

export function parseHHMM(v: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((v || "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

export function formatDay(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export function parseWorkdays(v: string): number[] {
  return (v || "")
    .split(",")
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
}

/** "0,1,2,3,4" → "Sun–Thu"; "1,3,5" → "Mon, Wed, Fri"; all days → "every day". */
export function formatWorkdays(v: string): string {
  const days = Array.from(new Set(parseWorkdays(v))).sort((a, b) => a - b);
  if (!days.length) return "no days";
  if (days.length === 7) return "every day";
  const contiguous = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  if (contiguous && days.length >= 3) return `${WEEKDAYS[days[0]]}–${WEEKDAYS[days[days.length - 1]]}`;
  return days.map((d) => WEEKDAYS[d]).join(", ");
}

export function formatClock(d: Date | string, tz: string) {
  return new Date(d).toLocaleTimeString("en-GB", { timeZone: safeZone(tz), hour: "2-digit", minute: "2-digit" });
}

export const greetingFor = (minutes: number) =>
  minutes < 720 ? "Good morning" : minutes < 1020 ? "Good afternoon" : "Good evening";

/** Parses "today", "tomorrow", "friday", "next monday", "in 3 days" or "YYYY-MM-DD". */
export function parseDue(input: string, today: string): string | null {
  const s = (input || "").trim().toLowerCase().replace(/[.!]+$/, "");
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (["today", "tonight", "eod", "end of day"].includes(s)) return today;
  if (s === "tomorrow") return addDays(today, 1);
  const inDays = /^in\s+(\d{1,3})\s+days?$/.exec(s);
  if (inDays) return addDays(today, Number(inDays[1]));
  if (/^(next\s+)?week$/.test(s)) return addDays(today, 7);
  const name = s.replace(/^(next|this|on)\s+/, "");
  if (name.length >= 3) {
    const idx = FULL_DAYS.findIndex((d) => d.startsWith(name.slice(0, 3)));
    if (idx >= 0) {
      const diff = (idx - weekdayOf(today) + 7) % 7 || 7;
      return addDays(today, diff);
    }
  }
  return null;
}
