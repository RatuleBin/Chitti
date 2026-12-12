
export const TASK_STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;

export const MANAGER_STYLES: Record<string, { label: string; description: string }> = {
  supportive: {
    label: "Supportive",
    description: "encouraging and patient, celebrating progress and gently nudging when details are missing",
  },
  balanced: {
    label: "Balanced",
    description: "warm and outcome focused, appreciating progress and asking naturally for specifics when updates are vague",
  },
  strict: {
    label: "Strict",
    description: "direct, clear and accountable, politely asking for concrete timelines and deliverables",
  },
};

export const INBOX_MODES: Record<string, { label: string; description: string }> = {
  off: { label: "Ignore", description: "Do not process messages from people outside your team." },
  log: { label: "Log only", description: "Read and triage them, include them in your daily summary, and never reply." },
  acknowledge: { label: "Acknowledge", description: "Send a short, polite human note confirming receipt, then leave it to you." },
  smart: {
    label: "Smart replies",
    description: "Send natural replies only when safe and helpful, and alert you about anything important.",
  },
};

/** The update request, one question per line so it reads at a glance on a phone. The owner can replace it in Settings. */
export const DEFAULT_CHECKIN = [
  "Hi {name} 👋, time for today's update.",
  "",
  "1. What did you finish today?",
  "2. What are you working on now?",
  "3. Is anything blocking you?",
  "",
  "One line per task is enough ✓",
].join("\n");

/** The default as it shipped before the styled format; a workspace still on it moves to the new one. */
export const SHIPPED_DEFAULT_CHECKIN = [
  "Hi {name}, time for today's update.",
  "",
  "What did you finish today?",
  "What are you working on now?",
  "Is anything blocking you?",
  "",
  "One line per task is enough.",
].join("\n");

/** The request as it was written before the questions were given a line each; a workspace still on it moves to the new one. */
export const PREVIOUS_CHECKIN =
  "Hi {name}, quick end of day check in. What did you finish today, what are you working on now, and is anything blocking you? One line per task is enough.";

export function fillTemplate(text: string, vars: Record<string, string>) {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? vars[key] : match));
}
