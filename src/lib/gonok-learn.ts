/**
 * Gonok's learning loop — the storage half. Three kinds of row in `gonok_learned`:
 *
 *   asked  — a question he understood (question → intent), so the same idea in new words
 *            routes the same way next time: the paraphrase memory that grows by itself.
 *   taught — an answer the owner taught with "teach: <question> => <answer>", served before
 *            he gives up; teaching the same question again replaces it (the correction path).
 *   miss   — a question nobody could answer yet, kept so the owner can teach it and so a
 *            router that grows later can claim it back (rememberQuestion upgrades it in place).
 *
 * Matching is token overlap on normalized questions — no model calls, the same rule-based
 * philosophy as the rest of Chitti. Everything here is import-safe from any module: it never
 * imports the router (gonok.ts imports this, not the other way round).
 */
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { gonokLearned, jobRuns } from "@/db/schema";
import { logActivity } from "@/lib/data";

/**
 * Words that carry nothing when two questions are compared. Polarity stays in on purpose:
 * "who is blocked" and "who is not blocked" must never look alike.
 */
const STOP = new Set([
  "the", "a", "an", "is", "are", "was", "were", "be", "been", "am", "do", "does", "did",
  "has", "have", "had", "i", "we", "you", "it", "my", "our", "your", "me", "us", "this",
  "that", "these", "those", "there", "here", "of", "in", "on", "at", "to", "for", "from",
  "with", "by", "as", "or", "and", "what", "which", "who", "whom", "when", "where", "why",
  "how", "about", "into", "over", "up", "out", "off", "please", "gonok", "chitti",
]);

/** The form every comparison runs on: lowercase, greeting words gone, punctuation off.
 *  Letters and digits of any script survive — a question in Bengali is still a question. */
