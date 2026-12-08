/** Timezone-aware date helpers (dates are local "YYYY-MM-DD" strings in the owner's timezone). */
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const FULL_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** True only for a date that exists on the calendar (rejects 2026-02-30, 2026-13-01, ...). */
export function isRealDate(y: number, m: number, d: number) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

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

export type RepeatKind = "none" | "daily" | "weekly" | "monthly";
export const REPEAT_KINDS: RepeatKind[] = ["none", "daily", "weekly", "monthly"];
export const REPEAT_LABEL: Record<RepeatKind, string> = {
  none: "Doesn't repeat",
  daily: "Every day",
  weekly: "Every week",
  monthly: "Every month",
};

function addMonths(date: string, months: number) {
  const [y, m, d] = date.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1, 12));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

/**
 * Next occurrence of a repeating task. Late completions keep stepping forward so the
 * follow-up lands in the future instead of arriving already overdue.
 */
export function nextRepeatDate(dueDate: string, kind: RepeatKind, today: string): string {
  if (kind === "none") return dueDate;
  const step = (date: string) =>
    kind === "daily" ? addDays(date, 1) : kind === "weekly" ? addDays(date, 7) : addMonths(date, 1);
  let next = step(dueDate);
  for (let i = 0; i < 400 && next < today; i += 1) next = step(next);
  return next;
}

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

/** "0,1,2,3,4" → "Sun to Thu"; "1,3,5" → "Mon, Wed, Fri"; all days → "every day". */
export function formatWorkdays(v: string): string {
  const days = Array.from(new Set(parseWorkdays(v))).sort((a, b) => a - b);
  if (!days.length) return "no days";
  if (days.length === 7) return "every day";
  const contiguous = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  if (contiguous && days.length >= 3) return `${WEEKDAYS[days[0]]} to ${WEEKDAYS[days[days.length - 1]]}`;
  return days.map((d) => WEEKDAYS[d]).join(", ");
}

export function formatClock(d: Date | string, tz: string) {
  return new Date(d).toLocaleTimeString("en-GB", { timeZone: safeZone(tz), hour: "2-digit", minute: "2-digit" });
}

export const greetingFor = (minutes: number) =>
  minutes < 300 ? "Hello" : minutes < 720 ? "Good morning" : minutes < 1020 ? "Good afternoon" : "Good evening";

/** Parses "today", "tomorrow", "friday", "next monday", "in 3 days" or "YYYY-MM-DD". */
export function parseDue(input: string, today: string): string | null {
  const s = (input || "").trim().toLowerCase().replace(/[.!]+$/, "");
  if (!s) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) return isRealDate(Number(iso[1]), Number(iso[2]), Number(iso[3])) ? s : null;
  if (["today", "tonight", "eod", "end of day"].includes(s)) return today;
  if (s === "tomorrow" || s === "tmrw" || s === "tmr") return addDays(today, 1);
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

/** Parses natural clock phrases like "4pm", "4:30 pm", "16:00", "in 2 hours", "in 30 mins". */
export function parseTimeExpr(
  input: string,
  now: ZonedNow,
): { date: string; time: string } {
  const s = (input || "").trim().toLowerCase();
  const inMin = /\bin\s+(\d{1,3})\s*(?:m|min|mins|minutes?)\b/.exec(s);
  if (inMin) {
    const total = now.minutes + Number(inMin[1]);
    const extraDays = Math.floor(total / 1440);
    const rem = total % 1440;
    const hh = String(Math.floor(rem / 60)).padStart(2, "0");
    const mm = String(rem % 60).padStart(2, "0");
    return { date: extraDays ? addDays(now.date, extraDays) : now.date, time: `${hh}:${mm}` };
  }
  const inHr = /\bin\s+(\d{1,2})\s*(?:h|hr|hrs|hours?)\b/.exec(s);
  if (inHr) {
    const total = now.minutes + Number(inHr[1]) * 60;
    const extraDays = Math.floor(total / 1440);
    const rem = total % 1440;
    const hh = String(Math.floor(rem / 60)).padStart(2, "0");
    const mm = String(rem % 60).padStart(2, "0");
    return { date: extraDays ? addDays(now.date, extraDays) : now.date, time: `${hh}:${mm}` };
  }

  let date = now.date;
  if (/\btomorrow|tmrw|tmr\b/.test(s)) date = addDays(now.date, 1);
  else {
    for (const dayName of FULL_DAYS) {
      if (new RegExp(`\\b${dayName}\\b`).test(s)) {
        date = parseDue(dayName, now.date) ?? now.date;
        break;
      }
    }
  }

  const ampm = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/.exec(s);
  let time = "10:00";
  if (ampm) {
    let h = Number(ampm[1]) % 12;
    if (ampm[3] === "pm") h += 12;
    const m = Number(ampm[2] ?? "0");
    time = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  } else {
    const hhmm = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(s);
    if (hhmm) {
      time = `${String(Number(hhmm[1])).padStart(2, "0")}:${hhmm[2]}`;
    } else if (/\bmorning\b/.test(s)) {
      time = "09:30";
    } else if (/\bafternoon\b/.test(s)) {
      time = "14:30";
    } else if (/\bevening|tonight\b/.test(s)) {
      time = "18:30";
    } else if (date === now.date) {
      const next = Math.min(1439, now.minutes + 60);
      time = `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`;
    }
  }

  const mins = parseHHMM(time) ?? 600;
  if (date === now.date && mins <= now.minutes && (ampm || /\b([01]?\d|2[0-3]):([0-5]\d)\b/.test(s))) {
    date = addDays(now.date, 1);
  }
  return { date, time };
}

const MONTH_KEYS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad2 = (n: string | number) => String(Number(n)).padStart(2, "0");

/**
 * One date parser for everything a human or an old import might hand us:
 * "2026-12-05", "2026/12/5", "Dec 5, 2026", "5 Dec 2026", "5 December 2026".
 * Returns the canonical YYYY-MM-DD, or null when it cannot be understood.
 */
export function parseDateish(input: string | null | undefined): string | null {
  if (!input) return null;
  const value = input.trim();
  if (!value) return null;

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (iso) {
    return isRealDate(Number(iso[1]), Number(iso[2]), Number(iso[3])) ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
  }

  const slashed = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(value);
  if (slashed) {
    return isRealDate(Number(slashed[1]), Number(slashed[2]), Number(slashed[3]))
      ? `${slashed[1]}-${pad2(slashed[2])}-${pad2(slashed[3])}`
      : null;
  }

  const monthFirst = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(value);
  if (monthFirst) {
    const month = MONTH_KEYS.indexOf(monthFirst[1].slice(0, 3).toLowerCase());
    if (month >= 0 && isRealDate(Number(monthFirst[3]), month + 1, Number(monthFirst[2]))) {
      return `${monthFirst[3]}-${pad2(month + 1)}-${pad2(monthFirst[2])}`;
    }
  }

  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(value);
  if (dayFirst) {
    const month = MONTH_KEYS.indexOf(dayFirst[2].slice(0, 3).toLowerCase());
    if (month >= 0 && isRealDate(Number(dayFirst[3]), month + 1, Number(dayFirst[1]))) {
      return `${dayFirst[3]}-${pad2(month + 1)}-${pad2(dayFirst[1])}`;
    }
  }

  return null;
}

/** Canonical ISO date when possible, otherwise the trimmed text the user typed. */
export function normalizeDate(input: string | null | undefined): string | null {
  const parsed = parseDateish(input);
  if (parsed) return parsed;
  const trimmed = (input ?? "").trim();
  return trimmed || null;
}
