import Link from "next/link";
import { gte, inArray, sql } from "drizzle-orm";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  ListChecks,
  MessageSquareText,
  FolderKanban,
  ReceiptText,
  Users,
  Wallet,
} from "lucide-react";
import { db, ensureDb } from "@/db";
import { messages, tasks, threads, updates } from "@/db/schema";
import PrintButton from "@/components/PrintButton";
import { Card, PageHeader, btn } from "@/components/ui";
import { listClientsWithDetails } from "@/lib/clients";
import { getDayReport } from "@/lib/data";
import { formatMoney, summarizeMoney } from "@/lib/money";
import { listProjects } from "@/lib/projects";
import { getSettings } from "@/lib/settings";
import { addDays, formatDay, zonedNow } from "@/lib/time";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports" };

const CLIENT_STATUS_ORDER = ["lead", "onboarding", "active", "retainer", "paused", "completed"] as const;
const STATUS_COLORS: Record<string, string> = {
  lead: "bg-amber-400",
  onboarding: "bg-violet-400",
  active: "bg-emerald-500",
  retainer: "bg-sky-500",
  paused: "bg-slate-300",
  completed: "bg-slate-400",
  todo: "bg-slate-400",
  in_progress: "bg-sky-500",
  blocked: "bg-rose-500",
  done: "bg-emerald-500",
};

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.max(4, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={cn("h-full rounded-full", color)} style={{ width: `${pct}%` }} />
    </div>
  );
}

function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  href,
}: {
  label: string;
  value: string | number;
  hint: string;
  icon: typeof Briefcase;
  tone: string;
  href: string;
}) {
  return (
    <Link href={href}>
      <Card className="h-full p-4 transition hover:border-slate-300 hover:shadow-sm">
        <div className="flex items-start justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
          <span className={cn("grid size-7 place-items-center rounded-lg", tone)}>
            <Icon className="size-3.5" />
          </span>
        </div>
        <p className="mt-2 text-2xl font-semibold leading-none tracking-tight text-slate-900">{value}</p>
        <p className="mt-1 text-[11px] text-slate-500">{hint}</p>
      </Card>
    </Link>
  );
}

function MoneyTile({
  label,
  value,
  hint,
  tone = "slate",
}: {
  label: string;
  value: string;
  hint: string;
  tone?: "slate" | "rose" | "emerald";
}) {
  const valueTone =
    tone === "rose" ? "text-rose-600" : tone === "emerald" ? "text-emerald-600" : "text-slate-900";
  return (
    <div className="p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={cn("mt-1.5 text-xl font-semibold leading-none tracking-tight", valueTone)}>{value}</p>
      <p className="mt-1 text-[11px] text-slate-500">{hint}</p>
    </div>
  );
}

