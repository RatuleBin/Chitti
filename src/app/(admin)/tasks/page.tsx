import { asc } from "drizzle-orm";
import { db } from "@/db";
import { clients, members } from "@/db/schema";
import TaskBoard from "@/components/TaskBoard";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tasks" };

export default async function TasksPage() {
  const s = await getSettings();
  const [team, clientList] = await Promise.all([
    db.select({ id: members.id, name: members.name }).from(members).orderBy(asc(members.name)),
    db.select({ id: clients.id, name: clients.name }).from(clients).orderBy(asc(clients.name)),
  ]);
  return (
    <div>
      <TaskBoard members={team} clients={clientList} today={zonedNow(s.timezone).date} />
    </div>
  );
}
