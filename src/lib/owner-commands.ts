import { parseDue } from "./time";

/**
 * Turns the owner's WhatsApp message into one of the things Chitti knows how to do — the
 * phrasings promised in the welcome message ("how is the team doing", "who has not updated
 * yet", "tell Piash …", "assign Piash a task by Friday", "polish …", "remind me to …",
 * "send a message to 01712…"). No model call: these are how people actually write these
 * requests, and a wrong guess costs more than an honest "I did not understand that".
 *
 * Pure on purpose: no database, no clock — the caller passes today's date in the owner's
 * timezone — so the whole thing can be exercised with a one-line script.
 */
export type OwnerCommand =
  | { type: "status" }
  | { type: "missing" }
  | { type: "help" }
  | { type: "read" }
  | { type: "chat" }
  | { type: "review"; query: string }
  | { type: "checkin" }
  | { type: "nudge" }
  | { type: "tell"; name: string | null; text: string }
  | {
      type: "assign";
      /** The first name; `names` holds all of them when several people share the task. */
      name: string | null;
      names: string[];
      title: string;
      dueDate: string | null;
      priority: "medium" | "high" | "urgent";
    }
  | { type: "polish"; text: string }
  | { type: "remind"; note: string; dueDate: string | null; dueTime: string }
  | { type: "text"; phone: string; text: string }
  | { type: "remember"; text: string }
  | { type: "forget"; query: string }
  | { type: "recall"; about: string | null }
  | { type: "unknown"; text: string };

/** Words that carry no meaning once the date they introduce has been read. */
const DATE_LEADS = /^(by|due|on|until|till|at|for)$/i;
const FILLER_START = /^(chitti[,\s]+|please\s+|hey\s+chitti[,\s]+|hi\s+chitti[,\s]+)/i;

const stripFiller = (text: string) =>
  text
    .replace(FILLER_START, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s,:;-]+|[\s.!]+$/g, "")
    .trim();