export default async function ReportsPage() {
  await ensureDb();
  const s = await getSettings();
  const now = zonedNow(s.timezone);
  const weekAgo = addDays(now.date, -7);
  const weekAgoStamp = new Date(Date.parse(`${weekAgo}T00:00:00Z`));

  const [report, clientList, allTasks, updateRows, msgRows, threadRows, projectRows] = await Promise.all([
    getDayReport(s, now.date),
    listClientsWithDetails(),
    db
      .select({
        id: tasks.id,
        status: tasks.status,
        priority: tasks.priority,
        assigneeId: tasks.assigneeId,
        assigneeName: sql<string | null>`(select name from members where members.id = ${tasks.assigneeId})`,
        completedDate: tasks.completedDate,
        dueDate: tasks.dueDate,
        clientId: tasks.clientId,
      })
      .from(tasks),
    db.select({ memberId: updates.memberId, date: updates.date }).from(updates).where(gte(updates.date, weekAgo)),
    db
      .select({ direction: messages.direction, createdAt: messages.createdAt })
      .from(messages)
      .where(gte(messages.createdAt, weekAgoStamp)),
    db
      .select({ id: threads.id, needsAttention: threads.needsAttention })
      .from(threads)
      .where(inArray(threads.kind, ["client", "contact"])),
    listProjects(now.date),
  ]);

  const projectHealth = {
    active: projectRows.filter((p) => p.status === "active").length,
    onTrack: projectRows.filter((p) => p.health.level === "on_track").length,
    atRisk: projectRows.filter((p) => p.health.level === "at_risk").length,
    offTrack: projectRows.filter((p) => p.health.level === "off_track").length,
    delivered: projectRows.filter((p) => p.status === "completed").length,
  };
  const riskyProjects = projectRows
    .filter((p) => p.health.level === "at_risk" || p.health.level === "off_track")
    .sort((a, b) => (a.health.level === "off_track" ? -1 : 0) - (b.health.level === "off_track" ? -1 : 0))
    .slice(0, 5);

  const activeClients = clientList.filter((c) => c.active);
  const clientsByStatus = CLIENT_STATUS_ORDER.map((status) => ({
    status,
    count: clientList.filter((c) => c.status === status).length,
  })).filter((c) => c.count > 0);
  const maxClientCount = Math.max(1, ...clientsByStatus.map((c) => c.count));

  const openTasks = allTasks.filter((t) => t.status !== "done");
  const doneWeek = allTasks.filter((t) => t.completedDate && t.completedDate >= weekAgo);
  const overdue = openTasks.filter((t) => t.dueDate && t.dueDate < now.date);
  const unassigned = openTasks.filter((t) => t.assigneeId === null);
  const tasksByStatus = (["todo", "in_progress", "blocked", "done"] as const).map((status) => ({
    status,
    count: allTasks.filter((t) => t.status === status).length,
  }));
  const maxTaskStatus = Math.max(1, ...tasksByStatus.map((t) => t.count));

  const workload = report.members
    .map((md) => ({ name: md.member.name, open: md.openTasks.length, total: allTasks.filter((t) => t.assigneeId === md.member.id).length }))
    .sort((a, b) => b.open - a.open);
  const maxWorkload = Math.max(1, ...workload.map((w) => w.open));

  const unpaid = activeClients.filter((c) => c.invoiceStatus === "pending" || c.invoiceStatus === "overdue");
  const overdueInvoices = unpaid.filter(
    (c) => c.invoiceStatus === "overdue" || (c.invoiceDueDate ? c.invoiceDueDate < now.date : false),
  );

  const money = summarizeMoney(clientList, now.date);
  const moneyNotes: string[] = [];
  if (money.retainerUnreadable + money.invoiceUnreadable > 0) {
    moneyNotes.push(
      `${money.retainerUnreadable + money.invoiceUnreadable} amount${money.retainerUnreadable + money.invoiceUnreadable === 1 ? "" : "s"} couldn't be read as a number, so ${money.retainerUnreadable + money.invoiceUnreadable === 1 ? "it isn't" : "they aren't"} in these totals.`,
    );
  }
  if (money.oneOffRetainers > 0) {
    moneyNotes.push(
      `${money.oneOffRetainers} retainer${money.oneOffRetainers === 1 ? " is" : "s are"} typed without a monthly figure, so ${money.oneOffRetainers === 1 ? "it stays" : "they stay"} out of recurring revenue.`,
    );
  }
  if (money.mrrClients === 0 && money.openInvoices === 0) {
    moneyNotes.push("Add a retainer or invoice amount on a client to see money here.");
  }

  const inbound = msgRows.filter((m) => m.direction === "in").length;
  const outbound = msgRows.filter((m) => m.direction === "out").length;
  const needsReply = threadRows.filter((t) => t.needsAttention).length;

  const updatesWeek = updateRows.length;
  const participation = report.members.length
    ? Math.round((report.submitted.length / report.members.length) * 100)
    : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports"
        description={`Agency health for ${formatDay(now.date)} · last 7 days where it matters`}
        actions={
          <div className="no-print flex flex-wrap items-center gap-2">
            <PrintButton />
            <Link href="/tasks" className={btn.secondary}>
              <ListChecks /> Open tasks
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Active clients"
          value={activeClients.length}
          hint={`${clientList.length} total in the pipeline`}
          icon={Briefcase}
          tone="bg-indigo-50 text-indigo-600"
          href="/clients"
        />
        <StatTile
          label="Open work"
          value={openTasks.length}
          hint={`${doneWeek.length} completed in 7 days`}
          icon={ListChecks}
          tone="bg-sky-50 text-sky-600"
          href="/tasks"
        />
        <StatTile
          label="Overdue"
          value={overdue.length}
          hint={overdue.length ? "Tasks past their due date" : "Nothing past due"}
          icon={AlertTriangle}
          tone={overdue.length ? "bg-rose-50 text-rose-600" : "bg-slate-100 text-slate-500"}
          href="/tasks?filter=overdue"
        />
        <StatTile
          label="Open invoices"
          value={unpaid.length}
          hint={overdueInvoices.length ? `${overdueInvoices.length} overdue` : "None overdue"}
          icon={ReceiptText}
          tone={overdueInvoices.length ? "bg-amber-50 text-amber-600" : "bg-slate-100 text-slate-500"}
          href="/clients"
        />
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <Wallet className="size-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-slate-900">Money</h2>
          </div>
          <span className="text-[11px] text-slate-400">From the figures on each client</span>
        </div>
        <div className="grid divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <MoneyTile
            label="Recurring / month"
            value={money.mrr > 0 ? `${formatMoney(money.mrr, money.symbol)}` : "—"}
            hint={
              money.mrrClients > 0
                ? `${money.mrrClients} retainer client${money.mrrClients === 1 ? "" : "s"} on a monthly figure`
                : "No monthly retainers yet"
            }
          />
          <MoneyTile
            label="Invoiced & open"
            value={money.openInvoiced > 0 ? formatMoney(money.openInvoiced, money.symbol) : "—"}
            hint={
              money.openInvoices > 0
                ? `${money.openInvoices} invoice${money.openInvoices === 1 ? "" : "s"} waiting to be paid`
                : "Nothing outstanding"
            }
          />
          <MoneyTile
            label="Overdue"
            value={money.overdueAmount > 0 ? formatMoney(money.overdueAmount, money.symbol) : "—"}
            hint={
              money.overdueInvoices > 0
                ? `${money.overdueInvoices} past due — chase today`
                : "Nothing past due"
            }
            tone={money.overdueAmount > 0 ? "rose" : "slate"}
          />
        </div>
        {moneyNotes.length > 0 && (
          <ul className="space-y-1 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-[11px] text-slate-500">
            {moneyNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <FolderKanban className="size-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-slate-900">Project health</h2>
          </div>
          <Link href="/projects" className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-600 hover:text-brand-700">
            Projects <ArrowRight className="size-3" />
          </Link>
        </div>
        {projectRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-slate-500">
            No projects yet.{" "}
            <Link href="/projects" className="font-medium text-brand-600 hover:text-brand-700">
              Create the first one
            </Link>
            .
          </p>
        ) : (
          <>
            <div className="grid divide-y divide-slate-100 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <MoneyTile label="Active" value={String(projectHealth.active)} hint={`${projectRows.length} projects in total`} />
              <MoneyTile label="On track" value={String(projectHealth.onTrack)} hint="Nothing overdue or blocked" tone="emerald" />
              <MoneyTile label="At risk" value={String(projectHealth.atRisk)} hint="Deadline or blockers" />
              <MoneyTile
                label="Off track"
                value={String(projectHealth.offTrack)}
                hint={projectHealth.offTrack > 0 ? "Past due or overdue work" : "Nothing past due"}
                tone={projectHealth.offTrack > 0 ? "rose" : "slate"}
              />
            </div>
            {riskyProjects.length > 0 && (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {riskyProjects.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <Link href={`/projects/${p.id}`} className="min-w-0 truncate text-xs font-medium text-slate-800 hover:text-brand-700">
                      {p.name}
                    </Link>
                    <span
                      className={cn(
                        "shrink-0 text-[11px]",
                        p.health.level === "off_track" ? "font-medium text-rose-600" : "text-amber-600",
                      )}
                    >
                      {p.health.reason}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Pipeline */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <Briefcase className="size-4 text-slate-400" />
              <h2 className="text-sm font-semibold text-slate-900">Client pipeline</h2>
            </div>
            <Link href="/clients" className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-600 hover:text-brand-700">
              Clients <ArrowRight className="size-3" />
            </Link>
          </div>
          {clientsByStatus.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-slate-500">No clients yet.</p>
          ) : (
            <div className="space-y-3 p-4">
              {clientsByStatus.map((c) => (
                <div key={c.status}>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="font-medium capitalize text-slate-600">{c.status}</span>
                    <span className="font-semibold text-slate-800">{c.count}</span>
                  </div>
                  <Bar value={c.count} max={maxClientCount} color={STATUS_COLORS[c.status] ?? "bg-slate-400"} />
                </div>
              ))}
            </div>
          )}
          {overdueInvoices.length > 0 && (
            <div className="border-t border-slate-100 bg-rose-50/40 p-4">
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-600">
                <AlertTriangle className="size-3.5" /> Invoices to chase
              </p>
              <ul className="space-y-1.5">
                {overdueInvoices.slice(0, 4).map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 text-xs">
                    <Link href={`/clients?client=${c.id}`} className="truncate font-medium text-slate-800 hover:text-brand-700">
                      {c.name}
                    </Link>
                    <span className="shrink-0 text-[11px] text-rose-600">
                      {c.invoiceAmount || "amount not set"}
                      {c.invoiceDueDate ? ` · ${formatDay(c.invoiceDueDate)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        {/* Tasks */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="size-4 text-slate-400" />
              <h2 className="text-sm font-semibold text-slate-900">Work status</h2>
            </div>
            <Link href="/tasks" className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-600 hover:text-brand-700">
              Board <ArrowRight className="size-3" />
            </Link>
          </div>
          <div className="space-y-3 p-4">
            {tasksByStatus.map((t) => (
              <div key={t.status}>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="font-medium capitalize text-slate-600">{t.status.replace("_", " ")}</span>
                  <span className="font-semibold text-slate-800">{t.count}</span>
                </div>
                <Bar value={t.count} max={maxTaskStatus} color={STATUS_COLORS[t.status] ?? "bg-slate-400"} />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 divide-x divide-slate-100 border-t border-slate-100 text-center">
            <div className="px-2 py-3">
              <p className="text-sm font-semibold text-slate-900">{doneWeek.length}</p>
              <p className="text-[10px] uppercase tracking-wide text-slate-400">Done 7d</p>
            </div>
            <div className="px-2 py-3">
              <p className="text-sm font-semibold text-slate-900">{unassigned.length}</p>
              <p className="text-[10px] uppercase tracking-wide text-slate-400">Unassigned</p>
            </div>
            <div className="px-2 py-3">
              <p className="text-sm font-semibold text-slate-900">{activeClients.reduce((n, c) => n + c.openTasks.length, 0)}</p>
              <p className="text-[10px] uppercase tracking-wide text-slate-400">Deliverables</p>
            </div>
          </div>
        </Card>

        {/* Team */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <Users className="size-4 text-slate-400" />
              <h2 className="text-sm font-semibold text-slate-900">Team load</h2>
            </div>
            <Link href="/team" className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-600 hover:text-brand-700">
              Team <ArrowRight className="size-3" />
            </Link>
          </div>
          {workload.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-slate-500">Add teammates to see workload.</p>
          ) : (
            <div className="space-y-3 p-4">
              {workload.map((w) => (
                <div key={w.name}>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="truncate font-medium text-slate-700">{w.name}</span>
                    <span className="shrink-0 text-slate-500">
                      {w.open} open{w.total ? ` · ${w.total} total` : ""}
                    </span>
                  </div>
                  <Bar value={w.open} max={maxWorkload} color={w.open > 5 ? "bg-amber-500" : "bg-brand-500"} />
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 text-[11px]">
            <span className="text-slate-500">Updates submitted today</span>
            <span className="font-semibold text-slate-800">
              {report.submitted.length}/{report.members.length} ({participation}%)
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 text-[11px]">
            <span className="text-slate-500">Updates logged this week</span>
            <span className="font-semibold text-slate-800">{updatesWeek}</span>
          </div>
        </Card>

        {/* Comms */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <MessageSquareText className="size-4 text-slate-400" />
              <h2 className="text-sm font-semibold text-slate-900">Client & team comms</h2>
            </div>
            <Link href="/messages" className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-600 hover:text-brand-700">
              Inbox <ArrowRight className="size-3" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 p-4">
            {[
              { label: "Received (7d)", value: inbound, tone: "text-slate-900" },
              { label: "Sent (7d)", value: outbound, tone: "text-slate-900" },
              { label: "Needs a reply", value: needsReply, tone: needsReply ? "text-rose-600" : "text-slate-900" },
              { label: "Pending follow-ups", value: report.pendingFollowups.length, tone: "text-slate-900" },
            ].map((cell) => (
              <div key={cell.label} className="rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2.5">
                <p className={cn("text-lg font-semibold leading-none", cell.tone)}>{cell.value}</p>
                <p className="mt-1 text-[10px] uppercase tracking-wide text-slate-400">{cell.label}</p>
              </div>
            ))}
          </div>
          {needsReply > 0 && (
            <div className="flex items-center justify-between border-t border-slate-100 bg-amber-50/50 px-4 py-2.5">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-amber-700">
                <ClipboardList className="size-3.5" /> {needsReply} conversation{needsReply === 1 ? "" : "s"} waiting
              </span>
              <Link href="/messages?f=attention" className="text-[11px] font-semibold text-amber-700 underline underline-offset-2">
                Reply now
              </Link>
            </div>
          )}
        </Card>
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="size-4 text-emerald-500" />
          <p className="text-[12px] text-slate-600">
            {overdue.length === 0 && overdueInvoices.length === 0
              ? "No overdue work and no overdue invoices — the agency is clean."
              : `${overdue.length} overdue task${overdue.length === 1 ? "" : "s"} and ${overdueInvoices.length} overdue invoice${overdueInvoices.length === 1 ? "" : "s"} need a decision.`}
          </p>
        </div>
        <div className="flex gap-2">
          {overdue.length > 0 && (
            <Link href="/tasks?filter=overdue" className={cn(btn.secondary, "px-3 py-1.5 text-xs")}>
              Clear tasks
            </Link>
          )}
          {overdueInvoices.length > 0 && (
            <Link href="/clients" className={cn(btn.secondary, "px-3 py-1.5 text-xs")}>
              Chase invoices
            </Link>
          )}
        </div>
      </Card>
    </div>
  );
}
