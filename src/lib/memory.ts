import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { clients, members, memories, projects, type MemoryKind, type MemorySource, type MemorySubjectKind } from "@/db/schema";
import { logActivity } from "./data";
import { sanitizeHumanText } from "./humanize";
import { formatDay } from "./time";

/**
 * Chitti's memory, kept with rules rather than a model. The owner says "remember that Acme prefers
 * email" (on WhatsApp, in Gonok or on the Memory page) and the sentence is kept as written. When it
 * names a teammate, a client or a project it is filed under that thing, so a question about Acme
 * brings it back without searching. Forgetting archives the entry instead of deleting it.
 */

export type MemoryRow = {
  id: number;
  kind: MemoryKind;
  text: string;
  subjectKind: MemorySubjectKind | null;
  subjectId: number | null;
  subjectName: string | null;
  source: MemorySource;
  createdAt: string;
  archivedAt: string | null;
};

/** Words that carry no meaning when matching a memory to a question. */
const STOP = new Set(
  "the a an and or of to for with about on in at is are was were be been being who what which when where why how do does did has have had this that these those it its their them they he she his her we you your our me my please can could would should tell show give need needs open close tasks task work working doing done today tomorrow yesterday week month year right now new latest status update updates progress say said saying anything something someone anyone every all remember forget know keeps keep mind note fact decision prefer preference".split(
    " ",
  ),
);
const wordsOf = (text: string) => [...new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)))];

/** Clean the owner's sentence: one space between words, no control characters, a sensible length. */
export function cleanMemoryText(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^(?:that|about)\s+/i, "")
    .trim()
    .slice(0, 500);
}

