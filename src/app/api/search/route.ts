import { asc, ilike, or } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, members, tasks } from "@/db/schema";
import { listRecordings } from "@/lib/recordings";

export const dynamic = "force-dynamic";

const LIKE_LIMIT = 6;

/** Type-ahead search across people, clients and tasks for the ⌘K palette. */
export async function GET(req: NextRequest) {
  await ensureDb();
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) {
    return NextResponse.json({ query: q, people: [], clients: [], tasks: [], recordings: [] });
  }
  const like = `%${q.replace(/[%_]/g, "")}%`;

  const [people, clientRows, taskRows, recordings] = await Promise.all([
    db
      .select({ id: members.id, name: members.name, role: members.role, department: members.department })
      .from(members)
      .where(or(ilike(members.name, like), ilike(members.role, like), ilike(members.department, like)))
      .orderBy(asc(members.name))
      .limit(LIKE_LIMIT),
    db
      .select({ id: clients.id, name: clients.name, company: clients.company, status: clients.status })
      .from(clients)
      .where(or(ilike(clients.name, like), ilike(clients.company, like), ilike(clients.project, like)))
      .orderBy(asc(clients.name))
      .limit(LIKE_LIMIT),
    db
      .select({ id: tasks.id, title: tasks.title, status: tasks.status, dueDate: tasks.dueDate })
      .from(tasks)
      .where(ilike(tasks.title, like))
      .orderBy(asc(tasks.dueDate))
      .limit(LIKE_LIMIT),
    listRecordings()
      .then((rows) => rows.filter((r) => r.name.toLowerCase().includes(q.toLowerCase())).slice(0, LIKE_LIMIT))
      .catch(() => []),
  ]);

  return NextResponse.json({
    query: q,
    people,
    clients: clientRows,
    tasks: taskRows,
    recordings: recordings.map((r) => ({ id: r.id, name: r.name, durationSec: r.durationSec })),
  });
}
