import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DetailCrumb from "@/components/DetailCrumb";
import { asc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { clients, members, projects } from "@/db/schema";
import ProjectWorkspace, { type ProjectDetailData } from "@/components/ProjectWorkspace";
import { getProjectDetail } from "@/lib/projects";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await ensureDb();
  const id = Number((await params).id);
  const [row] = await db.select({ name: projects.name }).from(projects).where(eq(projects.id, id)).limit(1);
  return { title: row?.name ?? "Project" };
}

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  await ensureDb();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const s = await getSettings();
  const today = zonedNow(s.timezone).date;
  const detail = await getProjectDetail(id, today);
  if (!detail) notFound();

  const [memberRows, clientRows] = await Promise.all([
    db.select({ id: members.id, name: members.name }).from(members).where(eq(members.active, true)).orderBy(asc(members.name)),
    db.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.active, true)).orderBy(asc(clients.name)),
  ]);

  const project: ProjectDetailData = {
    id: detail.id,
    name: detail.name,
    description: detail.description,
    clientId: detail.clientId,
    clientName: detail.clientName,
    clientPhone: detail.clientPhone,
    leadId: detail.leadId,
    leadName: detail.leadName,
    status: detail.status,
    priority: detail.priority,
    startDate: detail.startDate,
    dueDate: detail.dueDate,
    budget: detail.budget,
    counts: detail.counts,
    health: detail.health,
    tasks: detail.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      dueDate: t.dueDate,
      assigneeId: t.assigneeId,
      assigneeName: t.assigneeName ?? null,
      milestoneId: t.milestoneId,
    })),
    milestones: detail.milestones.map((m) => ({ id: m.id, title: m.title, dueDate: m.dueDate, status: m.status, notes: m.notes })),
    team: detail.team,
  };

  return (
    <>
      <DetailCrumb label={project.name} />
      <ProjectWorkspace initialProject={project} members={memberRows} clients={clientRows} today={today} />
    </>
  );
}
