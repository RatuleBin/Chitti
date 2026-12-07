import { asc, ne } from "drizzle-orm";
import { db } from "@/db";
import { clients, members, projects } from "@/db/schema";
import TaskBoard from "@/components/TaskBoard";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tasks" };

export default async function TasksPage() {
  const s = await getSettings();
  const [team, clientList, projectList] = await Promise.all([
    db.select({ id: members.id, name: members.name }).from(members).orderBy(asc(members.name)),
    db.select({ id: clients.id, name: clients.name }).from(clients).orderBy(asc(clients.name)),
    // Archived projects are finished business — they should not clutter the picker.
    db
      .select({ id: projects.id, name: projects.name, clientId: projects.clientId })
      .from(projects)
      .where(ne(projects.status, "archived"))
      .orderBy(asc(projects.name)),
  ]);
  return (
    <div>
      <TaskBoard members={team} clients={clientList} projects={projectList} today={zonedNow(s.timezone).date} />
    </div>
  );
}
