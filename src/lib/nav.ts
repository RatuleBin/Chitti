import { and, eq, gt, ne, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { chatMessages, tasks, threads } from "@/db/schema";
import { getSettings } from "./settings";
import { zonedNow } from "./time";

export type NavCounts = { inbox: number; tasks: number; chat: number };

/**
 * The small numbers that belong on the sidebar: nipping at you, not decorating.
 * Overdue tasks, unread chats that need a reply, and new lines in the team chat since the
 * last one this browser read (`chatSince` is the message id the sidebar remembered).
 */
export async function navCounts(chatSince = 0): Promise<NavCounts> {
  await ensureDb();
  // "Today" is the owner's today, not UTC's — otherwise every evening in Dhaka counts tomorrow as overdue.
  const s = await getSettings();
  const today = zonedNow(s.timezone).date;

  const [inboxRow, taskRow, chatRow] = await Promise.all([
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
    db.select({ n: sql<number>`count(*)::int` }).from(chatMessages).where(gt(chatMessages.id, chatSince)),
  ]);

  return {
    inbox: inboxRow[0]?.n ?? 0,
    tasks: taskRow[0]?.n ?? 0,
    chat: chatRow[0]?.n ?? 0,
  };
}
