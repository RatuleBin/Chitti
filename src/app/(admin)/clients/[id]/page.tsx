import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import DetailCrumb from "@/components/DetailCrumb";
import { asc, desc, eq } from "drizzle-orm";
import { ArrowLeft, Briefcase, CalendarClock, CircleDollarSign, Mail, MessageSquareText, Phone, Plus, Send, Users } from "lucide-react";
import { db, ensureDb } from "@/db";
import { clients, followups, milestones, members, projects, tasks, threads } from "@/db/schema";
import { Card, Pill, btn } from "@/components/ui";
import AvatarPicker from "@/components/AvatarPicker";
import { getSettings } from "@/lib/settings";
import { formatDay, formatDayClock, zonedNow } from "@/lib/time";
import { PRIORITY_STYLES, TASK_STATUS_LABEL, TASK_STATUS_STYLES, cn } from "@/lib/utils";
import { PROJECT_STATUS_LABEL, countTasks, projectHealth, type HealthLevel } from "@/lib/projects";
import { summarizeMoney } from "@/lib/money";

export const dynamic = "force-dynamic";

/** Whole days a due date is behind today, as the owner's calendar counts them. */
function daysLate(due: string, today: string) {
  const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.max(1, Math.round((utc(today) - utc(due)) / 86_400_000));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await ensureDb();
  const id = Number((await params).id);
  const [row] = await db.select({ name: clients.name }).from(clients).where(eq(clients.id, id)).limit(1);
  return { title: row?.name ?? "Client" };
}

