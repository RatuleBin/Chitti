export const DEFAULT_MODEL = "deepseek/deepseek-v4.1-flash";

export const MODEL_SUGGESTIONS = [
  "deepseek/deepseek-v4.1-flash",
  "google/gemini-3.8-flash",
  "anthropic/claude-haiku-5.5",
  "openai/gpt-5-mini",
  "qwen/qwen3.8-flash",
  "deepseek/deepseek-v4-pro",
  "openai/gpt-4o-mini",
];

export const UPDATE_STATUSES = ["On Track", "In Progress", "Blocked", "Completed"] as const;
export const TASK_STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;

export const STATUS_EMOJI: Record<string, string> = {
  "On Track": "🟢",
  "In Progress": "🟡",
  Blocked: "🔴",
  Completed: "✅",
};

export const MANAGER_STYLES: Record<string, { label: string; description: string }> = {
  supportive: {
    label: "Supportive",
    description: "encouraging and patient; celebrate progress and gently nudge on gaps",
  },
  balanced: {
    label: "Balanced",
    description: "friendly but outcome-focused; appreciate progress and ask for specifics when updates are vague",
  },
  strict: {
    label: "Strict",
    description: "direct, deadline-driven and accountable; politely but firmly push for specifics, ETAs and follow-through",
  },
};

export const INBOX_MODES: Record<string, { label: string; description: string }> = {
  off: { label: "Ignore", description: "Don't process messages from people outside your team." },
  log: { label: "Log only", description: "Read and triage them, include them in your daily summary — never reply." },
  acknowledge: { label: "Acknowledge", description: "Send a short polite acknowledgement, then leave it to you." },
  smart: {
    label: "Smart replies",
    description: "Send basic replies only when safe and helpful; alert you about anything important.",
  },
};

export const DEFAULT_CHECKIN =
  "Good morning {name}! ☀️ Time for your daily update:\n1️⃣ What did you complete yesterday?\n2️⃣ What will you work on today?\n3️⃣ Any blockers?";

export function fillTemplate(text: string, vars: Record<string, string>) {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? vars[key] : match));
}