const clean = (text: string) =>
  text
    .replace(/^[\s"'“”‘’,:;-]+|[\s"'“”‘’.!,;]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Finds the first date phrase in `words` ("friday", "tomorrow", "in 3 days", "2026-12-10"),
 * returns it as YYYY-MM-DD, and hands back the words without it (and without the "by"/"due"
 * that introduced it).
 */
function takeDate(words: string[], today: string): { date: string | null; rest: string[] } {
  for (let i = 0; i < words.length; i++) {
    for (const n of [3, 2, 1]) {
      if (i + n > words.length) continue;
      const hit = parseDue(words.slice(i, i + n).join(" "), today);
      if (!hit) continue;
      const rest = words.slice();
      rest.splice(i, n);
      if (i > 0 && DATE_LEADS.test(rest[i - 1])) rest.splice(i - 1, 1);
      return { date: hit, rest };
    }
  }
  return { date: null, rest: words };
}

/** "at 5pm", "17:30", "at 9 in the morning" → "17:00"; null when no time is mentioned. */
function takeTime(text: string): { time: string | null; rest: string } {
  const re = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i;
  const m = re.exec(text);
  if (m) {
    let h = Number(m[1]) % 12;
    if (/pm/i.test(m[3])) h += 12;
    return { time: `${String(h).padStart(2, "0")}:${m[2] ?? "00"}`, rest: text.replace(m[0], " ") };
  }
  const m24 = /\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/.exec(text);
  if (m24) return { time: `${m24[1].padStart(2, "0")}:${m24[2]}`, rest: text.replace(m24[0], " ") };
  return { time: null, rest: text };
}

const hasPriority = (text: string): "medium" | "high" | "urgent" => {
  const t = text.toLowerCase();
  if (/\burgent\b|\basap\b|\btop priority\b/.test(t)) return "urgent";
  if (/\bhigh( priority)?\b|\bimportant\b/.test(t)) return "high";
  return "medium";
};

/** "assign Piash the task Fix login by friday" / "assign task Fix login to Piash by friday". */
/**
 * Names at the start of "assign Piash, Rakib and Sumaiya to fix the login bug": one or
 * several, separated by "and", a comma, "/" or "&". The caller decides what is really a
 * teammate, so "assign Mehedi and test the API" still works: the word that is not a person
 * goes back into the task title.
 */
function leadingNames(text: string): { names: string[]; rest: string } {
  const names: string[] = [];
  let rest = text.trim();
  for (let guard = 0; guard < 12; guard++) {
    const m = /^([a-z][a-z.'-]*)\b\s*(.*)$/i.exec(rest);
    if (!m) break;
    names.push(m[1]);
    rest = m[2].trim();
    const sep = /^(and|&|\+|\/|,)\s*/i.exec(rest);
    if (!sep) break;
    rest = rest.slice(sep[0].length).trim();
  }
  return { names, rest };
}

function parseAssign(rest: string, today: string): OwnerCommand {
  let names: string[] = [];
  let body = rest.trim();
  // "assign task Fix login to Piash and Rakib by friday"
  const toName = /^task\s+(.+?)\s+to\s+(.+?)\s*(?:by|due|on)\s+(.+)$/i.exec(body);
  if (toName) {
    const list = leadingNames(toName[2]);
    names = list.names;
    body = `${toName[1]} by ${toName[3]}${list.rest ? ` ${list.rest}` : ""}`;
  } else {
    const toNameOpen = /^task\s+(.+?)\s+to\s+(.+)$/i.exec(body);
    if (toNameOpen) {
      const list = leadingNames(toNameOpen[2]);
      names = list.names;
      body = `${toNameOpen[1]}${list.rest ? ` ${list.rest}` : ""}`;
    } else {
      // "assign Piash and Rakib to fix the login bug by friday"
      const list = leadingNames(body);
      names = list.names;
      body = list.rest.replace(/^(a|the)\s+task\b\s*/i, "").replace(/^(to|that|:)\s*/i, "");
    }
  }
  if (!names.length) names = [""];
  body = body.replace(/^["'"“”]|["'"“”]$/g, "").trim();
  const words = body ? body.split(" ") : [];
  const { date, rest: restWords } = takeDate(words, today);
  let title = clean(restWords.join(" ")).replace(/^(a|the)\s+task\b\s*/i, "");
  // "by friday" with nothing before it is a request for a task, not a task named "by friday".
  if (title && /^(by|due|on)\b/i.test(title)) title = "";
  const priority = hasPriority(title);
  title = title
    .replace(/\b(urgent|asap|top priority|high priority|high|important)\b[,.]*/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[,. ]+|[,. ]+$/g, "");
  return { type: "assign", name: names[0] || null, names, title, dueDate: date, priority };
}

/** "remind me to call the client on friday at 5pm". */
function parseRemind(rest: string, today: string): OwnerCommand {
  let body = rest.replace(/^(me\s+)?(to|that|about)\s+/i, "").replace(/^:\s*/, "").replace(/\bfor later\b/i, " ").trim();
  const { time, rest: withoutTime } = takeTime(body);
  const words = withoutTime.split(/\s+/).filter(Boolean);
  const { date, rest: restWords } = takeDate(words, today);
  const note = clean(restWords.join(" ")).replace(/^(to|that|about)\s+/i, "");
  return { type: "remind", note, dueDate: date ?? today, dueTime: time ?? "09:00" };
}

export function parseOwnerCommand(raw: string, today: string): OwnerCommand {
  const text = stripFiller(raw || "");
  const lower = text.toLowerCase();
  if (!lower) return { type: "unknown", text };

  // "What did the team say" asks about the chat, so it is read before the status rule can take "what's going on".
  if (/^(what did|what do) (the team|they|everyone|people|the guys) say|team chat$|chat (summary|digest|update|report)|(the )?chat$|what('s| is) (going on|happening) in (the |our )?chat|(any )?chat (news|messages)|what did (the )?team (say|write)/.test(lower)) {
    return { type: "chat" };
  }
  // The lookaheads keep a question about one thing ("what is the status of task 2",
  // "how is it going with Acme") out of the day-summary rule — it belongs to that thing.
  if (/^((how('s| is| are)? (the team|things|it going|everyone)|how are things)(?!(?: with| about)\b)|team status|status( report| update)?$|what('s| is) (going on|happening|the (team|status))(?!(?: of| with| for)\b)|day (report|summary)|wrap ?up|daily summary|summary$)/.test(lower)) {
    return { type: "status" };
  }
  if (/^(nudge|remind)( the team| everyone| all| the team members)?( who (has|have) ?n(?:o|')t updated)?( now)?$/.test(lower)) {
    return { type: "nudge" };
  }
  if (/who (has|have|did|had)?\s*n(o|')t|who (is|hasn'?t|has not|didn'?t|did not) (updated|checked|replied|sent|responded)|who('?s| is) (pending|outstanding|quiet|behind on updates)|missing updates|updates? (are )?pending|who hasn'?t/.test(lower)) {
    return { type: "missing" };
  }
  if (/^(help|what can you do|commands?|options)$/.test(lower)) return { type: "help" };
  if (/^(what should i (watch|know|do|look at)|anything i should (know|watch|look at)|advice|your (read|take)|my read|(daily )?read|risks?|where do you see (problems|trouble))$/.test(lower)) {
    return { type: "read" };
  }
  if (/^(send|start|do|run)( the| a| today'?s)? check ?in(s)?( now| with (the team|everyone))?$|^check in with (the team|everyone|all)$/.test(lower)) {
    return { type: "checkin" };
  }

  let m = /^(remind me|schedule a reminder|set a reminder|reminder)\b[:\s-]*(.*)$/i.exec(text);
  if (m) return parseRemind(m[2], today);

  // Chitti's memory: keep something in mind, let it go, or ask what is kept.
  m = /^(?:remember|keep in mind|don'?t forget|note to self|learn)(?: that)?[:\s-]+(.+)$/i.exec(text);
  const kept = m ? clean(m[1] ?? "").replace(/^(that|about)\s+/i, "") : "";
  if (kept) return { type: "remember", text: kept };
  m = /^(?:what do you (?:remember|know)|what are you remembering|what'?s in your memory|memory|memories|recall)(?: about| on)?[:\s-]*(.*)$/i.exec(lower);
  if (m) return { type: "recall", about: clean((m[1] ?? "").replace(/[?.!]+$/, "")) || null };
  m = /^(?:forget|drop|remove|stop remembering)(?: the)?(?: memory| note| that)?[:\s-]*(.*)$/i.exec(text);
  if (m) return { type: "forget", query: clean((m[1] ?? "").replace(/^(that|about)\s+/i, "")) };

  m = /^(polish|fix (the )?(grammar|wording|phrasing|writing)( of)?|clean up|rewrite|improve|make (this|it) (sound|read) (better|professional|nicer))( this| that| it)?( for me)?\s*[:\-]?\s*(.*)$/i.exec(text);
  // The draft is the last group (the optional fillers in between may or may not take part).
  const draft = m ? clean(m[m.length - 1] ?? "") : "";
  if (draft) return { type: "polish", text: draft };

  // A message to a phone number: "send 8801712345678 hello", "text 01712345678: meeting at 5".
  m = /^(send|text|message|whatsapp)( a message| a text| this)?( to)?\s*([+\d][\d\s\-()]{7,})\s*[:\-]?\s*(.*)$/i.exec(text);
  if (m) {
    const phone = (m[4] ?? "").replace(/\D/g, "");
    if (phone.length >= 10 && phone.length <= 15) {
      return { type: "text", phone, text: clean((m[5] ?? "").replace(/^(saying|that|:)\s*/i, "")) };
    }
  }

  m = /^(?:tell|ask|message|say to|send to)\s+(\S+)\s*(.*)$/i.exec(text);
  if (m) {
    const rest = `${m[1]} ${m[2] ?? ""}`.trim();
    const team = /^(the\s+team|everyone|everybody|all|team)\b\s*(.*)$/i.exec(rest);
    const body = clean((team ? team[2] : m[2] ?? "").replace(/^(that|to|:|about)\s*/i, ""));
    if (team) return { type: "tell", name: null, text: body };
    if (body) return { type: "tell", name: m[1], text: body };
  }

  m = /^(?:review|check)\s+(?:the\s+)?(?:task\s+)?(.+)$/i.exec(text);
  if (m && !/^in\b/i.test(m[1] ?? "")) return { type: "review", query: clean(m[1] ?? "") };

  m = /^(assign|give|create a task for|new task for)\s+(.*)$/i.exec(text);
  if (m) return parseAssign(m[2], today);

  return { type: "unknown", text };
}
