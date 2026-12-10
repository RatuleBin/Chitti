import { eq, inArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { clients, members, milestones, projects } from "@/db/schema";
import { normalizeAssigneeIds, validateTask } from "@/lib/data";
import { listTasks } from "@/lib/task-list";
import { createTask, setTaskStatus } from "@/lib/manager";
import { publicBaseUrl } from "@/lib/url";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  return NextResponse.json(
    await listTasks({
      status: sp.get("status"),
      assigneeId: Number(sp.get("assigneeId")),
      clientId: Number(sp.get("clientId")),
      projectId: Number(sp.get("projectId")),
      limit: Number(sp.get("limit")),
    }),
  );
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateTask(body);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  // Everyone named must exist, whether one name or several.
  const assigneeIds = Array.isArray(body.assigneeIds) ? normalizeAssigneeIds(body.assigneeIds) : v.data.assigneeId ? [v.data.assigneeId] : [];
  if (assigneeIds.length) {
    const found = await db.select({ id: members.id }).from(members).where(inArray(members.id, assigneeIds));
    if (found.length !== assigneeIds.length) {
      return NextResponse.json({ error: "One of those team members no longer exists — pick the assignees again." }, { status: 400 });
    }
  }
  if (v.data.clientId) {
    const [c] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, v.data.clientId)).limit(1);
    if (!c) return NextResponse.json({ error: "That client no longer exists — pick another one." }, { status: 400 });
  }
  // A task filed under a project inherits that project's client, so the two views never disagree.
  let clientId = v.data.clientId ?? null;
  if (v.data.projectId) {
    const [p] = await db.select({ id: projects.id, clientId: projects.clientId }).from(projects).where(eq(projects.id, v.data.projectId)).limit(1);
    if (!p) return NextResponse.json({ error: "That project no longer exists — pick another one." }, { status: 400 });
    if (!clientId) clientId = p.clientId ?? null;
  }
  if (v.data.milestoneId) {
    const [ms] = await db
      .select({ id: milestones.id, projectId: milestones.projectId })
      .from(milestones)
      .where(eq(milestones.id, v.data.milestoneId))
      .limit(1);
    if (!ms) return NextResponse.json({ error: "That milestone no longer exists." }, { status: 400 });
    if (ms.projectId !== (v.data.projectId ?? null)) {
      return NextResponse.json({ error: "That milestone belongs to a different project." }, { status: 400 });
    }
  }

  const s = await getSettings();
  const task = await createTask(
    s,
    {
      title: v.data.title ?? "",
      description: v.data.description,
      assigneeId: v.data.assigneeId ?? null,
      assigneeIds,
      clientId,
      projectId: v.data.projectId ?? null,
      milestoneId: v.data.milestoneId ?? null,
      dueDate: v.data.dueDate ?? null,
      priority: v.data.priority ?? "medium",
      createdBy: "owner",
      repeatKind: (v.data.repeatKind ?? "none") as "none" | "daily" | "weekly" | "monthly",
      resources: v.data.resources ?? [],
    },
    body.notify !== false,
    publicBaseUrl(req.headers),
  );
  let created = task;
  if (v.data.status && v.data.status !== "todo") {
    created = (await setTaskStatus(s, task.id, v.data.status, undefined, "dashboard")) ?? task;
  }
  return NextResponse.json({ task: created }, { status: 201 });
}
