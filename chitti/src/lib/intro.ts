import type { Member, Settings } from "@/db/schema";
import { formatWorkdays } from "./time";

/** Onboarding / identity copy. Option A ("dedicated") = Chitti has its own number;
 *  Option B ("personal") = Chitti operates the owner's own WhatsApp number. */

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const possessive = (s: Settings) => (s.ownerName.trim() ? `${s.ownerName.trim()}'s` : "your manager's");
const ownerShort = (s: Settings) => (s.ownerName.trim() ? firstName(s.ownerName) : "your manager");
export const isPersonalMode = (s: Settings) => s.whatsappMode === "personal";

function checkinPhrase(s: Settings) {
  const days = formatWorkdays(s.workdays);
  const when = days === "every day" ? `every day at ${s.checkinTime}` : `every workday (${days}) at ${s.checkinTime}`;
  return s.checkinEnabled ? when : "when needed";
}

/** One-line note prepended to the first message a person ever receives. */
export function introLine(s: Settings) {
  return isPersonalMode(s)
    ? `_${ownerShort(s)} asked me (${s.assistantName}, their AI assistant) to keep track of this — replies land in their WhatsApp as usual._`
    : `👋 _I'm ${s.assistantName}, ${possessive(s)} AI assistant${s.companyName ? ` at ${s.companyName}` : ""} — please save this number as “${s.assistantName}”._`;
}

export function memberIntroText(s: Settings, m: Pick<Member, "name">) {
  const personal = isPersonalMode(s);
  const lines = [
    personal
      ? `Hi ${firstName(m.name)} 👋 Quick note from ${ownerShort(s)} — ${s.assistantName} here, an AI assistant helping ${ownerShort(s)} with our daily work check-ins.`
      : `Hi ${firstName(m.name)} 👋 I'm *${s.assistantName}*, ${possessive(s)} AI assistant${s.companyName ? ` at ${s.companyName}` : ""}.`,
    "",
    "Here's how we'll work together:",
  ];
  if (s.checkinEnabled) {
    const when = checkinPhrase(s);
    lines.push(`• ${when[0].toUpperCase()}${when.slice(1)}, I'll ask for a quick update — what you finished, what you're working on, and any blockers.`);
  }
  lines.push(
    personal
      ? `• Message ${ownerShort(s)} here anytime with progress, questions or blockers — I read the thread and I'll follow up.`
      : "• Message me here anytime with progress, questions, or if something is blocking you.",
    `• I'll keep ${ownerShort(s)} posted and help coordinate with the team.`,
    "",
    personal
      ? "So if an update looks sudden, that's me 🙂"
      : `Please save this number as “${s.assistantName}” 🙂`,
  );
  return lines.join("\n");
}

export function ownerWelcomeText(s: Settings, exampleMember?: string) {
  const who = exampleMember ? firstName(exampleMember) : "Rafi";
  const personal = isPersonalMode(s);
  const lines = [
    personal
      ? `Hi ${s.ownerName.trim() ? firstName(s.ownerName) : "there"} 👋 I'm *${s.assistantName}* — your AI team manager, running right here on your WhatsApp. Reply in this “Message yourself” chat to command me, 24/7.`
      : `Hi ${s.ownerName.trim() ? firstName(s.ownerName) : "there"} 👋 I'm *${s.assistantName}*, your AI team manager — now live on this number and on duty 24/7.`,
    "",
    personal
      ? "You can say things like:"
      : `Save this number as “${s.assistantName}”. Message me here anytime, for example:`,
    "• *status* — what's everyone working on?",
    "• *who hasn't updated?*",
    `• *tell ${who}: …* or *tell everyone: …*`,
    `• *assign ${who}: … by Friday*`,
    "• *message 8801XXXXXXXXX: …* — I'll text anyone for you",
    "• *summary* — today's work report",
    "↪️ Forward me any message and I'll take care of it.",
  ];
  if (s.summaryEnabled) lines.push("", `Your daily summary arrives at ${s.summaryTime} (${s.timezone}).`);
  if (personal) lines.push("", "_Note: I send some messages as you, so anything above that needs a human touch, I'll ask first._");
  return lines.join("\n");
}

export function waLink(number: string, text: string) {
  return `https://wa.me/${number.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

/** Paste-into-team-group message. Option A shares a tap-to-chat link; Option B announces the assistant. */
export function teamInviteText(s: Settings, chittiNumber: string) {
  if (isPersonalMode(s)) {
    const when = checkinPhrase(s);
    return [
      `Hi team 👋 I've set up an AI assistant (${s.assistantName}) on my WhatsApp to help with our daily work flow.`,
      "",
      `• It will ask each of you for a quick update ${when}: what you finished, what you're working on, and any blockers.`,
      "• Please reply in this chat with your update — short bullets are perfect.",
      s.inboxMode === "off" ? "" : "• If you need a human instead of the assistant, just say “real person”.",
      "",
      "It's here to save us time, not to police anyone — but do keep updates honest, since I review them 🙂",
    ]
      .filter((l) => l !== "")
      .join("\n");
  }
  const lines = [
    `Hi team 👋 Meet *${s.assistantName}* — my AI assistant. ${s.assistantName} will message you ${checkinPhrase(s)} for a quick work update, and you can reach it anytime about your tasks.`,
  ];
  if (chittiNumber) lines.push("", `👉 Tap to connect: ${waLink(chittiNumber, `Hi ${s.assistantName}`)}`);
  lines.push(`Please save the number as “${s.assistantName}”.`);
  return lines.join("\n");
}
