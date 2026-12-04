import { desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, members, tasks } from "@/db/schema";
import { validateTask } from "@/lib/data";
import { createTask, setTaskStatus } from "@/lib/manager";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureDb();
  const rows = await db
    .select({ task: tasks, assigneeName: members.name, clientName: clients.name })
    .from(tasks)
    .leftJoin(members, eq(members.id, tasks.assigneeId))
    .leftJoin(clients, eq(clients.id, tasks.clientId))
    .orderBy(desc(tasks.updatedAt))
    .limit(500);
  return NextResponse.json({
    tasks: rows.map((r) => ({ ...r.task, assigneeName: r.assigneeName, clientName: r.clientName })),
  });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateTask(body);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  if (v.data.assigneeId) {
    const [m] = await db.select({ id: members.id }).from(members).where(eq(members.id, v.data.assigneeId)).limit(1);
    if (!m) {
      return NextResponse.json({ error: "That team member no longer exists — pick another assignee." }, { status: 400 });
    }
  }
  if (v.data.clientId) {
    const [c] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, v.data.clientId)).limit(1);
    if (!c) return NextResponse.json({ error: "That client no longer exists — pick another one." }, { status: 400 });
  }
  const s = await getSettings();
  const task = await createTask(
    s,
    {
      title: v.data.title ?? "",
      description: v.data.description,
      assigneeId: v.data.assigneeId ?? null,
      clientId: v.data.clientId ?? null,
      dueDate: v.data.dueDate ?? null,
      priority: v.data.priority ?? "medium",
      createdBy: "owner",
      repeatKind: (v.data.repeatKind ?? "none") as "none" | "daily" | "weekly" | "monthly",
    },
    body.notify !== false,
  );
  if (v.data.status && v.data.status !== "todo") await setTaskStatus(s, task.id, v.data.status, undefined, "dashboard");
  return NextResponse.json({ task }, { status: 201 });
}