export function normalizeQuestion(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^(?:hi|hey|hello|gonok|chitti|please)\b[\s,:-]*/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(question: string): Set<string> {
  return new Set(normalizeQuestion(question).split(" ").filter((w) => w.length > 1 && !STOP.has(w)));
}

/** How much of the shorter question the two share — a real paraphrase shares most of itself. */
function overlap(a: string, b: string): { score: number; shared: number } {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return { score: 0, shared: 0 };
  let shared = 0;
  for (const w of ta) if (tb.has(w)) shared += 1;
  return { score: shared / Math.min(ta.size, tb.size), shared };
}

/** A paraphrase shares most of its words and at least two of them — one shared word is chance. */
const PARAPHRASE_AT = 0.65;
const PARAPHRASE_MIN_SHARED = 2;
/** A taught answer is the same question in the owner's words: stricter than a paraphrase. */
const TAUGHT_AT = 0.75;

/** Record a question Gonok understood. A miss that became answerable upgrades in place — the
 *  nightly review's job done at ask time, the moment the router grows. */
export async function rememberQuestion(raw: string, intent: string): Promise<void> {
  await ensureDb();
  const question = normalizeQuestion(raw);
  if (!question) return;
  const [row] = await db.select().from(gonokLearned).where(eq(gonokLearned.question, question)).limit(1);
  const now = new Date();
  if (!row) {
    await db.insert(gonokLearned).values({ question, intent, source: "asked", updatedAt: now });
  } else if (row.answer !== null) {
    // A taught answer stays the owner's — only the intent side learns from the router.
    await db.update(gonokLearned).set({ intent, updatedAt: now }).where(eq(gonokLearned.id, row.id));
  } else {
    await db.update(gonokLearned).set({ intent, source: "asked", updatedAt: now }).where(eq(gonokLearned.id, row.id));
  }
}

/** A question he could not answer: kept so the owner can teach it and the nightly review can
 *  keep an eye on it. Never overwrites a taught or understood row. */
export async function recordMiss(raw: string): Promise<void> {
  await ensureDb();
  const question = normalizeQuestion(raw);
  if (!question) return;
  const [row] = await db.select().from(gonokLearned).where(eq(gonokLearned.question, question)).limit(1);
  if (!row) {
    await db.insert(gonokLearned).values({ question, source: "miss" });
  } else if (row.answer === null && row.intent === null) {
    await db.update(gonokLearned).set({ updatedAt: new Date() }).where(eq(gonokLearned.id, row.id));
  }
}

/** An answer the owner taught. Teaching the same question again replaces the old answer.
 *  Returns false when there was nothing to store — punctuation alone is not a question —
 *  so the caller can say so instead of claiming "Learned". */
export async function teach(raw: string, answer: string): Promise<boolean> {
  await ensureDb();
  const question = normalizeQuestion(raw);
  const kept = answer.trim();
  if (!question || !kept) return false;
  const [row] = await db.select().from(gonokLearned).where(eq(gonokLearned.question, question)).limit(1);
  const now = new Date();
  if (!row) {
    await db.insert(gonokLearned).values({ question, answer: kept, source: "taught", updatedAt: now });
  } else {
    await db
      .update(gonokLearned)
      .set({ answer: kept, source: "taught", timesUsed: 0, updatedAt: now })
      .where(eq(gonokLearned.id, row.id));
  }
  return true;
}

/** Take back one taught answer or memory — the undo for a teaching mistake. */
export async function unlearn(raw: string): Promise<number> {
  await ensureDb();
  const question = normalizeQuestion(raw);
  if (!question) return 0;
  const gone = await db.delete(gonokLearned).where(eq(gonokLearned.question, question)).returning({ id: gonokLearned.id });
  return gone.length;
}

/** The best taught answer for this question, if one is close enough to be the same question. */
export async function takeTaught(raw: string): Promise<string | null> {
  await ensureDb();
  const question = normalizeQuestion(raw);
  if (!question) return null;
  const rows = await db
    .select()
    .from(gonokLearned)
    .where(isNotNull(gonokLearned.answer))
    .orderBy(desc(gonokLearned.updatedAt))
    .limit(300);
  let best: { row: (typeof rows)[number]; score: number } | null = null;
  for (const row of rows) {
    const { score } = overlap(question, row.question);
    if (row.question === question || score >= TAUGHT_AT) {
      if (!best || score > best.score) best = { row, score };
    }
  }
  if (!best) return null;
  await db
    .update(gonokLearned)
    .set({ timesUsed: sql`${gonokLearned.timesUsed} + 1`, updatedAt: new Date() })
    .where(eq(gonokLearned.id, best.row.id));
  return best.row.answer;
}

/** A question he has understood before, in other words: the intent to try again with. */
export async function takeParaphrase(raw: string): Promise<string | null> {
  await ensureDb();
  const question = normalizeQuestion(raw);
  if (!question) return null;
  const rows = await db
    .select()
    .from(gonokLearned)
    .where(isNotNull(gonokLearned.intent))
    .orderBy(desc(gonokLearned.updatedAt))
    .limit(250);
  let best: { row: (typeof rows)[number]; score: number } | null = null;
  for (const row of rows) {
    const { score, shared } = overlap(question, row.question);
    if (score >= PARAPHRASE_AT && shared >= PARAPHRASE_MIN_SHARED) {
      if (!best || score > best.score) best = { row, score };
    }
  }
  if (!best || !best.row.intent) return null;
  await db
    .update(gonokLearned)
    .set({ timesUsed: sql`${gonokLearned.timesUsed} + 1`, updatedAt: new Date() })
    .where(eq(gonokLearned.id, best.row.id));
  return best.row.intent;
}

export type LearnedStats = {
  remembered: number;
  taught: number;
  misses: number;
  used: number;
  missQuestions: string[];
};

/** The line for "what have you learned" — and the numbers the nightly review writes up.
 *  Counted in SQL, so the report stays true past any row limit. */
export async function learnedStats(): Promise<LearnedStats> {
  await ensureDb();
  const [counts] = await db
    .select({
      remembered: sql<number>`count(*) filter (where ${gonokLearned.intent} is not null)`,
      taught: sql<number>`count(*) filter (where ${gonokLearned.answer} is not null)`,
      misses: sql<number>`count(*) filter (where ${gonokLearned.answer} is null and ${gonokLearned.intent} is null)`,
      used: sql<number>`coalesce(sum(${gonokLearned.timesUsed}), 0)`,
    })
    .from(gonokLearned);
  const missRows = await db
    .select({ question: gonokLearned.question })
    .from(gonokLearned)
    .where(and(isNull(gonokLearned.answer), isNull(gonokLearned.intent)))
    .orderBy(desc(gonokLearned.updatedAt))
    .limit(3);
  return {
    remembered: Number(counts?.remembered ?? 0),
    taught: Number(counts?.taught ?? 0),
    misses: Number(counts?.misses ?? 0),
    used: Number(counts?.used ?? 0),
    missQuestions: missRows.map((r) => r.question),
  };
}

/** The nightly pass, claimed once a day like the other scheduled jobs: merges near-identical
 *  taught answers, clears miss rows a taught answer already covers, and keeps the question
 *  memory from growing without bound. Returns a line for the run log when anything changed,
 *  or null when there was nothing to do. The miss queue itself is never touched — those are
 *  the questions waiting for the owner. */
export async function nightlyLearningReview(today: string): Promise<string | null> {
  await ensureDb();
  const key = `gonok:learn:${today}`;
  const claimed = await db.insert(jobRuns).values({ key }).onConflictDoNothing().returning();
  if (!claimed.length) return null;

  let merged = 0;
  let cleared = 0;

  // Near-identical taught answers: keep the one that has actually been used.
  const taught = await db.select().from(gonokLearned).where(isNotNull(gonokLearned.answer));
  for (let i = 0; i < taught.length; i += 1) {
    for (let j = i + 1; j < taught.length; j += 1) {
      const a = taught[i];
      const b = taught[j];
      if (!a.answer || !b.answer) continue;
      const { score, shared } = overlap(a.question, b.question);
      if (score < 0.9 || shared < 2) continue;
      const keep = a.timesUsed >= b.timesUsed ? a : b;
      const drop = keep === a ? b : a;
      await db.delete(gonokLearned).where(eq(gonokLearned.id, drop.id));
      merged += 1;
    }
  }

  // A waiting miss that a taught answer already covers is answered on sight — leave the queue
  // with only the questions nobody has taught yet. The queue itself is capped too: months of
  // one-off phrasings must not pile up forever, and the newest misses are the ones worth asking.
  const MISS_CAP = 200;
  const waiting = await db
    .select()
    .from(gonokLearned)
    .where(and(isNull(gonokLearned.answer), isNull(gonokLearned.intent)))
    .orderBy(desc(gonokLearned.updatedAt));
  for (const row of waiting.slice(MISS_CAP)) {
    await db.delete(gonokLearned).where(eq(gonokLearned.id, row.id));
    cleared += 1;
  }
  for (const row of waiting.slice(0, MISS_CAP)) {
    const covers = taught.some((t) => {
      const { score, shared } = overlap(row.question, t.question);
      return score >= TAUGHT_AT && shared >= 2;
    });
    if (covers) {
      await db.delete(gonokLearned).where(eq(gonokLearned.id, row.id));
      cleared += 1;
    }
  }

  // The question memory is capped: the least recently used understood questions make room.
  const CAP = 400;
  const remembered = await db
    .select({ id: gonokLearned.id })
    .from(gonokLearned)
    .where(isNotNull(gonokLearned.intent))
    .orderBy(desc(gonokLearned.updatedAt));
  if (remembered.length > CAP) {
    for (const row of remembered.slice(CAP)) {
      await db.delete(gonokLearned).where(eq(gonokLearned.id, row.id));
      cleared += 1;
    }
  }

  if (!merged && !cleared) return null;
  const parts: string[] = [];
  if (merged) parts.push(`${merged} duplicate answer${merged === 1 ? "" : "s"} merged`);
  if (cleared) parts.push(`${cleared} row${cleared === 1 ? "" : "s"} cleared`);
  const line = parts.join(", ");
  await logActivity("gonok", `Gonok's nightly review tidied his learning loop: ${line}.`);
  return line;
}
