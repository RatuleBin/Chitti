import type { Settings } from "@/db/schema";
import { splitOnUrls } from "./url";

/**
 * Common texting shorthand, common typos, and informal grammar fixes
 * applied to every outgoing WhatsApp message.
 */
const WORD_FIXES: Array<[RegExp, string]> = [
  [/\bi\b/g, "I"],
  [/\bim\b/gi, "I'm"],
  [/\bive\b/gi, "I've"],
  [/\bid\b(?=\s+(?:like|love|prefer|rather|suggest|recommend|appreciate|want)\b)/gi, "I'd"],
  [/\bill\b(?=\s+(?:be|send|check|do|let|get|share|update|call|make|take|have|ask|fix|finish)\b)/gi, "I'll"],
  [/\bdont\b/gi, "don't"],
  [/\bdoesnt\b/gi, "doesn't"],
  [/\bdidnt\b/gi, "didn't"],
  [/\bcant\b/gi, "can't"],
  [/\bwont\b/gi, "won't"],
  [/\bwouldnt\b/gi, "wouldn't"],
  [/\bcouldnt\b/gi, "couldn't"],
  [/\bshouldnt\b/gi, "shouldn't"],
  [/\bisnt\b/gi, "isn't"],
  [/\barent\b/gi, "aren't"],
  [/\bwasnt\b/gi, "wasn't"],
  [/\bwerent\b/gi, "weren't"],
  [/\bhasnt\b/gi, "hasn't"],
  [/\bhavent\b/gi, "haven't"],
  [/\bhadnt\b/gi, "hadn't"],
  [/\blets\b/gi, "let's"],
  [/\bthats\b/gi, "that's"],
  [/\bwhats\b/gi, "what's"],
  [/\bwhos\b/gi, "who's"],
  [/\bhows\b/gi, "how's"],
  [/\btheres\b/gi, "there's"],
  [/\bheres\b/gi, "here's"],
  [/\byoure\b/gi, "you're"],
  [/\btheyre\b/gi, "they're"],
  [/\bwere\b(?=\s+(?:going|working|waiting|planning|ready|launching)\b)/gi, "we're"],
  [/\bpls\b/gi, "please"],
  [/\bplz\b/gi, "please"],
  [/\bthx\b/gi, "thanks"],
  [/\btnx\b/gi, "thanks"],
  [/\btmrw\b/gi, "tomorrow"],
  [/\btmr\b/gi, "tomorrow"],
  [/\btommorow\b/gi, "tomorrow"],
  [/\btomorow\b/gi, "tomorrow"],
  [/\byday\b/gi, "yesterday"],
  [/\bu\b/g, "you"],
  [/\bur\b/gi, "your"],
  [/\br\b(?=\s+(?:you|we|they)\b)/gi, "are"],
  [/\bmsg\b/gi, "message"],
  [/\binfo\b/gi, "information"],
  [/\basap\b/gi, "as soon as possible"],
  [/\bbtw\b/gi, "by the way"],
  [/\bfyi\b/gi, "for your information"],
  [/\bw\/\b/gi, "with"],
  [/\bw\/o\b/gi, "without"],
  [/\bbcz\b/gi, "because"],
  [/\bcuz\b/gi, "because"],
  [/\bcoz\b/gi, "because"],
  [/\brecieve\b/gi, "receive"],
  [/\brecieved\b/gi, "received"],
  [/\bseperate\b/gi, "separate"],
  [/\bdefinately\b/gi, "definitely"],
  [/\baccomodate\b/gi, "accommodate"],
  [/\boccured\b/gi, "occurred"],
  [/\buntill\b/gi, "until"],
  [/\bteh\b/gi, "the"],
  [/\badn\b/gi, "and"],
  [/\btaht\b/gi, "that"],
  [/\bwiht\b/gi, "with"],
  [/\bfrome\b/gi, "from"],
  [/\bupadte\b/gi, "update"],
  [/\budpate\b/gi, "update"],
  [/\bgrammartrical\b/gi, "grammatical"],
  [/\bgrammaticaly\b/gi, "grammatically"],
  [/\bshedul(?:e|ed)\b/gi, "schedule"],
  [/\bschedual\b/gi, "schedule"],
  [/\bmetting\b/gi, "meeting"],
  [/\bmeetting\b/gi, "meeting"],
  [/\bprogres\b/gi, "progress"],
  [/\bcompletd\b/gi, "completed"],
  [/\bfinsh(?:ed)?\b/gi, "finished"],
];

