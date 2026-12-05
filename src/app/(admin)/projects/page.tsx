import { asc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { clients, members } from "@/db/schema";
import ProjectsBoard, { type ProjectCardData } from "@/components/ProjectsBoard";
import { listProjects } from "@/lib/projects";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Projects" };

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await ensureDb();
  const sp = await searchParams;
  const requested = Number(Array.isArray(sp.client) ? sp.client[0] : sp.client);
  const initialClientFilter = Number.isInteger(requested) && requested > 0 ? String(requested) : "";
  const s = await getSettings();
  const today = zonedNow(s.timezone).date;

  const [rows, clientRows, memberRows] = await Promise.all([
    listProjects(today),
    db.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.active, true)).orderBy(asc(clients.name)),
    db.select({ id: members.id, name: members.name }).from(members).where(eq(members.active, true)).orderBy(asc(members.name)),
  ]);

  const projects: ProjectCardData[] = rows.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    clientId: p.clientId,
    clientName: p.clientName,
    leadId: p.leadId,
    leadName: p.leadName,
    status: p.status,
    priority: p.priority,
    startDate: p.startDate,
    dueDate: p.dueDate,
    budget: p.budget,
    counts: p.counts,
    milestonesTotal: p.milestonesTotal,
    milestonesDone: p.milestonesDone,
    nextMilestone: p.nextMilestone
      ? { id: p.nextMilestone.id, title: p.nextMilestone.title, dueDate: p.nextMilestone.dueDate }
      : null,
    lateMilestones: p.lateMilestones,
    health: p.health,
  }));

  return (
    <ProjectsBoard
      initialProjects={projects}
      clients={clientRows}
      members={memberRows}
      today={today}
      initialClientFilter={initialClientFilter}
    />
  );
}
