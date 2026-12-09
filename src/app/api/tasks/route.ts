import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, members, milestones, projects, tasks } from "@/db/schema";
import { attachAssignees, memberTaskCondition, normalizeAssigneeIds, validateTask } from "@/lib/data";
import { createTask, setTaskStatus } from "@/lib/manager";
import { publicBaseUrl } from "@/lib/url";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  await ensureDb();
  const sp = req.nextUrl.searchParams;
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 500, 1), 2000);
  const conditions: Array<SQL | undefined> = [];
  const status = sp.get("status");
  if (status) conditions.push(eq(tasks.status, status as (typeof tasks.$inferSelect)["status"]));
  // "Their tasks" means the ones they lead and the ones they share with others.
  const assignee = Number(sp.get("assigneeId"));
  if (Number.isInteger(assignee) && assignee > 0) conditions.push(await memberTaskCondition(assignee, false));
  const client = Number(sp.get("clientId"));
  if (Number.isInteger(client) && client > 0) conditions.push(eq(tasks.clientId, client));
  const project = Number(sp.get("projectId"));
  if (Number.isInteger(project) && project > 0) conditions.push(eq(tasks.projectId, project));
  const where = conditions.length ? and(...conditions) : undefined;

  const [rows, countRows] = await Promise.all([
    db
      .select({ task: tasks, assigneeName: members.name, assigneeAvatar: members.avatar, clientName: clients.name, projectName: projects.name })
      .from(tasks)
      .leftJoin(members, eq(members.id, tasks.assigneeId))
      .leftJoin(clients, eq(clients.id, tasks.clientId))
      .leftJoin(projects, eq(projects.id, tasks.projectId))
      .where(where)
      .orderBy(desc(tasks.updatedAt))
      .limit(limit),
    db.select({ n: sql<number>`count(*)::int` }).from(tasks).where(where),
  ]);
  const total = countRows[0]?.n ?? rows.length;
  return NextResponse.json({
    tasks: (await attachAssignees(rows.map((r) => ({ ...r.task, assigneeName: r.assigneeName, assigneeAvatar: r.assigneeAvatar, clientName: r.clientName, projectName: r.projectName })))),
    total,
    truncated: total > rows.length,
  });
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
