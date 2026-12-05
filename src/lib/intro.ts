import type { Member, Settings } from "@/db/schema";
import { sanitizeHumanText } from "./humanize";
import { formatWorkdays } from "./time";

/** Onboarding and identity copy in a natural, warm human voice without emojis, dashes, or underscores. */

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const possessive = (s: Settings) => (s.ownerName.trim() ? `${s.ownerName.trim()}'s` : "your manager's");
const ownerShort = (s: Settings) => (s.ownerName.trim() ? firstName(s.ownerName) : "your manager");
/** Chitti always has its own WhatsApp number, so personal mode is gone (kept for old imports). */
export const isPersonalMode = (_s?: Settings) => false;

function checkinPhrase(s: Settings) {
  const days = formatWorkdays(s.workdays).replace(/[–—-]/g, " through ");
  const when = days === "every day" ? `every day at ${s.checkinTime}` : `every workday (${days}) at ${s.checkinTime}`;
  return s.checkinEnabled ? when : "whenever needed";
}

/** One-line note prepended to the first message a person ever receives. */
export function introLine(s: Settings) {
  const raw = [
    `Hi, I am ${s.assistantName}. I run the day to day work side for ${ownerShort(s)}${
      s.companyName ? ` at ${s.companyName}` : ""
    }, and this is my own number.`,
    `Save it as ${s.assistantName} — I will send your tasks, deadlines and updates here.`,
  ].join(" ");
  return sanitizeHumanText(raw);
}

export function memberIntroText(s: Settings, m: Pick<Member, "name">) {
  const lines = [
    `Hi ${firstName(m.name)}, I am ${s.assistantName}, ${possessive(s)} team coordinator${
      s.companyName ? ` at ${s.companyName}` : ""
    }.`,
    "",
  ];
  if (s.checkinEnabled) {
    const when = checkinPhrase(s);
    lines.push(
      `${when[0].toUpperCase()}${when.slice(1)}, I will check in briefly to hear what you finished, what you are working on next, and whether anything is holding you up.`,
    );
  }
  lines.push(
    `You can message me here anytime with progress, questions, or roadblocks, and I will keep ${ownerShort(s)} in the loop and help coordinate with the rest of the team.`,
    "",
    `Please save this number under ${s.assistantName} whenever you get a moment.`,
  );
  return sanitizeHumanText(lines.join("\n"));
}

export function ownerWelcomeText(s: Settings, exampleMember?: string) {
  const who = exampleMember ? firstName(exampleMember) : "Rafi";
  const lines = [
    `Hi ${s.ownerName.trim() ? firstName(s.ownerName) : "there"}, I am ${s.assistantName}, live on my own number and ready to help run the team around the clock.`,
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

/** Paste-into-team-group message pointing everyone at Chitti's own number. */
export function teamInviteText(s: Settings, chittiNumber: string) {
  const lines = [
    `Hi everyone, meet ${s.assistantName}, who will be helping me coordinate our daily work updates. ${s.assistantName} will check in ${checkinPhrase(s)}, and you can message it anytime about your tasks or blockers.`,
  ];
  if (chittiNumber) lines.push("", `Tap here to say hello: ${waLink(chittiNumber, `Hi ${s.assistantName}`)}`);
  lines.push(`Please save the number as ${s.assistantName}.`);
  return sanitizeHumanText(lines.join("\n"));
}
