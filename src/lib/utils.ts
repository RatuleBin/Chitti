export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export function timeAgo(input: string | Date | null | undefined): string {
  if (!input) return "";
  const date = typeof input === "string" ? new Date(input) : input;
  const diff = Math.max(0, Date.now() - date.getTime()) / 1000;
  if (diff < 45) return "just now";
  if (diff < 3600) return `${Math.round(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.round(diff / 86400)}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatDateTime(input: string | Date) {
  return new Date(input).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatTime(input: string | Date) {
  return new Date(input).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const first = Array.from(parts[0])[0] ?? "";
  const last = parts.length > 1 ? (Array.from(parts[parts.length - 1])[0] ?? "") : "";
  return (first + last).toUpperCase();
}

const AVATAR_COLORS = [
  "bg-emerald-500",
  "bg-sky-500",
  "bg-violet-500",
  "bg-amber-500",
  "bg-rose-500",
  "bg-teal-500",
  "bg-indigo-500",
  "bg-fuchsia-500",
];

export function avatarColor(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export const UPDATE_STATUS_STYLES: Record<string, string> = {
  "On Track": "bg-emerald-50 text-emerald-700 ring-emerald-200",
  "In Progress": "bg-amber-50 text-amber-700 ring-amber-200",
  Blocked: "bg-rose-50 text-rose-700 ring-rose-200",
  Completed: "bg-sky-50 text-sky-700 ring-sky-200",
  Waiting: "bg-slate-100 text-slate-500 ring-slate-200",
  Missed: "bg-rose-50 text-rose-600 ring-rose-200",
  Off: "bg-slate-50 text-slate-400 ring-slate-200",
};

export const TASK_STATUS_LABEL: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
};

export const TASK_STATUS_STYLES: Record<string, string> = {
  todo: "bg-slate-100 text-slate-600 ring-slate-200",
  in_progress: "bg-sky-50 text-sky-700 ring-sky-200",
  blocked: "bg-rose-50 text-rose-700 ring-rose-200",
  done: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

export const PRIORITY_STYLES: Record<string, string> = {
  low: "bg-slate-100 text-slate-600 ring-slate-200",
  medium: "bg-sky-50 text-sky-700 ring-sky-200",
  high: "bg-amber-50 text-amber-700 ring-amber-200",
  urgent: "bg-rose-50 text-rose-700 ring-rose-200",
};

export const URGENCY_STYLES: Record<string, string> = {
  high: "bg-rose-50 text-rose-700 ring-rose-200",
  normal: "bg-sky-50 text-sky-700 ring-sky-200",
  low: "bg-slate-100 text-slate-600 ring-slate-200",
};

export const KIND_LABEL: Record<string, string> = {
  chat: "Reply",
  checkin: "Checkin",
  reminder: "Reminder",
  summary: "Daily summary",
  broadcast: "Broadcast",
  coordination: "Coordination",
  task: "Task",
  alert: "Alert",
  manual: "Manual",
  auto_reply: "Auto reply",
  intro: "Introduction",
  relay: "Sent for you",
  followup: "Followup",
  kudos: "Appreciation",
  meeting: "Meeting recap",
  deploy: "Deployment",
  client_update: "Client update",
  payment_reminder: "Payment reminder",
};

export const DELIVERY_LABEL: Record<string, string> = {
  sent: "Delivered via WhatsApp",
  pending: "Sending...",
  failed: "WhatsApp delivery failed",
  skipped: "Not delivered, WhatsApp not connected",
  simulated: "Delivered to AI Team Brain",
  ai_brain: "AI High-Brain Reply",
  dashboard: "Shown in dashboard",
};
