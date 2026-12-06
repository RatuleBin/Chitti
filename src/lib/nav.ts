import { and, eq, ne, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { supportSessions, tasks, threads } from "@/db/schema";
import { getSettings } from "./settings";
import { zonedNow } from "./time";

export type NavCounts = { inbox: number; tasks: number; support: number };

/**
 * The small numbers that belong on the sidebar: nipping at you, not decorating.
 * Overdue tasks, unread-with-attention chats, and support requests nobody answered yet.
 */
export async function navCounts(): Promise<NavCounts> {
  await ensureDb();
  // "Today" is the owner's today, not UTC's — otherwise every evening in Dhaka counts tomorrow as overdue.
  const s = await getSettings();
  const today = zonedNow(s.timezone).date;

  const [inboxRow, taskRow, supportRow] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(threads)
      .where(eq(threads.needsAttention, true)),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(tasks)
      .where(
        and(
          ne(tasks.status, "done"),
          sql`${tasks.dueDate} is not null and ${tasks.dueDate} < ${today}`,
        ),
      ),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(supportSessions)
      .where(sql`${supportSessions.status} in ('pending', 'opened')`),
  ]);

  return {
    inbox: inboxRow[0]?.n ?? 0,
    tasks: taskRow[0]?.n ?? 0,
    support: supportRow[0]?.n ?? 0,
  };
}
