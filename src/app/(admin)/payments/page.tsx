import { asc, eq, or } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members, tasks } from "@/db/schema";
import PaymentsBoard from "@/components/PaymentsBoard";
import { PageHeader } from "@/components/ui";
import { listPayments } from "@/lib/payments";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Payments" };

export default async function PaymentsPage() {
  await ensureDb();
  const s = await getSettings();
  const [rows, team, taskRows] = await Promise.all([
    listPayments(),
    db
      .select({ id: members.id, name: members.name, avatar: members.avatar })
      .from(members)
      .where(eq(members.active, true))
      .orderBy(asc(members.name)),
    db
      .select({
        id: tasks.id,
        title: tasks.title,
        assigneeId: tasks.assigneeId,
      })
      .from(tasks)
      .where(
        or(
          eq(tasks.status, "todo"),
          eq(tasks.status, "in_progress"),
          eq(tasks.status, "done"),
        ),
      )
      .orderBy(asc(tasks.title))
      .limit(400),
  ]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payments"
        description="What each teammate has been paid and what is still owed, tied to the task it came from — the same history shows in their private portal."
      />
      <PaymentsBoard
        initial={rows}
        members={team}
        tasks={taskRows}
        today={zonedNow(s.timezone).date}
      />
    </div>
  );
}
