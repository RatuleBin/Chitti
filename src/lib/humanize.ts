import { chatCompletion, getAIConfig, resolveModel } from "./ai";
import type { Settings } from "@/db/schema";

/**
 * Common texting shorthand, common typos, and informal grammar fixes
 * used both offline and as a safety net after AI generation.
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

const EMOJI_RE =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}\u{E0020}-\u{E007F}]/gu;

/**
 * Protects URLs inside a string while transforming prose around them,
 * so hyphens, underscores, and query params inside links stay valid.
 */
function transformPreservingUrls(text: string, fn: (segment: string) => string): string {
  const urlRe = /https?:\/\/[^\s<>()]+/g;
  const out: string[] = [];
  let last = 0;
  for (const m of text.matchAll(urlRe)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(fn(text.slice(last, idx)));
    out.push(m[0]);
    last = idx + m[0].length;
  }
  if (last < text.length) out.push(fn(text.slice(last)));
  return out.join("");
}

/**
 * Enforces Chitti's human writing standard on every outgoing message:
 * - Zero emojis or pictographs
 * - No `-`, `_`, `—`, `–`, bullets (`•`), or markdown wrappers (`*`, `~`, backticks)
 * - Clean punctuation, natural capitalization, no robotic formatting
 */
export function sanitizeHumanText(raw: string): string {
  if (!raw) return "";
  const cleaned = transformPreservingUrls(raw, (seg) => {
    let s = seg;
    // Remove emojis and variation selectors
    s = s.replace(EMOJI_RE, "");
    // Strip WhatsApp / Markdown wrappers (*bold*, _italic_, ~strike~, `code`)
    s = s.replace(/[*~`]+/g, "");
    // Replace list bullets / dashes at start of lines with clean prose or numbered sentences
    s = s.replace(/^[ \t]*[•●▪▸►\-–—_]+[ \t]*/gm, "");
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
  if (s && !/[.!?]$/.test(s) && !/https?:\/\/\S+$/.test(s)) {
    const isQuestion = /^(can|could|would|will|are|is|do|does|did|have|has|when|where|what|who|why|how)\b/i.test(s);
    s = `${s}${isQuestion ? "?" : "."}`;
  }
  return s;
}

/**
 * Polishes any rough or grammatically broken message into warm, natural,
 * grammatically correct human prose before sending it out.
 * Uses the configured AI model when available, falling back to `polishGrammarOffline`.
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

  const cfg = getAIConfig();
  if (!cfg.configured) {
    let text = polishGrammarOffline(original);
    if (opts.recipientName && opts.recipientRole === "member" && !new RegExp(`\\b${opts.recipientName.split(" ")[0]}\\b`, "i").test(text)) {
      const first = opts.recipientName.trim().split(/\s+/)[0];
      const owner = s.ownerName.trim();
      const bodyClause = !owner && text.length > 1 && !/^I\b/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
      text = sanitizeHumanText(
        `Hi ${first}, ${owner ? `${owner} asked me to share a quick note with you. ` : ""}${bodyClause}`,
      );
    } else if (opts.addSenderContext && s.ownerName.trim()) {
      const greet = opts.recipientName ? `Hi ${opts.recipientName.trim().split(/\s+/)[0]}, ` : "Hello, ";
      text = sanitizeHumanText(`${greet}this is ${s.assistantName} reaching out on behalf of ${s.ownerName.trim()}. ${text}`);
    }
    return { text, usedAI: false, changed: text !== original };
  }

  try {
    const owner = s.ownerName.trim() || "the manager";
    const who =
      opts.recipientRole === "team"
        ? "the whole team"
        : opts.recipientName
          ? `${opts.recipientName} (${opts.recipientRole ?? "colleague"})`
          : opts.recipientRole ?? "the recipient";
    const contextNote = opts.addSenderContext
      ? `Begin naturally by introducing yourself as ${s.assistantName} reaching out on behalf of ${owner}.`
      : opts.recipientRole === "member" && opts.recipientName
        ? `Address ${opts.recipientName.split(" ")[0]} warmly by name if not already addressed.`
        : "Keep the sender voice natural and direct.";

    const res = await chatCompletion({
      model: resolveModel(s.model),
      temperature: 0.25,
      maxTokens: 500,
      messages: [
        {
          role: "system",
          content: `You are ${s.assistantName}, a thoughtful human chief of staff writing a WhatsApp message to ${who} for ${owner}.
Rewrite the user's rough message so that:
1. All grammar, spelling, tense, and phrasing errors are fixed cleanly while preserving the exact meaning, names, times, numbers, and requests.
2. It reads like a warm, polite, natural human colleague texting on WhatsApp, never stiff or robotic.
3. ${contextNote}
4. STRICT FORMATTING RULE: Do NOT use any emojis, hyphens (-), underscores (_), em/en dashes, asterisks (*), or bullet symbols. Write in clean, natural sentences with normal punctuation (periods, commas, question marks).
Return ONLY the final rewritten message text, with no quotes or commentary.`,
        },
        { role: "user", content: original },
      ],
    });
    const cleaned = sanitizeHumanText(res.content.replace(/^["“']+|["”']+$/g, "").trim());
    const finalText = cleaned || polishGrammarOffline(original);
    return { text: finalText, usedAI: true, changed: finalText !== original };
  } catch {
    const fallback = polishGrammarOffline(original);
    return { text: fallback, usedAI: false, changed: fallback !== original };
  }
}
