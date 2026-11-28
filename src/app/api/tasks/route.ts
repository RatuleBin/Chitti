import { desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { members, tasks } from "@/db/schema";
import { validateTask } from "@/lib/data";
import { createTask, setTaskStatus } from "@/lib/manager";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureDb();
  const rows = await db
    .select({ task: tasks, assigneeName: members.name })
    .from(tasks)
    .leftJoin(members, eq(members.id, tasks.assigneeId))
    .orderBy(desc(tasks.updatedAt))
    .limit(500);
  return NextResponse.json({ tasks: rows.map((r) => ({ ...r.task, assigneeName: r.assigneeName })) });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateTask(body);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const s = await getSettings();
  const task = await createTask(
    s,
    {
      title: v.data.title ?? "",
      description: v.data.description,
      assigneeId: v.data.assigneeId ?? null,
      dueDate: v.data.dueDate ?? null,
      priority: v.data.priority ?? "medium",
      createdBy: "owner",
    },
    body.notify !== false,
  );
  if (v.data.status && v.data.status !== "todo") await setTaskStatus(s, task.id, v.data.status, undefined, "dashboard");
  return NextResponse.json({ task }, { status: 201 });
}