const PHRASE_FIXES: Array<[RegExp, string]> = [
  [/\bi\s+is\b/gi, "I am"],
  [/\bi\s+has\b/gi, "I have"],
  [/\bhe\s+dont\b/gi, "he doesn't"],
  [/\bshe\s+dont\b/gi, "she doesn't"],
  [/\bit\s+dont\b/gi, "it doesn't"],
  [/\bhe\s+have\b/gi, "he has"],
  [/\bshe\s+have\b/gi, "she has"],
  [/\bthey\s+was\b/gi, "they were"],
  [/\bwe\s+was\b/gi, "we were"],
  [/\byou\s+was\b/gi, "you were"],
  [/\bthere\s+is\s+(many|several|multiple|two|three|four|five)\b/gi, "there are $1"],
  [/\bdidnt\s+went\b/gi, "didn't go"],
  [/\bdid\s+not\s+went\b/gi, "did not go"],
  [/\bdidnt\s+sent\b/gi, "didn't send"],
  [/\bdid\s+not\s+sent\b/gi, "did not send"],
  [/\bhavent\s+sended\b/gi, "haven't sent"],
  [/\bdont\s+sent\b/gi, "haven't sent"],
  [/\bdoesn't\s+sent\b/gi, "hasn't sent"],
  [/\bdon't\s+sent\b/gi, "haven't sent"],
  [/\bdidnt\s+came\b/gi, "didn't come"],
  [/\bdidnt\s+did\b/gi, "didn't do"],
  [/\bjoin\s+(?:in\s+)?meeting\b/gi, "join the meeting"],
  [/\bbecause\s+((?:client|doctor|urgent|family|team|personal|office)\s+(?:call|meeting|visit|issue|work|emergency))\b/gi, "because of a $1"],
  [/\bcall,\s+so\s+please\b/gi, "call, so please"],
  [/\bcall\s+please\b/gi, "call, so please"],
  [/\bplease\s+move\s+tomorrow\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/gi, "could we move it to tomorrow at $1"],
  [/\bmove\s+tomorrow\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/gi, "move it to tomorrow at $1"],
  [/\bfinish\s+tomorrow\b/gi, "finish it by tomorrow"],
  [/\bfinish\s+today\b/gi, "finish it today"],
  [/\byet\s+could\s+you\b/gi, "yet, so could you"],
  [/\byet\s+please\b/gi, "yet, so please"],
  [/\bcall\s+please\b/gi, "call, so please"],
  [/\bplease\s+kindly\b/gi, "please"],
  [/\brevert\s+back\b/gi, "get back"],
  [/\bdo\s+the\s+needful\b/gi, "take care of this"],
  [/\bdiscuss\s+about\b/gi, "discuss"],
  [/\binform\s+to\s+([a-z]+)/gi, "inform $1"],
  [/\btell\s+to\s+([a-z]+)/gi, "tell $1"],
  [/\bask\s+to\s+([a-z]+)/gi, "ask $1"],
  [/\bsend\s+to\s+me\b/gi, "send me"],
];

/**
 * Protects URLs inside a string while transforming prose around them,
 * so hyphens, underscores, and query params inside links stay valid.
 */
/** Applies `fn` to the prose only; web addresses (see `splitOnUrls`) pass through untouched. */
function transformPreservingUrls(text: string, fn: (segment: string) => string): string {
  return splitOnUrls(text)
    .map((piece) => (piece.kind === "url" ? piece.text : fn(piece.text)))
    .join("");
}

/**
 * Enforces Chitti's writing standard on every outgoing message:
 * - WhatsApp formatting survives: *bold* pairs, bullet lines, and emoji all reach the phone
 *   as they were written (WaText renders the same pairs back in the dashboard)
 * - The prose around them is still cleaned: unpaired markdown wrappers, robotic dashes,
 *   stray underscores, tidy punctuation and natural capitalization
 * - Emoji are kept as written — the writing rules are about words, not faces
 */
export function sanitizeHumanText(raw: string): string {
  if (!raw) return "";
  // A multi-line message is a composed note, so its bullet lines are structure worth keeping.
  // A single-line field (a name, a price, a title) still gets leading marks cleaned away.
  const structured = raw.includes("\n");
  const cleaned = transformPreservingUrls(raw, (seg) => {
    let s = seg;
    // Lift well-formed *bold* pairs out first; everything below cleans the prose around them.
    const bolds: string[] = [];
    s = s.replace(/\*([^*\n]+)\*/g, (m) => {
      bolds.push(m);
      return `\u0000${bolds.length - 1}\u0000`;
    });
    // Strip the wrappers that never paired up (*, ~, backticks)
    s = s.replace(/[*~`]+/g, "");
    // Bullet lines: normalized to • in composed messages, cleaned away from single-line fields.
    if (structured) {
      s = s.replace(/^[ \t]*(?:[•●▪▸►]+|[-–—]+)[ \t]+(?=\S)/gm, "• ");
    } else {
      s = s.replace(/^[ \t]*[•●▪▸►\-–—_]+[ \t]*/gm, "");
    }
    // Replace date ranges or YYYY-MM-DD dates neatly so no hyphens appear in prose
    s = s.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_m, y, mo, d) => {
      const dt = new Date(`${y}-${mo}-${d}T12:00:00Z`);
      if (!Number.isNaN(dt.getTime())) {
        return dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
      }
      return `${d}/${mo}/${y}`;
    });
    // Replace common compound hyphenated words cleanly before general dash cleanup
    s = s.replace(/\bcheck[\s\-_]+ins\b/gi, "checkins");
    s = s.replace(/\bcheck[\s\-_]+in\b/gi, "checkin");
    s = s.replace(/\bfollow[\s\-_]+ups\b/gi, "followups");
    s = s.replace(/\bfollow[\s\-_]+up\b/gi, "followup");
    s = s.replace(/\bauto[\s\-_]+repl(?:y|ies)\b/gi, (m) => (m.toLowerCase().endsWith("ies") ? "automatic replies" : "automatic reply"));
    s = s.replace(/\breal[\s\-_]+time\b/gi, "real time");
    s = s.replace(/\bfull[\s\-_]+time\b/gi, "full time");
    s = s.replace(/\bpart[\s\-_]+time\b/gi, "part time");
    s = s.replace(/\bup[\s\-_]+to[\s\-_]+date\b/gi, "up to date");
    s = s.replace(/\bone[\s\-_]+on[\s\-_]+one\b/gi, "one on one");
    s = s.replace(/\bend[\s\-_]+of[\s\-_]+day\b/gi, "end of day");
    // Spaced dashes ( — / – / - ) used as clause separators become commas or colons
    s = s.replace(/\s+[—–-]+\s+/g, ", ");
    // Remaining hyphens between words/numbers become spaces ("1-5" -> "1 to 5", "well-known" -> "well known")
    s = s.replace(/(\d+)\s*[—–-]\s*(\d+)/g, "$1 to $2");
    s = s.replace(/([A-Za-z])\s*[—–-]\s*([A-Za-z])/g, "$1 $2");
    // Remove any remaining stray hyphens, en/em dashes, or underscores
    s = s.replace(/[\-_—–]+/g, " ");
    // Tidy up repeated punctuation / whitespace left behind
    s = s.replace(/[ \t]+([,.;:!?])/g, "$1");
    s = s.replace(/,\s*,+/g, ",");
    s = s.replace(/:\s*,/g, ":");
    s = s.replace(/[ \t]{2,}/g, " ");
    // Put the *bold* pairs back exactly as they were lifted out.
    s = s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => bolds[Number(i)] ?? "");
    return s;
  });

  // Normalize line-by-line spacing and capitalize sentence starts
  const lines = cleaned
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return "";
      if (/^https?:\/\//.test(trimmed)) return trimmed;
      return trimmed.replace(/(^|[.!?]\s+)([a-z])/g, (_m, p1: string, ch: string) => `${p1}${ch.toUpperCase()}`);
    });

  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Offline grammar and clarity fixer: repairs spelling, contractions,
 * subject-verb agreement, capitalization, and ending punctuation,
 * then applies `sanitizeHumanText`.
 */
export function polishGrammarOffline(raw: string): string {
  let s = (raw || "").trim();
  if (!s) return "";

  s = transformPreservingUrls(s, (seg) => {
    let out = seg;
    for (const [re, rep] of WORD_FIXES) {
      out = out.replace(re, (match) => {
        if (rep === "I" || rep.startsWith("I'") || rep.startsWith("I ")) return rep;
        const isCap = match[0] === match[0].toUpperCase() && match[0] !== match[0].toLowerCase();
        return isCap ? rep[0].toUpperCase() + rep.slice(1) : rep;
      });
    }
    for (const [re, rep] of PHRASE_FIXES) {
      out = out.replace(re, rep);
    }
    return out;
  });

  s = sanitizeHumanText(s);
  return ensureEnding(s);
}

/** Greetings people type at the start of a message. They are folded into the opener. */
const LEADING_GREETING =
  /^(?:(?:hi|hey|hello|yo|salam|salaam|assalamu alaikum|assalamualaikum|good (?:morning|afternoon|evening))\b[\s,!.]*)+/i;

function firstNameOf(name?: string | null): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return /^[A-Za-z][A-Za-z']{1,}$/.test(first) ? first : "";
}

/** Same input always picks the same phrasing, different messages vary. */
function stableIndex(seed: string, size: number): number {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) % 100003;
  return size > 0 ? h % size : 0;
}

function tidyOneLine(raw: string): string {
  return raw
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,.;:!?])\1+/g, "$1")
    .replace(/^[\s,.:;]+/, "")
    .trim();
}

/**
 * Ends a sentence naturally. Trailing emoji sit outside the punctuation: a message that
 * finishes with a face reads as finished, while a question still gets its question mark.
 */
function ensureEnding(text: string): string {
  if (!text || /https?:\/\/\S+$/.test(text)) return text;
  const tail = /\s*[\p{Extended_Pictographic}\uFE0F\u200D]+$/u.exec(text)?.[0] ?? "";
  const bare = (tail ? text.slice(0, text.length - tail.length) : text).trimEnd();
  if (!bare || /[.!?]$/.test(bare)) return tail ? `${bare}${tail}` : text;
  const isQuestion = /^(can|could|would|will|are|is|do|does|did|have|has|when|where|what|who|why|how)\b/i.test(bare);
  if (isQuestion) return `${bare}?${tail}`;
  return tail ? text : `${bare}.`;
}

function withEnding(text: string): string {
  return ensureEnding(tidyOneLine(text));
}

/** Text messages read softer with a lowercase first word after a colon, but names and "I" stay as typed. */
function softenStart(body: string, names: string[]): string {
  if (!body) return body;
  const word = (/^([A-Za-z][A-Za-z']*)/.exec(body)?.[1] ?? "").trim();
  if (!word) return body;
  if (word[0] !== word[0].toUpperCase()) return body;
  if (word.length <= 3 && word === word.toUpperCase()) return body;
  if (/^I(?:'|$)/.test(word)) return body;
  if (names.some((n) => n && n.toLowerCase() === word.toLowerCase())) return body;
  return body[0].toLowerCase() + body.slice(1);
}

/**
 * Builds a message that reads like a person typed it: one short opener, the note folded
 * in with a colon, and no "Hello." dangling at the end.
 */
export function composeHumanMessage(input: {
  draft: string;
  recipientName?: string;
  recipientRole?: "member" | "client" | "contact" | "team" | "general";
  assistantName?: string;
  ownerName?: string;
  addSenderContext?: boolean;
}): string {
  const first = firstNameOf(input.recipientName);
  const ownerFull = (input.ownerName ?? "").trim();
  const owner = firstNameOf(ownerFull) || ownerFull;
  const assistant = (input.assistantName ?? "").trim();
  const role = input.recipientRole ?? "general";
  const names = [first, owner, assistant];

  const rawDraft = (input.draft ?? "").trim();
  const alreadyGreeted = LEADING_GREETING.test(rawDraft);
  let body = rawDraft.replace(LEADING_GREETING, "").trim();
  if (first) {
    const nameLead = new RegExp(`^${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s,.:;!]+`, "i");
    body = body.replace(nameLead, "").trim();
  }
  body = body.replace(/^[\s,.:;-]+/, "").trim();
  body = tidyOneLine(body);
  // "hi there", "hello everyone" and similar are greetings, not content.
  if (/^(?:there|all|everyone|everybody|guys|team|sir|madam)[\s,.!]*$/i.test(body)) body = "";
  if (body) body = withEnding(body);

  const seed = body ? `${body}|${first}|${owner}` : `greeting|${first}|${owner}|${Math.floor(Date.now() / 60_000)}`;
  const pick = (options: string[]) => options[stableIndex(seed, options.length)];
  const wrappingMember = role === "member" || role === "team";

  if (!body) {
    if (owner) {
      return withEnding(
        pick([
          `Hi ${first || "there"}, ${owner} asked me to say hi. Hope you are doing well`,
          `Hey ${first || "there"}, ${owner} wanted me to pass on a quick hello. Hope your day is going well`,
          `Hi ${first || "there"}, just passing along a hello from ${owner}. Hope things are good at your end`,
        ]),
      );
    }
    return withEnding(
      pick([`Hi ${first || "there"}, hope you are doing well`, `Hey ${first || "there"}, hope your day is going well`]),
    );
  }

  if (wrappingMember && first) {
    // They already wrote "Hi Test, ..." themselves, so keep their opening.
    if (alreadyGreeted) return withEnding(`Hi ${first}, ${body}`);
    if (!new RegExp(`\\b${first}\\b`, "i").test(body)) {
      const note = softenStart(body, names);
      if (owner) {
        return withEnding(
          pick([
            `Hi ${first}, ${owner} asked me to pass this along: ${note}`,
            `Hey ${first}, ${owner} wanted me to let you know: ${note}`,
            `Hi ${first}, quick one from ${owner}: ${note}`,
            `Hey ${first}, ${owner} asked me to tell you: ${note}`,
            `Hi ${first}, ${owner} wanted me to share this with you: ${note}`,
          ]),
        );
      }
      return withEnding(pick([`Hi ${first}, ${note}`, `Hey ${first}, ${note}`, `Hi ${first}, quick note: ${note}`]));
    }
    return withEnding(body);
  }

  if (input.addSenderContext && ownerFull) {
    const who = owner || assistant || "the team";
    const note = softenStart(body, names);
    return withEnding(
      pick([
        `Hi ${first || "there"}, ${who} asked me to reach out: ${note}`,
        `Hi ${first || "there"}, quick note from ${who}: ${note}`,
        `Hi ${first || "there"}, ${assistant} here with a note from ${who}: ${note}`,
      ]),
    );
  }

  return withEnding(body);
}

/**
 * Cleans up a rough message before it goes out on WhatsApp.
 * Offline grammar/spelling polish only — Chitti has no AI provider any more.
 */
export async function polishHumanMessage(
  s: Settings,
  draft: string,
  opts: {
    recipientName?: string;
    recipientRole?: "member" | "client" | "contact" | "team" | "general";
    addSenderContext?: boolean;
  } = {},
): Promise<{ text: string; usedAI: boolean; changed: boolean }> {
  const original = draft.trim();
  if (!original) return { text: "", usedAI: false, changed: false };

  const polished = polishGrammarOffline(original);
  const shouldWrap =
    (opts.recipientRole === "member" || opts.recipientRole === "team") || Boolean(opts.addSenderContext);
  const text = shouldWrap
    ? composeHumanMessage({
        draft: polished,
        recipientName: opts.recipientName,
        recipientRole: opts.recipientRole,
        assistantName: s.assistantName,
        ownerName: s.ownerName,
        addSenderContext: opts.addSenderContext,
      })
    : withEnding(polished);

  return { text, usedAI: false, changed: text !== original };
}
