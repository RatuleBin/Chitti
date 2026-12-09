import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { clients, members, projects, tasks } from "@/db/schema";
import { attachAssignees, memberTaskCondition, type TaskAssigneeRef } from "./data";

export type TaskListRow = (typeof tasks.$inferSelect) & {
  assigneeName: string | null;
  assigneeAvatar: string | null;
  clientName: string | null;
  projectName: string | null;
  assignees: TaskAssigneeRef[];
};

/** Dates as the API sends them (ISO strings), so the page can hand the list straight to the client board. */
export function taskListJson(rows: TaskListRow[]) {
  return rows.map(({ createdAt, updatedAt, completedAt, ...rest }) => ({
    ...rest,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    completedAt: completedAt ? completedAt.toISOString() : null,
  }));
}

export type TaskListFilter = {
  status?: string | null;
  assigneeId?: number | null;
  clientId?: number | null;
  projectId?: number | null;
  limit?: number | null;
};

/**
 * The board's task list in one place, so the page (which renders the first screen on the
 * server) and `/api/tasks` (which refreshes it) always return the same shape.
 */
export async function listTasks(filter: TaskListFilter = {}): Promise<{ tasks: TaskListRow[]; total: number; truncated: boolean }> {
  await ensureDb();
  const limit = Math.min(Math.max(filter.limit || 500, 1), 2000);
  const conditions: Array<SQL | undefined> = [];
  if (filter.status) conditions.push(eq(tasks.status, filter.status as (typeof tasks.$inferSelect)["status"]));
  // "Their tasks" means the ones they lead and the ones they share with others.
  const assignee = Number(filter.assigneeId);
  if (Number.isInteger(assignee) && assignee > 0) conditions.push(await memberTaskCondition(assignee, false));
  const client = Number(filter.clientId);
  if (Number.isInteger(client) && client > 0) conditions.push(eq(tasks.clientId, client));
  const project = Number(filter.projectId);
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
  return {
    tasks: await attachAssignees(
      rows.map((r) => ({ ...r.task, assigneeName: r.assigneeName, assigneeAvatar: r.assigneeAvatar, clientName: r.clientName, projectName: r.projectName })),
    ),
    total,
    truncated: total > rows.length,
  };
}
