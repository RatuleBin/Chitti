import crypto from "node:crypto";
import { asc, desc, eq, inArray, or } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { checkins, clients, kudos, members, payments, projects, taskAssignees, tasks, updates, type Member } from "@/db/schema";
import { listProjects, type ProjectWithHealth } from "./projects";
import { listRecordings, type Recording } from "./recordings";
import { paymentTotals } from "./payments";
import type { MoneyTotal } from "./money";
import { addDays, parseWorkdays, weekdayOf, zonedNow } from "./time";
import type { PerformanceDay } from "@/components/MemberPerformance";

/** Unguessable, URL-safe token for a teammate's read-only portal. */
export function newPortalToken(): string {
  return crypto.randomBytes(18).toString("base64url");
}

/** Give a teammate a portal link, creating the token the first time it is needed. */
export async function ensurePortalToken(memberId: number): Promise<string | null> {
  await ensureDb();
  const [row] = await db
    .select({ id: members.id, token: members.portalToken })
    .from(members)
    .where(eq(members.id, memberId))
    .limit(1);
  if (!row) return null;
  if (row.token) return row.token;
  const token = newPortalToken();
  await db.update(members).set({ portalToken: token }).where(eq(members.id, memberId));
  return token;
}

/** Replace the token, so an old link stops working. */
export async function rotatePortalToken(memberId: number): Promise<string | null> {
  await ensureDb();
  const token = newPortalToken();
  const rows = await db
    .update(members)
    .set({ portalToken: token })
    .where(eq(members.id, memberId))
    .returning({ token: members.portalToken });
  return rows[0]?.token ?? null;
}

export async function findPortalMember(token: string): Promise<Member | null> {
  if (!token || token.length < 16 || token.length > 96) return null;
  await ensureDb();
  const [row] = await db.select().from(members).where(eq(members.portalToken, token)).limit(1);
  if (!row || !row.active) return null;
  return row;
}

export type PortalTask = {
  id: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  dueDate: string | null;
  completedDate: string | null;
  projectId: number | null;
  projectName: string | null;
  clientName: string | null;
  resources: { title: string; url: string }[] | null;
};

export type PortalProject = Pick<
  ProjectWithHealth,
  "id" | "name" | "status" | "dueDate" | "clientName" | "counts" | "health" | "milestonesTotal" | "milestonesDone"
>;

export type PortalPayment = {
  id: number;
  amount: string;
  note: string;
  status: string;
  paidAt: string | null;
  taskTitle: string | null;
  createdAt: string;
};

export type PortalReport = {
  weekDone: number;
  monthDone: number;
  openNow: number;
  onTimeRate: number | null;
  /** Whether today's update has landed — from the portal form or a WhatsApp reply. */
  reportedToday: boolean;
  /** Days in a row with an update, counting back from today (from yesterday if today is still open). */
  updateStreak: number;
  /** Updates in the last 7 days — shown as "5 of 7 days" on the page. */
  updatesThisWeek: number;
  updates: Array<{ date: string; completed: string; inProgress: string; blockers: string; status: string }>;
  kudos: Array<{ reason: string; fromName: string; createdAt: string }>;
};

/** The same performance card the owner sees on the team page, scoped to this member. */
export type PortalPerformance = {
  days: PerformanceDay[];
  response: { responded: number; asked: number } | null;
  updates: { days: number; expected: number };
  progress: { done: number; total: number };
  score: number | null;
  onLeave: boolean;
};

export type PortalView = {
  member: { id: number; name: string; role: string; department: string; phone: string; avatar?: string };
  today: string;
  companyName: string;
  ownerName: string;
  ownerPhone: string;
  callRoom: string;
  tasks: PortalTask[];
  projects: PortalProject[];
  payments: PortalPayment[];
  paymentTotals: { paid: MoneyTotal[]; pending: MoneyTotal[]; count: number; unreadable: number };
  recordings: Array<{ id: string; name: string; durationSec: number; createdAt: string }>;
  report: PortalReport;
  performance: PortalPerformance;
  token: string;
};

/** Everything a teammate may see about their own work — and nothing else. */
/**
 * The room name for this teammate's video call. It is derived from the private
 * token, so only the two people holding the link can ever land in the same room.
 */
export function portalCallRoom(token: string): string {
  return `m${crypto.createHash("sha256").update(token).digest("hex").slice(0, 24)}`;
}

