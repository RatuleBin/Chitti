export const DEFAULT_MODEL = "deepseek/deepseek-chat";

export const MODEL_SUGGESTIONS = [
  "deepseek/deepseek-chat",
  "google/gemini-2.5-flash",
  "anthropic/claude-3.5-haiku",
  "openai/gpt-4o-mini",
  "qwen/qwen-2.5-72b-instruct",
  "meta-llama/llama-3.3-70b-instruct",
];

export const UPDATE_STATUSES = ["On Track", "In Progress", "Blocked", "Completed"] as const;
export const TASK_STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;

export const STATUS_EMOJI: Record<string, string> = {
  "On Track": "On Track",
  "In Progress": "In Progress",
  Blocked: "Blocked",
  Completed: "Completed",
};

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

export const DEFAULT_CHECKIN =
  "Good morning {name}, hope your day is off to a good start. Could you share a quick update on what you wrapped up yesterday, what you are focusing on today, and whether anything is holding you back?";

export function fillTemplate(text: string, vars: Record<string, string>) {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? vars[key] : match));
}