/** What kind of thing this is, from how it is said. The owner can also set it by hand. */
export function classifyMemory(text: string, hint?: string): MemoryKind {
  if (hint && ["note", "fact", "decision", "preference"].includes(hint)) return hint as MemoryKind;
  const t = text.toLowerCase();
  if (/^(decided|decision|we will|we won'?t|we are not|we'?re not|from now on|the plan is|going with|ruled out|no longer|rule\b|let'?s go with|settled)/.test(t) || /\b(we|i) (decided|agreed|settled|chose|ruled out)\b/.test(t)) return "decision";
  if (/^(prefer|please (always|never)|i (like|want|hate|love|need)|always |never |don'?t |do not |no more|keep (the|it)|shorter|brief)/.test(t)) return "preference";
  // What somebody else likes or wants is a fact about them.
  if (/\b(prefers?|likes?|wants?|hates?|needs?)\b/.test(t)) return "fact";
  return "note";
}

/** The teammate, client or project the text names, preferring the longest name. */
export async function findMemorySubject(text: string): Promise<{ kind: MemorySubjectKind; id: number; name: string } | null> {
  const lower = ` ${text.toLowerCase()} `;
  const [team, customerList, projectList] = await Promise.all([
    db.select({ id: members.id, name: members.name }).from(members),
    db.select({ id: clients.id, name: clients.name }).from(clients),
    db.select({ id: projects.id, name: projects.name }).from(projects),
  ]);
  const candidates: { kind: MemorySubjectKind; id: number; name: string }[] = [
    ...team.map((m) => ({ kind: "member" as const, id: m.id, name: m.name })),
    ...customerList.map((c) => ({ kind: "client" as const, id: c.id, name: c.name })),
    ...projectList.map((p) => ({ kind: "project" as const, id: p.id, name: p.name })),
  ];
  // A first name alone is enough for a teammate ("Rakib prefers..."); companies need their full name.
  let best: { kind: MemorySubjectKind; id: number; name: string } | null = null;
  for (const c of candidates) {
    const full = c.name.toLowerCase();
    const first = full.split(/\s+/)[0];
    const byFirst = first.length >= 4 && !STOP.has(first) && (lower.includes(` ${first} `) || lower.includes(` ${first}'`) || lower.includes(` ${first}.`));
    const hit = lower.includes(` ${full} `) || lower.includes(` ${full}'`) || byFirst;
    if (hit && (!best || c.name.length > best.name.length)) best = c;
  }
  return best;
}

export async function listMemories(includeArchived = false): Promise<MemoryRow[]> {
  await ensureDb();
  const rows = await db
    .select({
      memory: memories,
      memberName: members.name,
      clientName: clients.name,
      projectName: projects.name,
    })
    .from(memories)
    .leftJoin(members, and(eq(memories.subjectKind, "member"), eq(memories.subjectId, members.id)))
    .leftJoin(clients, and(eq(memories.subjectKind, "client"), eq(memories.subjectId, clients.id)))
    .leftJoin(projects, and(eq(memories.subjectKind, "project"), eq(memories.subjectId, projects.id)))
    .where(includeArchived ? undefined : isNull(memories.archivedAt))
    .orderBy(desc(memories.id));
  return rows.map((r) => ({
    id: r.memory.id,
    kind: r.memory.kind,
    text: r.memory.text,
    subjectKind: r.memory.subjectKind,
    subjectId: r.memory.subjectId,
    subjectName: r.memberName ?? r.clientName ?? r.projectName ?? null,
    source: r.memory.source,
    createdAt: new Date(r.memory.createdAt).toISOString(),
    archivedAt: r.memory.archivedAt ? new Date(r.memory.archivedAt).toISOString() : null,
  }));
}

export async function createMemory(input: { text: string; kind?: string; source: MemorySource }): Promise<MemoryRow & { subjectName: string | null }> {
  await ensureDb();
  const text = cleanMemoryText(input.text);
  const kind = classifyMemory(text, input.kind);
  const subject = await findMemorySubject(text);
  // The same sentence remembered twice is one memory, not two: "remember X" said again keeps
  // the original row (and stays out of the activity log) instead of piling up duplicates.
  const [kept] = await db
    .select()
    .from(memories)
    .where(and(eq(memories.text, text), isNull(memories.archivedAt)))
    .limit(1);
  if (kept) {
    return {
      id: kept.id,
      kind: kept.kind,
      text: kept.text,
      subjectKind: kept.subjectKind,
      subjectId: kept.subjectId,
      subjectName: subject?.name ?? null,
      source: kept.source,
      createdAt: new Date(kept.createdAt).toISOString(),
      archivedAt: null,
    };
  }
  const [row] = await db
    .insert(memories)
    .values({ kind, text, subjectKind: subject?.kind ?? null, subjectId: subject?.id ?? null, source: input.source })
    .returning();
  await logActivity("memory", `Remembered: ${text.slice(0, 120)}`);
  return {
    id: row.id,
    kind: row.kind,
    text: row.text,
    subjectKind: row.subjectKind,
    subjectId: row.subjectId,
    subjectName: subject?.name ?? null,
    source: row.source,
    createdAt: new Date(row.createdAt).toISOString(),
    archivedAt: null,
  };
}

/** Forget every active memory whose text contains all the distinctive words of the query. */
export async function forgetMemories(query: string): Promise<MemoryRow[]> {
  await ensureDb();
  const words = wordsOf(query);
  const active = await listMemories(false);
  const hits = words.length ? active.filter((m) => words.every((w) => m.text.toLowerCase().includes(w))) : [];
  if (!hits.length) return [];
  await db.update(memories).set({ archivedAt: new Date(), updatedAt: new Date() }).where(inArray(memories.id, hits.map((h) => h.id)));
  for (const m of hits) await logActivity("memory", `Forgotten: ${m.text.slice(0, 120)}`);
  return hits;
}

export async function archiveMemory(id: number, archive = true): Promise<boolean> {
  await ensureDb();
  const [row] = await db
    .update(memories)
    .set({ archivedAt: archive ? new Date() : null, updatedAt: new Date() })
    .where(eq(memories.id, id))
    .returning({ id: memories.id, text: memories.text });
  if (row) await logActivity("memory", `${archive ? "Forgotten" : "Remembered again"}: ${row.text.slice(0, 120)}`);
  return Boolean(row);
}

export type Recalled = MemoryRow & { why: "subject" | "words" };

/**
 * What the memory knows that bears on a question: first everything filed under the thing asked
 * about, then active memories that share its distinctive words. Preferences are always included,
 * because they are about how to answer rather than what to answer.
 */
export async function recallMemories(
  question: string,
  subject?: { kind: MemorySubjectKind; id: number } | null,
  limit = 4,
): Promise<Recalled[]> {
  return scoreMemories(await listMemories(false), question, subject, limit);
}

/** The scoring on its own, so a caller that already holds the active memories need not load them twice. */
export function scoreMemories(
  active: MemoryRow[],
  question: string,
  subject: { kind: MemorySubjectKind; id: number } | null | undefined,
  limit: number,
): Recalled[] {
  const words = wordsOf(question);
  const scored: { m: MemoryRow; why: Recalled["why"]; score: number }[] = [];
  for (const m of active) {
    if (m.kind === "preference") {
      scored.push({ m, why: "words", score: 0.5 });
      continue;
    }
    const sameSubject = subject && m.subjectKind === subject.kind && m.subjectId === subject.id;
    const textWords = wordsOf(m.text);
    const shared = words.filter((w) => textWords.includes(w)).length;
    if (sameSubject) scored.push({ m, why: "subject", score: 3 + shared });
    else if (shared >= 1 && words.length > 0) scored.push({ m, why: "words", score: shared });
  }
  return scored.sort((a, b) => b.score - a.score || b.m.id - a.m.id).slice(0, limit).map(({ m, why }) => ({ ...m, why }));
}

/** "I like short answers" and the like: the preferences that change how Gonok answers. */
export function memoryStyle(active: MemoryRow[]): { brief: boolean } {
  const prefs = active.filter((m) => m.kind === "preference").map((m) => m.text.toLowerCase());
  return { brief: prefs.some((t) => /\b(short|brief|concise|less detail|fewer lines|to the point|quickly)\b/.test(t)) };
}

const KIND_LABEL: Record<MemoryKind, string> = { note: "Noted", fact: "Fact", decision: "Decided", preference: "Preference" };

/** "Decided: hold the milestone" rather than "Decided: we decided to hold the milestone". */
export function memoryText(m: Pick<MemoryRow, "kind" | "text">): string {
  return m.kind === "decision" ? m.text.replace(/^(we |i )?(decided|agreed|settled) (to|that)\s*:?\s*/i, "") : m.text;
}

/** The memories as lines Chitti can say or show, newest first, one per line. */
export function memoryLines(rows: MemoryRow[]): string[] {
  return rows.map((m) => `${KIND_LABEL[m.kind]}: ${memoryText(m)}${m.subjectName ? ` (about ${m.subjectName})` : ""} (${formatDay(m.createdAt.slice(0, 10))})`);
}

/** The WhatsApp answer to "what do you remember": grouped by what it is about, newest first. */
export async function memoryRecallText(about?: string | null): Promise<string> {
  const all = await listMemories(false);
  if (!all.length) return "I am not keeping anything in mind yet. Tell me: remember that Acme prefers email.";
  let rows = all;
  let subjectName: string | null = null;
  if (about) {
    const subject = await findMemorySubject(about);
    const words = wordsOf(about);
    rows = all.filter((m) => (subject && m.subjectKind === subject.kind && m.subjectId === subject.id) || words.every((w) => m.text.toLowerCase().includes(w)));
    subjectName = subject?.name ?? about;
    if (!rows.length) return `I am not keeping anything in mind about ${subjectName}. Tell me: remember that ${subjectName} prefers email.`;
  }
  const loose: MemoryRow[] = [];
  const groups = new Map<string, MemoryRow[]>();
  for (const m of rows) {
    if (m.subjectName) groups.set(m.subjectName, [...(groups.get(m.subjectName) ?? []), m]);
    else loose.push(m);
  }
  const line = (m: MemoryRow) => `${KIND_LABEL[m.kind]}: ${memoryText(m)}`;
  // A group shows at most eight. The opening line counts everything, so when some are left out
  // the answer says so instead of ending as if that were all.
  const shown = (list: MemoryRow[]) => (list.length > 8 ? [...list.slice(0, 8).map(line), `and ${list.length - 8} more, on the Memory page`] : list.map(line));
  // A memory about nobody in particular sits right under the opening line. A heading such as
  // "Everything else" only means something when it separates such memories from the rest, and
  // here they always come first.
  const opening = [
    about ? `Here is what I am keeping in mind about ${subjectName}:` : `I am keeping ${all.length} ${all.length === 1 ? "thing" : "things"} in mind:`,
    ...shown(loose),
  ].join("\n");
  const blocks = [opening, ...[...groups.entries()].map(([name, list]) => [`About ${name}`, ...shown(list)].join("\n"))];
  return sanitizeHumanText(blocks.join("\n\n"));
}

/** Shorter lists when the owner has asked for brief answers: each block keeps its heading and a few lines. */
export function compactAnswer(answer: string, keep: number): string {
  return answer
    .split("\n\n")
    .map((block) => {
      const lines = block.split("\n");
      if (lines.length <= keep + 1) return block;
      const head = lines[0];
      const isList = !/:$/.test(head) || lines.length > 2;
      return isList ? [head, ...lines.slice(1, keep + 1), `and ${lines.length - 1 - keep} more`].join("\n") : block;
    })
    .join("\n\n");
}