export async function loadPortal(
  token: string,
  opts: { companyName: string; ownerName: string; ownerPhone?: string; timezone: string; workdays: string },
): Promise<PortalView | null> {
  const member = await findPortalMember(token);
  if (!member) return null;
  await ensureDb();

  const today = zonedNow(opts.timezone || "Asia/Dhaka").date;

  const sharedIds = (
    await db
      .select({ taskId: taskAssignees.taskId })
      .from(taskAssignees)
      .where(eq(taskAssignees.memberId, member.id))
  ).map((r) => r.taskId);
  const taskRows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      description: tasks.description,
      status: tasks.status,
      priority: tasks.priority,
      dueDate: tasks.dueDate,
      completedDate: tasks.completedDate,
      projectId: tasks.projectId,
      projectName: projects.name,
      clientName: clients.name,
      resources: tasks.resources,
    })
    .from(tasks)
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(clients, eq(clients.id, tasks.clientId))
    // Shared tasks appear in everyone's portal, with the same fields as the ones they lead.
    .where(
      or(
        eq(tasks.assigneeId, member.id),
        sharedIds.length ? inArray(tasks.id, sharedIds) : undefined,
      )!,
    )
    .orderBy(asc(tasks.status), asc(tasks.dueDate), desc(tasks.updatedAt));

  const projectIds = [...new Set(taskRows.map((t) => t.projectId).filter((id): id is number => typeof id === "number"))];
  const ledProjects = await db.select({ id: projects.id }).from(projects).where(eq(projects.leadId, member.id));
  const allProjectIds = [...new Set([...projectIds, ...ledProjects.map((p) => p.id)])];
  const projectRows = allProjectIds.length
    ? (await listProjects(today)).filter((p) => allProjectIds.includes(p.id))
    : [];

  const paymentRows = await db
    .select({
      id: payments.id,
      amount: payments.amount,
      note: payments.note,
      status: payments.status,
      paidAt: payments.paidAt,
      createdAt: payments.createdAt,
      taskTitle: tasks.title,
    })
    .from(payments)
    .leftJoin(tasks, eq(tasks.id, payments.taskId))
    .where(eq(payments.memberId, member.id))
    .orderBy(desc(payments.createdAt));

  const paymentList: PortalPayment[] = paymentRows.map((p) => ({
    id: p.id,
    amount: p.amount,
    note: p.note,
    status: p.status,
    paidAt: p.paidAt,
    taskTitle: p.taskTitle ?? null,
    createdAt: new Date(p.createdAt).toISOString(),
  }));

  const updateRows = await db
    .select({
      date: updates.date,
      completed: updates.completed,
      inProgress: updates.inProgress,
      blockers: updates.blockers,
      status: updates.status,
    })
    .from(updates)
    .where(eq(updates.memberId, member.id))
    .orderBy(desc(updates.date))
    .limit(14);

  const kudoRows = await db
    .select({ reason: kudos.reason, fromName: kudos.fromName, createdAt: kudos.createdAt })
    .from(kudos)
    .where(eq(kudos.memberId, member.id))
    .orderBy(desc(kudos.createdAt))
    .limit(6);

  const openNow = taskRows.filter((t) => t.status !== "done").length;
  // Counted from the owner's calendar day, not UTC: near midnight in Dhaka the two differ by a day.
  const weekAgo = addDays(today, -7);
  const monthAgo = addDays(today, -30);
  const doneRows = taskRows.filter((t) => t.status === "done" && t.completedDate);
  const weekDone = doneRows.filter((t) => (t.completedDate ?? "") >= weekAgo).length;
  const monthDone = doneRows.filter((t) => (t.completedDate ?? "") >= monthAgo).length;
  // On-time = finished on or before the day it was due. Tasks without a due date are not counted.
  const withDue = doneRows.filter((t) => t.dueDate);
  const onTime = withDue.filter((t) => (t.completedDate ?? "") <= (t.dueDate ?? ""));
  const onTimeRate = withDue.length === 0 ? null : Math.round((onTime.length / withDue.length) * 100);

  // The response record: reported today or not, how many of the last 7 days, and the streak.
  // Dates only, well past the 14 updates shown on the page, so a long streak is counted right.
  const dateRows = await db
    .select({ date: updates.date })
    .from(updates)
    .where(eq(updates.memberId, member.id))
    .orderBy(desc(updates.date))
    .limit(90);
  const updateDates = new Set(dateRows.map((d) => d.date));
  const reportedToday = updateDates.has(today);
  let updateStreak = 0;
  for (let d = reportedToday ? today : addDays(today, -1); updateDates.has(d); d = addDays(d, -1)) updateStreak += 1;
  const updatesThisWeek = dateRows.filter((d) => d.date >= weekAgo).length;

  // The performance report: the same 14-day window the owner sees, with the same honest
  // denominators — the update window clamps to this member's join date and only configured
  // workdays count as expected, so the numbers here match the team page exactly.
  const ckRows = await db
    .select()
    .from(checkins)
    .where(eq(checkins.memberId, member.id))
    .orderBy(desc(checkins.date))
    .limit(40);
  const perfUpdateRows = await db
    .select({ date: updates.date, quality: updates.quality, status: updates.status })
    .from(updates)
    .where(eq(updates.memberId, member.id))
    .orderBy(desc(updates.date))
    .limit(30);
  const WINDOW = 14;
  const windowDates = Array.from({ length: WINDOW }, (_, i) => addDays(today, i - (WINDOW - 1)));
  const windowSet = new Set(windowDates);
  const cksByDate = new Map(ckRows.map((c) => [c.date, c]));
  const uByDate = new Map<string, { quality: number | null; status: string }>();
  for (const u of perfUpdateRows) if (!uByDate.has(u.date)) uByDate.set(u.date, { quality: u.quality, status: u.status });
  const memberSince = member.createdAt.toISOString().slice(0, 10);
  const startIdx = windowDates.findIndex((d) => d >= memberSince);
  const activeDates = startIdx === -1 ? [] : windowDates.slice(startIdx);
  const workdaySet = new Set(parseWorkdays(opts.workdays));
  const expectedDays = activeDates.filter((d) => workdaySet.has(weekdayOf(d))).length;
  const perfUpdateDays = activeDates.filter((d) => uByDate.has(d)).length;
  const windowCks = ckRows.filter((c) => windowSet.has(c.date) && c.sentAt);
  const windowResponded = windowCks.filter((c) => c.status === "responded").length;
  const windowResponseRate = windowCks.length ? Math.round((windowResponded / windowCks.length) * 100) : null;
  const updateRate = expectedDays ? Math.min(100, Math.round((perfUpdateDays / expectedDays) * 100)) : null;
  const perfDone = taskRows.filter((t) => t.status === "done").length;
  const perfProgress = taskRows.length ? Math.round((perfDone / taskRows.length) * 100) : 0;
  const scoreParts: Array<[number, number]> = [];
  if (windowResponseRate !== null) scoreParts.push([windowResponseRate, 40]);
  if (updateRate !== null) scoreParts.push([updateRate, 30]);
  if (taskRows.length) scoreParts.push([perfProgress, 30]);
  const perfScore = scoreParts.length
    ? Math.round(scoreParts.reduce((sum, [v, w]) => sum + v * w, 0) / scoreParts.reduce((sum, [, w]) => sum + w, 0))
    : null;
  const perfDays: PerformanceDay[] = windowDates.map((date) => {
    const u = uByDate.get(date) ?? null;
    const ck = cksByDate.get(date) ?? null;
    const response = !ck?.sentAt ? ("none" as const) : ck.status === "responded" ? ("responded" as const) : ck.status === "missed" ? ("missed" as const) : ("pending" as const);
    return { date, label: String(Number(date.slice(8))), quality: u?.quality ?? null, updateStatus: u?.status ?? null, hasUpdate: Boolean(u), response };
  });

  const recordings = (await listRecordings()).filter((r: Recording) => r.memberId === member.id);

  return {
    member: {
      id: member.id,
      name: member.name,
      role: member.role,
      department: member.department,
      phone: member.phone,
      avatar: member.avatar,
    },
    today,
    companyName: opts.companyName,
    ownerName: opts.ownerName,
    ownerPhone: opts.ownerPhone ?? "",
    callRoom: portalCallRoom(token),
    token,
    tasks: taskRows,
    projects: projectRows.map((p) => ({
      id: p.id,
      name: p.name,
      status: p.status,
      dueDate: p.dueDate,
      clientName: p.clientName,
      counts: p.counts,
      health: p.health,
      milestonesTotal: p.milestonesTotal,
      milestonesDone: p.milestonesDone,
    })),
    payments: paymentList,
    paymentTotals: paymentTotals(paymentList),
    recordings: recordings.map((r) => ({ id: r.id, name: r.name, durationSec: r.durationSec, createdAt: r.createdAt })),
    report: {
      weekDone,
      monthDone,
      openNow,
      onTimeRate,
      reportedToday,
      updateStreak,
      updatesThisWeek,
      updates: updateRows.map((u) => ({
        date: u.date,
        completed: u.completed,
        inProgress: u.inProgress,
        blockers: u.blockers,
        status: u.status,
      })),
      kudos: kudoRows.map((k) => ({ reason: k.reason, fromName: k.fromName, createdAt: new Date(k.createdAt).toISOString() })),
    },
    performance: {
      days: perfDays,
      response: windowCks.length ? { responded: windowResponded, asked: windowCks.length } : null,
      updates: { days: perfUpdateDays, expected: expectedDays },
      progress: { done: perfDone, total: taskRows.length },
      score: perfScore,
      onLeave: Boolean(member.leaveUntil && member.leaveUntil >= today),
    },
  };
}