const STATUS_TONE: Record<string, string> = {
  lead: "bg-slate-100 text-slate-700 ring-slate-200",
  onboarding: "bg-sky-50 text-sky-700 ring-sky-200",
  active: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  retainer: "bg-brand-50 text-brand-700 ring-brand-200",
  paused: "bg-amber-50 text-amber-800 ring-amber-200",
  completed: "bg-slate-100 text-slate-600 ring-slate-200",
};

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  await ensureDb();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const s = await getSettings();
  const today = zonedNow(s.timezone).date;
  const [client] = await db.select().from(clients).where(eq(clients.id, id)).limit(1);
  if (!client) notFound();

  const [projectRows, taskRows, milestoneRows, money, thread, followupRows] = await Promise.all([
    db.select().from(projects).where(eq(projects.clientId, id)).orderBy(asc(projects.dueDate), desc(projects.id)),
    db
      .select({
        id: tasks.id,
        projectId: tasks.projectId,
        title: tasks.title,
        status: tasks.status,
        priority: tasks.priority,
        dueDate: tasks.dueDate,
        completedDate: tasks.completedDate,
        assigneeName: members.name,
      })
      .from(tasks)
      .leftJoin(members, eq(members.id, tasks.assigneeId))
      .where(eq(tasks.clientId, id))
      .orderBy(asc(tasks.status), asc(tasks.dueDate), desc(tasks.id)),
    db
      .select({ projectId: milestones.projectId, status: milestones.status, dueDate: milestones.dueDate })
      .from(milestones)
      .innerJoin(projects, eq(projects.id, milestones.projectId))
      .where(eq(projects.clientId, id)),
    summarizeMoney([{ ...client, active: true }], today),
    db.select().from(threads).where(eq(threads.clientId, id)).limit(1),
    db.select().from(followups).where(eq(followups.clientId, id)).orderBy(asc(followups.dueDate)).limit(6),
  ]);

  const open = taskRows.filter((t) => t.status !== "done");
  const done = taskRows.filter((t) => t.status === "done");
  const overdue = open.filter((t) => t.dueDate && t.dueDate < today);
  const invoiceDue = client.invoiceDueDate ? formatDay(client.invoiceDueDate) : "";
  const invoiceLate = client.invoiceStatus === "pending" && Boolean(client.invoiceDueDate) && (client.invoiceDueDate ?? "") < today;
  const TONE: Record<HealthLevel, string> = {
    on_track: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    at_risk: "bg-amber-50 text-amber-800 ring-amber-200",
    off_track: "bg-rose-50 text-rose-700 ring-rose-200",
    done: "bg-slate-100 text-slate-700 ring-slate-200",
    not_started: "bg-slate-100 text-slate-600 ring-slate-200",
  };
  const health = projectRows.map((project) => {
    const own = taskRows.filter((t) => t.projectId === project.id);
    const counts = countTasks(own, today);
    const lateMilestones = milestoneRows.filter(
      (m) => m.projectId === project.id && m.status === "open" && m.dueDate && m.dueDate < today,
    ).length;
    return { project, health: projectHealth(project, counts, lateMilestones, today) };
  });

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <DetailCrumb label={client.name} />
      <Link href="/clients" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" /> Clients
      </Link>

      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <AvatarPicker name={client.name} src={client.avatar} shape="rounded" saveUrl={`/api/clients/${client.id}`} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{client.name}</h1>
              <Pill className={STATUS_TONE[client.status] ?? undefined}>{client.status}</Pill>
              {!client.active && <Pill>Inactive</Pill>}
              {client.autoReply && <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">Auto replies on</Pill>}
            </div>
            {client.company && client.company !== client.name && (
              <p className="mt-0.5 text-sm font-medium text-slate-600">{client.company}</p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              {client.phone && (
                <span className="flex items-center gap-1">
                  <Phone className="size-3" /> +{client.phone}
                </span>
              )}
              {client.email && (
                <span className="flex items-center gap-1">
                  <Mail className="size-3" /> {client.email}
                </span>
              )}
              {client.project && (
                <span className="flex items-center gap-1">
                  <Briefcase className="size-3" /> {client.project}
                </span>
              )}
            </div>
            {client.notes && <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">{client.notes}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/messages?client=${client.id}`} className={btn.secondary}>
              <MessageSquareText /> WhatsApp
            </Link>
            <Link href={`/clients?client=${client.id}`} className={btn.primary}>
              <Plus /> Manage
            </Link>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-xs text-slate-400">Open work</dt>
            <dd className="mt-1 text-lg font-semibold text-slate-900">{open.length}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-xs text-slate-400">Overdue</dt>
            <dd className={cn("mt-1 text-lg font-semibold", overdue.length ? "text-rose-600" : "text-slate-900")}>{overdue.length}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-xs text-slate-400">Finished</dt>
            <dd className="mt-1 text-lg font-semibold text-slate-900">{done.length}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-xs text-slate-400">Monthly</dt>
            <dd className="mt-1 text-lg font-semibold text-slate-900">
              {client.retainerAmount || (money.mrr ? `${money.symbol}${money.mrr.toLocaleString("en-US")}` : "—")}
            </dd>
          </div>
        </dl>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-slate-900">Deliverables</h2>
              <span className="text-xs text-slate-400">
                {open.length} open · {done.length} done
              </span>
            </div>
            {taskRows.length === 0 ? (
              <p className="mt-3 text-sm text-slate-400">No deliverables yet. Add one from the clients hub.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {[...open, ...done].slice(0, 20).map((task) => (
                  <li key={task.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className={cn("truncate text-sm font-medium text-slate-800", task.status === "done" && "text-slate-400 line-through")}>
                        {task.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Pill className={TASK_STATUS_STYLES[task.status]}>{TASK_STATUS_LABEL[task.status] ?? task.status}</Pill>
                        {task.priority !== "medium" && <Pill className={PRIORITY_STYLES[task.priority]}>{task.priority}</Pill>}
                        {task.assigneeName && (
                          <span className="flex items-center gap-1 text-[11px] text-slate-400">
                            <Users className="size-3" /> {task.assigneeName}
                          </span>
                        )}
                        {task.dueDate && task.status !== "done" && (
                          <span className={cn("text-[11px]", task.dueDate < today ? "font-medium text-rose-600" : "text-slate-400")}>
                            {task.dueDate < today
                              ? `${daysLate(task.dueDate, today)} ${daysLate(task.dueDate, today) === 1 ? "day" : "days"} late · ${formatDay(task.dueDate)}`
                              : `due ${formatDay(task.dueDate)}`}
                          </span>
                        )}
                        {task.status === "done" && task.completedDate && (
                          <span className="text-[11px] text-slate-400">done {formatDay(task.completedDate)}</span>
                        )}
                      </div>
                    </div>
                    <Link href={`/tasks?task=${task.id}`} className="shrink-0 text-xs font-medium text-brand-600 hover:text-brand-700">
                      Open
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="font-semibold text-slate-900">Projects</h2>
            {health.length === 0 ? (
              <p className="mt-3 text-sm text-slate-400">No project is linked to this client yet.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {health.map(({ project, health: h }) => (
                  <li key={project.id} className="rounded-xl border border-slate-100 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link href={`/projects/${project.id}`} className="text-sm font-semibold text-slate-800 hover:text-brand-700">
                        {project.name}
                      </Link>
                      <Pill className={TONE[h.level]}>{h.label}</Pill>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {PROJECT_STATUS_LABEL[project.status]}
                      {project.dueDate ? ` · due ${formatDay(project.dueDate)}` : ""}
                      {h.reason ? ` · ${h.reason}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="p-5">
            <h2 className="flex items-center gap-1.5 font-semibold text-slate-900">
              <CircleDollarSign className="size-4 text-emerald-600" /> Money
            </h2>
            <div className="mt-3 space-y-1.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Invoice</span>
                <span className="font-medium text-slate-800">{client.invoiceAmount || "—"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Status</span>
                <Pill
                  className={
                    client.invoiceStatus === "paid"
                      ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                      : client.invoiceStatus === "overdue" || invoiceLate
                        ? "bg-rose-50 text-rose-700 ring-rose-200"
                        : client.invoiceStatus === "pending"
                          ? "bg-amber-50 text-amber-800 ring-amber-200"
                          : undefined
                  }
                >
                  {client.invoiceStatus === "none" ? "Nothing open" : client.invoiceStatus}
                </Pill>
              </div>
              {invoiceDue && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Due</span>
                  <span className={cn("text-xs font-medium", invoiceLate ? "text-rose-600" : "text-slate-700")}>{invoiceDue}</span>
                </div>
              )}
              {client.retainerAmount && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Retainer</span>
                  <span className="text-xs font-medium text-slate-700">{client.retainerAmount}</span>
                </div>
              )}
            </div>
            <Link href="/payments" className={cn(btn.secondary, "mt-4 w-full")}>
              <Send /> Open payments
            </Link>
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-1.5 font-semibold text-slate-900">
              <CalendarClock className="size-4 text-brand-500" /> Follow-ups
            </h2>
            {followupRows.length === 0 ? (
              <p className="mt-3 text-sm text-slate-400">Nothing scheduled for this client.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {followupRows.map((f) => (
                  <li key={f.id} className="rounded-xl bg-slate-50 px-3 py-2 text-xs">
                    <p className="line-clamp-2 font-medium text-slate-700">{f.note}</p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {f.status === "sent" ? "Sent" : f.status === "failed" ? "Needs another try" : "Pending"} ·{" "}
                      {f.dueDate === today ? "Today" : formatDay(f.dueDate)} · {f.dueTime}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {thread[0] && (
            <Card className="p-5">
              <h2 className="font-semibold text-slate-900">Conversation</h2>
              <p className="mt-1 text-xs text-slate-400">
                {thread[0].needsAttention ? "Waiting on you" : "Up to date"} · last message {formatDayClock(thread[0].lastMessageAt, s.timezone)}
              </p>
              {thread[0].lastPreview && <p className="mt-2 line-clamp-3 text-sm text-slate-600">{thread[0].lastPreview}</p>}
              <Link href={`/messages?t=${thread[0].id}`} className={cn(btn.secondary, "mt-4 w-full")}>
                <MessageSquareText /> Open chat
              </Link>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
