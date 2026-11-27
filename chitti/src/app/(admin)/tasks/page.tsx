import { asc } from "drizzle-orm";
import { db } from "@/db";
import { members } from "@/db/schema";
import TaskBoard from "@/components/TaskBoard";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tasks" };

export default async function TasksPage() {
  const s = await getSettings();
  const team = await db.select({ id: members.id, name: members.name }).from(members).orderBy(asc(members.name));
  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
      <TaskBoard members={team} today={zonedNow(s.timezone).date} />
    </div>
  );
}
