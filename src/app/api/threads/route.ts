import { and, desc, eq, inArray, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { threads } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  await ensureDb();
  const sp = req.nextUrl.searchParams;
  const filter = sp.get("filter") || "all";
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 100, 1), 200);
  // Hide orphaned member threads whose team member was deleted (ON DELETE SET NULL leaves memberId = null)
  const validThread = or(ne(threads.kind, "member"), isNotNull(threads.memberId))!;
  const conditions: Array<SQL | undefined> = [validThread];
  if (filter === "team") conditions.push(inArray(threads.kind, ["member", "owner"]));
  else if (filter === "clients") conditions.push(eq(threads.kind, "client"));
  else if (filter === "contacts") conditions.push(eq(threads.kind, "contact"));
  else if (filter === "attention") conditions.push(eq(threads.needsAttention, true));

  const [rows, counts] = await Promise.all([
    db
      .select()
      .from(threads)
      .where(and(...conditions))
      .orderBy(desc(threads.lastMessageAt))
      .limit(limit),
    db
      .select({
        all: sql<number>`count(*)::int`,
        team: sql<number>`count(*) filter (where ${threads.kind} in ('member', 'owner'))::int`,
        clients: sql<number>`count(*) filter (where ${threads.kind} = 'client')::int`,
        contacts: sql<number>`count(*) filter (where ${threads.kind} = 'contact')::int`,
        attention: sql<number>`count(*) filter (where ${threads.needsAttention})::int`,
        unread: sql<number>`coalesce(sum(${threads.unread}), 0)::int`,
      })
      .from(threads)
      .where(validThread),
  ]);
  return NextResponse.json({ threads: rows, counts: counts[0] });
}
