import type { Member, Settings } from "@/db/schema";
import { sanitizeHumanText } from "./humanize";
import { formatWorkdays } from "./time";

/** Onboarding and identity copy in a natural, warm human voice without emojis, dashes, or underscores. */

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const possessive = (s: Settings) => (s.ownerName.trim() ? `${s.ownerName.trim()}'s` : "your manager's");
const ownerShort = (s: Settings) => (s.ownerName.trim() ? firstName(s.ownerName) : "your manager");
export const isPersonalMode = (s: Settings) => s.whatsappMode === "personal";

function checkinPhrase(s: Settings) {
  const days = formatWorkdays(s.workdays).replace(/[–—-]/g, " through ");
  const when = days === "every day" ? `every day at ${s.checkinTime}` : `every workday (${days}) at ${s.checkinTime}`;
  return s.checkinEnabled ? when : "whenever needed";
}

/** One-line note prepended to the first message a person ever receives. */
export function introLine(s: Settings) {
  const raw = isPersonalMode(s)
    ? `${ownerShort(s)} asked me, ${s.assistantName}, to help keep track of our daily updates here, and your replies still come straight to their WhatsApp as usual.`
    : `Hello, I am ${s.assistantName}, working alongside ${ownerShort(s)}${s.companyName ? ` at ${s.companyName}` : ""}. Feel free to save this number as ${s.assistantName}.`;
  return sanitizeHumanText(raw);
}

export function memberIntroText(s: Settings, m: Pick<Member, "name">) {
  const personal = isPersonalMode(s);
  const lines = [
    personal
      ? `Hi ${firstName(m.name)}, quick note from ${ownerShort(s)}. I am ${s.assistantName}, helping ${ownerShort(s)} keep track of our daily work updates.`
      : `Hi ${firstName(m.name)}, I am ${s.assistantName}, ${possessive(s)} team coordinator${s.companyName ? ` at ${s.companyName}` : ""}.`,
    "",
  ];
  if (s.checkinEnabled) {
    const when = checkinPhrase(s);
    lines.push(
      `${when[0].toUpperCase()}${when.slice(1)}, I will check in briefly to hear what you finished, what you are working on next, and whether anything is holding you up.`,
    );
  }
  lines.push(
    personal
      ? `You can message ${ownerShort(s)} in this chat anytime with progress, questions, or roadblocks, and I will make sure nothing gets missed.`
      : `You can message me here anytime with progress, questions, or roadblocks, and I will keep ${ownerShort(s)} in the loop and help coordinate with the rest of the team.`,
    "",
    personal ? "Looking forward to working together." : `Please save this number under ${s.assistantName} whenever you get a moment.`,
  );
  return sanitizeHumanText(lines.join("\n"));
}

export function ownerWelcomeText(s: Settings, exampleMember?: string) {
  const who = exampleMember ? firstName(exampleMember) : "Rafi";
  const personal = isPersonalMode(s);
  const lines = [
    personal
      ? `Hi ${s.ownerName.trim() ? firstName(s.ownerName) : "there"}, I am ${s.assistantName}, running right here on your WhatsApp. Whenever you want me to handle something, just write to me in your Message Yourself chat.`
      : `Hi ${s.ownerName.trim() ? firstName(s.ownerName) : "there"}, I am ${s.assistantName}, live on this number and ready to help run the team around the clock.`,
    "",
    "Whenever you message me, even in quick shorthand or rough notes, I will clean up the grammar and phrasing before forwarding anything to your team or contacts.",
    "",
    `For example, you can ask me how the team is doing, ask who has not updated yet, tell ${who} or everyone something, assign ${who} a task by Friday, polish a rough draft, schedule a reminder for later, or send a message to any phone number.`,
  ];
  if (s.summaryEnabled) lines.push("", `I will also send your daily wrapup at ${s.summaryTime} (${s.timezone}).`);
  return sanitizeHumanText(lines.join("\n"));
}

export function waLink(number: string, text: string) {
  return `https://wa.me/${number.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

/** Paste-into-team-group message. Option A shares a tap-to-chat link; Option B announces the assistant. */
export function teamInviteText(s: Settings, chittiNumber: string) {
  if (isPersonalMode(s)) {
    const when = checkinPhrase(s);
    return sanitizeHumanText(
      [
        `Hi everyone, I have set up ${s.assistantName} on my WhatsApp to help keep our daily work updates organized.`,
        "",
        `It will check in with each of you ${when} to hear what you wrapped up, what you are working on today, and if you need a hand with anything.`,
        "Just reply naturally in plain sentences whenever it reaches out.",
      ].join("\n"),
    );
  }
  const lines = [
    `Hi everyone, meet ${s.assistantName}, who will be helping me coordinate our daily work updates. ${s.assistantName} will check in ${checkinPhrase(s)}, and you can message it anytime about your tasks or blockers.`,
  ];
  if (chittiNumber) lines.push("", `Tap here to say hello: ${waLink(chittiNumber, `Hi ${s.assistantName}`)}`);
  lines.push(`Please save the number as ${s.assistantName}.`);
  return sanitizeHumanText(lines.join("\n"));
}
