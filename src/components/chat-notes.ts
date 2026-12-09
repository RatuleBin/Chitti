import { Activity, AlertTriangle, CalendarDays, CheckCircle2, MessageCircle, type LucideIcon } from "lucide-react";

/** What Chitti can remember from a team chat line. Mirrors `ChatNote["kind"]` in lib/chat-brain without pulling the database into client bundles. */
export type ChatNoteKind = "blocker" | "question" | "away" | "done" | "progress";

/** Short label for a pill or a list heading. */
export const CHAT_LABEL: Record<ChatNoteKind, string> = {
  blocker: "Blocked",
  question: "Asked",
  away: "Away",
  done: "Said done",
  progress: "In progress",
};

export const CHAT_PILL: Record<ChatNoteKind, string> = {
  blocker: "bg-rose-50 text-rose-700 ring-rose-200",
  question: "bg-amber-50 text-amber-700 ring-amber-200",
  away: "bg-sky-50 text-sky-700 ring-sky-200",
  done: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  progress: "bg-slate-100 text-slate-600 ring-slate-200",
};

export const CHAT_ICON: Record<ChatNoteKind, LucideIcon> = {
  blocker: AlertTriangle,
  question: MessageCircle,
  away: CalendarDays,
  done: CheckCircle2,
  progress: Activity,
};

/** What to raise first: a blocker, then a question, then someone being away, then the rest. */
export const CHAT_NOTE_ORDER: Array<ChatNoteKind> = ["blocker", "question", "away", "done", "progress"];

export const chatNoteRank = (kind: ChatNoteKind) => CHAT_NOTE_ORDER.indexOf(kind);

/** "today", "tomorrow", "yesterday", otherwise the weekday and day of the month. Dates are YYYY-MM-DD in the owner's timezone. */
export function chatDayLabel(date: string, today: string): string {
  const n = Math.round(
    (Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) -
      Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)))) /
      86_400_000,
  );
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  const d = new Date(`${date}T00:00:00Z`);
  const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getUTCDay()].slice(0, 3);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  return `${weekday} ${d.getUTCDate()} ${month}`;
}
