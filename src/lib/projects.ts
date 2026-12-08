import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import {
  clients,
  members,
  milestones,
  projects,
  tasks,
  type Milestone,
  type MilestoneStatus,
  type Priority,
  type Project,
  type ProjectStatus,
  type TaskStatus,
} from "@/db/schema";
import { isRealIsoDate, logActivity } from "./data";

export const PROJECT_STATUSES: readonly ProjectStatus[] = [
  "planned",
  "active",
  "on_hold",
  "completed",
  "archived",
] as const;

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  planned: "Planned",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  archived: "Archived",
};

export const MILESTONE_STATUSES: readonly MilestoneStatus[] = ["open", "done"] as const;

const PRIORITIES: readonly Priority[] = ["low", "medium", "high", "urgent"] as const;

/**
 * Plain text for names and notes. Unlike the WhatsApp sanitizer this keeps hyphens and
 * ampersands — "Sign-off" and "Design & build" are real project names, not chat prose.
 */
function cleanText(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type HealthLevel = "on_track" | "at_risk" | "off_track" | "done" | "not_started";

export type Health = { level: HealthLevel; label: string; reason: string };

export type ProjectCounts = {
  total: number;
  open: number;
  done: number;
  blocked: number;
  inProgress: number;
  overdue: number;
  dueSoon: number;
  progress: number;
};

export type ProjectWithHealth = Project & {
  clientName: string | null;
  leadName: string | null;
  leadAvatar?: string | null;
  counts: ProjectCounts;
  milestonesTotal: number;
  milestonesDone: number;
  nextMilestone: Milestone | null;
  lateMilestones: number;
  health: Health;
};

export type ProjectTask = {
  id: number;
  title: string;
  status: TaskStatus;
  priority: Priority;
  dueDate: string | null;
  completedDate: string | null;
  assigneeId: number | null;
  assigneeName: string | null;
  assigneeAvatar?: string | null;
  milestoneId: number | null;
  updatedAt: Date;
};

export type ProjectDetail = ProjectWithHealth & {
  clientPhone: string | null;
  clientStatus: string | null;
  tasks: ProjectTask[];
  milestones: Milestone[];
  team: Array<{ id: number; name: string; open: number }>;
};

const HEALTH_LABEL: Record<HealthLevel, string> = {
  on_track: "On track",
  at_risk: "At risk",
  off_track: "Off track",
  done: "Delivered",
  not_started: "Not started",
};

export function emptyCounts(): ProjectCounts {
  return { total: 0, open: 0, done: 0, blocked: 0, inProgress: 0, overdue: 0, dueSoon: 0, progress: 0 };
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function countTasks(
  rows: Array<{ status: TaskStatus; dueDate: string | null }>,
  today: string,
): ProjectCounts {
  const counts = emptyCounts();
  counts.total = rows.length;
  for (const t of rows) {
    if (t.status === "done") counts.done += 1;
    else {
      counts.open += 1;
      if (t.status === "blocked") counts.blocked += 1;
      if (t.status === "in_progress") counts.inProgress += 1;
      if (t.dueDate) {
        if (t.dueDate < today) counts.overdue += 1;
        else if (daysBetween(today, t.dueDate) <= 7) counts.dueSoon += 1;
      }
    }
  }
  counts.progress = counts.total === 0 ? 0 : Math.round((counts.done / counts.total) * 100);
  return counts;
}

/**
 * Health is derived, never typed by hand: a project is only "on track" while nothing is
 * overdue, nothing is blocked, and the runway still fits the work left.
 */
export function projectHealth(
  project: Pick<Project, "status" | "dueDate">,
  counts: ProjectCounts,
  lateMilestones: number,
  today: string,
): Health {
  const level = (l: HealthLevel, reason: string): Health => ({ level: l, label: HEALTH_LABEL[l], reason });
  if (project.status === "completed" || project.status === "archived") {
    return level("done", "Closed out");
  }
  if (project.status === "on_hold") return level("at_risk", "Paused by the team");
  if (counts.total === 0) return level("not_started", "No tasks on it yet");
  if (counts.overdue > 0) {
    return level("off_track", `${counts.overdue} task${counts.overdue === 1 ? " is" : "s are"} past the due date`);
  }
  if (project.dueDate && project.dueDate < today) return level("off_track", "Past the project deadline");
  if (counts.blocked > 0) {
    return level("at_risk", `${counts.blocked} blocked task${counts.blocked === 1 ? "" : "s"}`);
  }
  if (lateMilestones > 0) {
    return level("at_risk", `${lateMilestones} milestone${lateMilestones === 1 ? " is" : "s are"} behind`);
  }
  if (project.dueDate) {
    const left = daysBetween(today, project.dueDate);
    if (left <= 7 && counts.open > 0) {
      return level("at_risk", `${counts.open} task${counts.open === 1 ? "" : "s"} left with ${left} day${left === 1 ? "" : "s"} to go`);
    }
    if (left <= 21 && counts.progress < 40 && counts.open > 0) {
      return level("at_risk", `Only ${counts.progress}% done with ${left} days left`);
    }
  }
  if (counts.open === 0) return level("done", "Every task is done");
  return level("on_track", `${counts.open} open task${counts.open === 1 ? "" : "s"}, nothing overdue`);
}

function nextOpenMilestone(rows: Milestone[]): Milestone | null {
  const open = rows.filter((m) => m.status === "open");
  if (open.length === 0) return null;
  return open.sort((a, b) => {
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return a.id - b.id;
  })[0];
}

function buildRollup(
  project: Project,
  taskRows: Array<{ status: TaskStatus; dueDate: string | null }>,
  milestoneRows: Milestone[],
  today: string,
): Omit<ProjectWithHealth, "clientName" | "leadName"> {
  const counts = countTasks(taskRows, today);
  const lateMilestones = milestoneRows.filter((m) => m.status === "open" && m.dueDate && m.dueDate < today).length;
  return {
    ...project,
    counts,
    milestonesTotal: milestoneRows.length,
    milestonesDone: milestoneRows.filter((m) => m.status === "done").length,
    nextMilestone: nextOpenMilestone(milestoneRows),
    lateMilestones,
    health: projectHealth(project, counts, lateMilestones, today),
  };
}

/** Every project with its live rollup — task counts, milestone state, derived health. */
export async function listProjects(today: string, filter?: { clientId?: number; status?: string }): Promise<ProjectWithHealth[]> {
  await ensureDb();
  const where = filter?.clientId ? eq(projects.clientId, filter.clientId) : undefined;
  const rows = await db
    .select({ project: projects, clientName: clients.name, leadName: members.name, leadAvatar: members.avatar })
    .from(projects)
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(members, eq(members.id, projects.leadId))
    .where(where)
    .orderBy(desc(projects.updatedAt));

  const filtered = filter?.status ? rows.filter((r) => r.project.status === filter.status) : rows;
  const ids = filtered.map((r) => r.project.id);
  if (ids.length === 0) return [];

  const [taskRows, milestoneRows] = await Promise.all([
    db
      .select({ projectId: tasks.projectId, status: tasks.status, dueDate: tasks.dueDate })
      .from(tasks)
      .where(inArray(tasks.projectId, ids)),
    db.select().from(milestones).where(inArray(milestones.projectId, ids)),
  ]);

  return filtered.map((r) => {
    const rollup = buildRollup(
      r.project,
      taskRows.filter((t) => t.projectId === r.project.id),
      milestoneRows.filter((m) => m.projectId === r.project.id),
      today,
    );
    return { ...rollup, clientName: r.clientName ?? null, leadName: r.leadName ?? null, leadAvatar: r.leadAvatar ?? null };
  });
}

export async function getProjectDetail(id: number, today: string): Promise<ProjectDetail | null> {
  await ensureDb();
  const [row] = await db
    .select({ project: projects, clientName: clients.name, clientPhone: clients.phone, clientStatus: clients.status, leadName: members.name, leadAvatar: members.avatar })
    .from(projects)
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(members, eq(members.id, projects.leadId))
    .where(eq(projects.id, id))
    .limit(1);
  if (!row) return null;

  const [taskRows, milestoneRows] = await Promise.all([
    db
      .select({
        id: tasks.id,
        title: tasks.title,
        status: tasks.status,
        priority: tasks.priority,
        dueDate: tasks.dueDate,
        completedDate: tasks.completedDate,
        assigneeId: tasks.assigneeId,
        assigneeName: members.name,
        assigneeAvatar: members.avatar,
        milestoneId: tasks.milestoneId,
        updatedAt: tasks.updatedAt,
      })
      .from(tasks)
      .leftJoin(members, eq(members.id, tasks.assigneeId))
      .where(eq(tasks.projectId, id))
      .orderBy(asc(tasks.status), asc(tasks.dueDate), desc(tasks.updatedAt)),
    db.select().from(milestones).where(eq(milestones.projectId, id)).orderBy(asc(milestones.dueDate), asc(milestones.id)),
  ]);

  const rollup = buildRollup(row.project, taskRows, milestoneRows, today);

  const byAssignee = new Map<number, { id: number; name: string; avatar?: string | null; open: number }>();
  for (const t of taskRows) {
    if (!t.assigneeId || !t.assigneeName) continue;
    const entry = byAssignee.get(t.assigneeId) ?? { id: t.assigneeId, name: t.assigneeName, avatar: t.assigneeAvatar, open: 0 };
    if (t.status !== "done") entry.open += 1;
    byAssignee.set(t.assigneeId, entry);
  }

  return {
    ...rollup,
    clientName: row.clientName ?? null,
    clientPhone: row.clientPhone ?? null,
    clientStatus: row.clientStatus ?? null,
    leadName: row.leadName ?? null,
    leadAvatar: row.leadAvatar ?? null,
    tasks: taskRows,
    milestones: milestoneRows,
    team: [...byAssignee.values()].sort((a, b) => b.open - a.open),
  };
}

export type ProjectInput = Partial<typeof projects.$inferInsert>;

/** Shared validation for create and edit, so a bad payload never reaches the table. */
export function validateProject(body: Record<string, unknown>, partial = false): { data: ProjectInput } | { error: string } {
  const out: ProjectInput = {};

  if (body.name !== undefined || !partial) {
    const name = typeof body.name === "string" ? cleanText(body.name).trim() : "";
    if (!name) return { error: "Give the project a name." };
    out.name = name.slice(0, 160);
  }
  if (body.description !== undefined) {
    out.description = typeof body.description === "string" ? cleanText(body.description).slice(0, 2000) : "";
  }
  if (body.clientId !== undefined) {
    const n = Number(body.clientId);
    out.clientId = body.clientId === null || body.clientId === "" || !Number.isInteger(n) || n <= 0 ? null : n;
  }
  if (body.leadId !== undefined) {
    const n = Number(body.leadId);
    out.leadId = body.leadId === null || body.leadId === "" || !Number.isInteger(n) || n <= 0 ? null : n;
  }
  if (typeof body.status === "string" && body.status.trim()) {
    if (!(PROJECT_STATUSES as readonly string[]).includes(body.status)) {
      return { error: `Status must be one of: ${PROJECT_STATUSES.join(", ")}.` };
    }
    out.status = body.status as ProjectStatus;
  }
  if (typeof body.priority === "string" && body.priority.trim()) {
    if (!(PRIORITIES as readonly string[]).includes(body.priority)) {
      return { error: `Priority must be one of: ${PRIORITIES.join(", ")}.` };
    }
    out.priority = body.priority as Priority;
  }
  for (const key of ["startDate", "dueDate"] as const) {
    if (body[key] === undefined) continue;
    const raw = typeof body[key] === "string" ? body[key].trim() : "";
    if (!raw) {
      out[key] = null;
      continue;
    }
    const normalized = typeof raw === "string" ? raw.slice(0, 10) : "";
    if (!isRealIsoDate(normalized)) return { error: "Dates must be real dates, like 2026-12-05." };
    out[key] = normalized;
  }
  if (body.budget !== undefined) {
    out.budget = typeof body.budget === "string" ? cleanText(body.budget).slice(0, 80) : "";
  }
  if (out.startDate && out.dueDate && out.startDate > out.dueDate) {
    return { error: "The due date can't be before the start date." };
  }
  return { data: out };
}

export async function createProject(input: ProjectInput) {
  await ensureDb();
  const data = { ...input, name: input.name ?? "" };
  const [row] = await db.insert(projects).values(data).returning();
  // Keep the client's one-line "project" text pointing at real work, without overwriting a custom label.
  if (row.clientId) {
    const [c] = await db.select({ id: clients.id, project: clients.project }).from(clients).where(eq(clients.id, row.clientId)).limit(1);
    if (c && !c.project.trim()) {
      await db.update(clients).set({ project: row.name }).where(eq(clients.id, row.clientId));
    }
  }
  await logActivity("project", `Project created: ${row.name}`);
  return row;
}

export async function updateProject(id: number, input: ProjectInput) {
  await ensureDb();
  const patch: Record<string, unknown> = { ...input, updatedAt: new Date() };
  if (patch.status === "completed") patch.completedAt = new Date();
  else if (patch.status !== undefined) patch.completedAt = null;
  if (Object.keys(patch).length <= 1) throw new Error("Nothing to update");
  const [row] = await db.update(projects).set(patch).where(eq(projects.id, id)).returning();
  if (!row) return null;
  await logActivity("project", `Project updated: ${row.name}${input.status ? ` → ${PROJECT_STATUS_LABEL[input.status]}` : ""}`);
  return row;
}

export async function deleteProject(id: number): Promise<boolean> {
  await ensureDb();
  const [row] = await db.select({ name: projects.name }).from(projects).where(eq(projects.id, id)).limit(1);
  if (!row) return false;
  await db.delete(projects).where(eq(projects.id, id));
  await logActivity("project", `Project deleted: ${row.name}`);
  return true;
}

export type MilestoneInput = { title?: string; dueDate?: string | null; notes?: string; status?: MilestoneStatus };

export function validateMilestone(body: Record<string, unknown>, partial = false): { data: MilestoneInput } | { error: string } {
  const out: MilestoneInput = {};
  if (body.title !== undefined || !partial) {
    const title = typeof body.title === "string" ? cleanText(body.title).trim() : "";
    if (!title) return { error: "Give the milestone a title." };
    out.title = title.slice(0, 160);
  }
  if (body.dueDate !== undefined) {
    const raw = typeof body.dueDate === "string" ? body.dueDate.trim().slice(0, 10) : "";
    if (!raw) out.dueDate = null;
    else if (!isRealIsoDate(raw)) return { error: "Milestone dates must look like 2026-12-05." };
    else out.dueDate = raw;
  }
  if (body.notes !== undefined) out.notes = typeof body.notes === "string" ? cleanText(body.notes).slice(0, 500) : "";
  if (typeof body.status === "string" && body.status.trim()) {
    if (!(MILESTONE_STATUSES as readonly string[]).includes(body.status)) {
      return { error: `Milestone status must be one of: ${MILESTONE_STATUSES.join(", ")}.` };
    }
    out.status = body.status as MilestoneStatus;
  }
  return { data: out };
}

export async function createMilestone(projectId: number, input: MilestoneInput) {
  await ensureDb();
  const [row] = await db
    .insert(milestones)
    .values({ projectId, title: input.title ?? "", dueDate: input.dueDate ?? null, notes: input.notes ?? "", status: input.status ?? "open" })
    .returning();
  return row;
}

export async function updateMilestone(id: number, input: MilestoneInput) {
  await ensureDb();
  const patch: Record<string, unknown> = { ...input };
  if (input.status === "done") patch.completedAt = new Date();
  if (input.status === "open") patch.completedAt = null;
  if (Object.keys(patch).length === 0) throw new Error("Nothing to update");
  const [row] = await db.update(milestones).set(patch).where(eq(milestones.id, id)).returning();
  return row ?? null;
}

export async function deleteMilestone(id: number): Promise<boolean> {
  await ensureDb();
  const [row] = await db.select({ id: milestones.id }).from(milestones).where(eq(milestones.id, id)).limit(1);
  if (!row) return false;
  await db.delete(milestones).where(eq(milestones.id, id));
  return true;
}

/** Portfolio numbers for the projects header and the reports page. */
export async function projectPortfolio(today: string) {
  const rows = await listProjects(today);
  return {
    total: rows.length,
    active: rows.filter((p) => p.status === "active").length,
    atRisk: rows.filter((p) => p.health.level === "at_risk" || p.health.level === "off_track").length,
    delivered: rows.filter((p) => p.status === "completed").length,
    openTasks: rows.reduce((n, p) => n + p.counts.open, 0),
    overdueTasks: rows.reduce((n, p) => n + p.counts.overdue, 0),
  };
}

/** Count projects per client, for the clients hub. */
export async function projectCountsByClient(): Promise<Map<number, { total: number; active: number }>> {
  await ensureDb();
  const rows = await db
    .select({ clientId: projects.clientId, status: projects.status, n: sql<number>`count(*)::int` })
    .from(projects)
    .where(and(sql`${projects.clientId} is not null`))
    .groupBy(projects.clientId, projects.status);
  const map = new Map<number, { total: number; active: number }>();
  for (const r of rows) {
    if (!r.clientId) continue;
    const entry = map.get(r.clientId) ?? { total: 0, active: 0 };
    entry.total += r.n;
    if (r.status === "active") entry.active += r.n;
    map.set(r.clientId, entry);
  }
  return map;
}
