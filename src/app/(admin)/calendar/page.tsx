import { and, eq, isNotNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { clients, followups, members, tasks } from "@/db/schema";
import CalendarBoard, { type CalendarItem } from "@/components/CalendarBoard";
import { PageHeader, btn } from "@/components/ui";
import Link from "next/link";
import { ListChecks } from "lucide-react";
import { getSettings } from "@/lib/settings";
import { formatDay, normalizeDate, zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calendar" };

const STATUS_LABEL: Record<string, string> = {
  todo: "to do",
  in_progress: "in progress",
  blocked: "blocked",
  done: "done",
};

export default async function CalendarPage() {
  const s = await getSettings();
  const now = zonedNow(s.timezone);

  const [taskRows, followupRows, clientRows, leaveRows] = await Promise.all([
    db
      .select({
        id: tasks.id,
        title: tasks.title,
        dueDate: tasks.dueDate,
        status: tasks.status,
        assignee: members.name,
      })
      .from(tasks)
      .leftJoin(members, eq(tasks.assigneeId, members.id))
      .where(and(ne(tasks.status, "done"), isNotNull(tasks.dueDate))),
    db
      .select({
        id: followups.id,
        note: followups.note,
        dueDate: followups.dueDate,
        dueTime: followups.dueTime,
        name: followups.name,
        targetType: followups.targetType,
      })
      .from(followups)
      .where(eq(followups.status, "pending")),
    db
      .select({
        id: clients.id,
        name: clients.name,
        invoiceStatus: clients.invoiceStatus,
        invoiceAmount: clients.invoiceAmount,
        invoiceDueDate: clients.invoiceDueDate,
      })
      .from(clients)
      .where(and(eq(clients.active, true), isNotNull(clients.invoiceDueDate))),
    db
      .select({ id: members.id, name: members.name, leaveUntil: members.leaveUntil })
      .from(members)
      .where(isNotNull(members.leaveUntil)),
  ]);

  const items: CalendarItem[] = [
    ...taskRows
      .filter((t) => t.dueDate)
      .map((t) => ({
        id: `task-${t.id}`,
        kind: "task" as const,
        title: t.title,
        detail: [t.assignee?.split(" ")[0] ?? "Unassigned", STATUS_LABEL[t.status] ?? t.status].join(" · "),
        date: t.dueDate as string,
        href: `/tasks?task=${t.id}`,
        tone: "sky" as const,
      })),
    ...followupRows.map((f) => ({
      id: `followup-${f.id}`,
      kind: "followup" as const,
      title: f.note,
      detail: [f.name || (f.targetType === "owner" ? "You" : f.targetType), "follow-up"].join(" · "),
      date: f.dueDate,
      time: f.dueTime,
      href: "/followups",
      tone: "amber" as const,
    })),
    ...clientRows.flatMap((c) => {
      const due = normalizeDate(c.invoiceDueDate);
      if (!due) return [];
      return [
        {
          id: `invoice-${c.id}`,
          kind: "invoice" as const,
          title: `${c.name} invoice`,
          detail: [c.invoiceAmount || "Amount not set", c.invoiceStatus].join(" · "),
          date: due,
          href: `/clients?client=${c.id}`,
          tone: "rose" as const,
        },
      ];
    }),
    ...leaveRows
      .filter((m) => m.leaveUntil)
      .map((m) => ({
        id: `leave-${m.id}`,
        kind: "leave" as const,
        title: `${m.name.split(" ")[0]} back from leave`,
        detail: "Leave ends this day",
        date: m.leaveUntil as string,
        href: `/team/${m.id}`,
        tone: "violet" as const,
      })),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={`${formatDay(now.date)} · ${now.time}`}
        title="Calendar"
        description="Everything with a date in one place — task deadlines, follow-ups, client invoices and team leave."
        actions={
          <Link href="/tasks?new=1" className={btn.primary}>
            <ListChecks /> New task
          </Link>
        }
      />
      <CalendarBoard items={items} today={now.date} />
    </div>
  );
}
