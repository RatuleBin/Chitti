import Link from "next/link";
import {
  Check,
  AlertTriangle,
  ArrowRight,
  FolderKanban,
  Briefcase,
  BrainCircuit,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Inbox,
  ListChecks,
  MessageCircle,
  MessageSquareText,
  MessagesSquare,
  MonitorPlay,
  Play,
  ReceiptText,
  Sparkles,
  Users,
  Video,
  type LucideIcon,
} from "lucide-react";
import { AskUpdateButton, AutoRefresh, QuickActions } from "@/components/QuickActions";
import { Avatar, Card, Pill, btn } from "@/components/ui";
import { readReport, relativeDay } from "@/lib/brain";
import { getDayReport, type MemberDay } from "@/lib/data";
import { listClientsWithDetails } from "@/lib/clients";
import { listProjects } from "@/lib/projects";
import { listRecordings } from "@/lib/recordings";
import { getEvolutionConfig } from "@/lib/evolution";
import { getSettings } from "@/lib/settings";
import { formatDay, greetingFor, parseHHMM, zonedNow } from "@/lib/time";
import { UPDATE_STATUS_STYLES, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Home" };

const CLIENT_STATUS_BADGE: Record<string, string> = {
  lead: "bg-amber-50 text-amber-700 ring-amber-200",
  onboarding: "bg-violet-50 text-violet-700 ring-violet-200",
  active: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  retainer: "bg-sky-50 text-sky-700 ring-sky-200",
  completed: "bg-slate-100 text-slate-600 ring-slate-200",
  paused: "bg-slate-50 text-slate-400 ring-slate-200",
};

const INVOICE_BADGE: Record<string, string> = {
  overdue: "bg-rose-50 text-rose-700 ring-rose-200",
  pending: "bg-amber-50 text-amber-700 ring-amber-200",
  draft: "bg-slate-100 text-slate-600 ring-slate-200",
  paid: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

function memberState(md: MemberDay, workday: boolean) {
  if (md.onLeave) return { label: "On leave", cls: "bg-violet-50 text-violet-700 ring-violet-200" };
  if (md.merged) return { label: md.merged.status, cls: UPDATE_STATUS_STYLES[md.merged.status] };
  if (!workday) return { label: "Day off", cls: UPDATE_STATUS_STYLES.Off };
  if (md.checkin?.status === "missed") return { label: "Missed", cls: UPDATE_STATUS_STYLES.Missed };
  if (md.checkin?.sentAt) return { label: md.checkin.remindedAt ? "Reminded" : "Waiting", cls: UPDATE_STATUS_STYLES.Waiting };
  return { label: "Pending", cls: UPDATE_STATUS_STYLES.Off };
}

function Kpi({
  label,
  value,
  sub,
  icon: Icon,
  tone,
  href,
}: {
  label: string;
  value: string | number;
  sub: string;
  icon: LucideIcon;
  tone: string;
  href: string;
}) {
  return (
    <Link href={href} className="group block">
      <Card className="h-full px-4 py-3 transition hover:border-slate-300 hover:shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
          <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", tone)}>
            <Icon className="size-3.5" />
          </span>
        </div>
        <p className="mt-1.5 text-2xl font-semibold leading-none tracking-tight text-slate-900">{value}</p>
        <p className="mt-1 truncate text-[11px] text-slate-500">{sub}</p>
      </Card>
    </Link>
  );
}

const clipLength = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
};

type Attention = {
  key: string;
  title: string;
  detail: string;
  href: string;
  tone: "rose" | "amber" | "sky";
  icon: LucideIcon;
};

const TONE: Record<Attention["tone"], { row: string; chip: string }> = {
  rose: { row: "bg-rose-50 text-rose-600", chip: "text-rose-600" },
  amber: { row: "bg-amber-50 text-amber-600", chip: "text-amber-600" },
  sky: { row: "bg-sky-50 text-sky-600", chip: "text-sky-600" },
};

export default async function HomePage() {
  const s = await getSettings();
  const now = zonedNow(s.timezone);
  const [r, clientList, recordings, projectRows] = await Promise.all([
    getDayReport(s, now.date),
    listClientsWithDetails(),
    listRecordings(),
    listProjects(now.date),
  ]);
  const liveProjects = projectRows.filter((p) => p.status === "active" || p.status === "planned");
  const projectsByRisk = [...liveProjects].sort((a, b) => {
    const rank: Record<string, number> = { off_track: 0, at_risk: 1, not_started: 2, on_track: 3, done: 4 };
    const diff = (rank[a.health.level] ?? 9) - (rank[b.health.level] ?? 9);
    if (diff !== 0) return diff;
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    return a.name.localeCompare(b.name);
  });
  const projectsAtRisk = liveProjects.filter((p) => p.health.level === "at_risk" || p.health.level === "off_track").length;
  const latestRecording = recordings[0] ?? null;

  const wa = getEvolutionConfig().configured;
  const whatsappLive = wa && s.waState === "open";
  const disconnected = wa && s.waState === "close" && Boolean(s.chittiNumber);

  const activeClients = clientList.filter((c) => c.active);
  const unpaid = activeClients.filter((c) => c.invoiceStatus === "pending" || c.invoiceStatus === "overdue");
  const overdueInvoices = unpaid.filter(
    (c) => c.invoiceStatus === "overdue" || (c.invoiceDueDate ? c.invoiceDueDate < now.date : false),
  );
  const openDeliverables = activeClients.reduce((sum, c) => sum + c.openTasks.length, 0);
  // The same judgement the evening summary sends on WhatsApp, shown here first thing.
  const reads = readReport(r, clientList, s.workdays, (at) => zonedNow(s.timezone, at instanceof Date ? at : new Date(at)).date);

  // Nobody is "missing" at nine in the morning: an update is only expected once the check-in
  // is near or has gone out. Before that the team strip still shows who has reported.
  const checkinAt = parseHHMM(s.checkinTime) ?? 19 * 60;
  const expectingUpdates = now.minutes >= checkinAt - 60 || r.missing.some((md) => md.checkin?.sentAt);
  const attention: Attention[] = [
    ...r.overdue.slice(0, 4).map((t) => ({
      key: `task-${t.id}`,
      title: t.title,
      detail: `Task overdue${t.assigneeName ? ` · ${t.assigneeName.split(" ")[0]}` : ""}`,
      href: "/tasks?filter=overdue",
      tone: "rose" as const,
      icon: ListChecks,
    })),
    ...overdueInvoices.slice(0, 3).map((c) => ({
      key: `inv-${c.id}`,
      title: `${c.name} invoice`,
      detail: `${c.invoiceAmount || "Amount not set"} · ${c.invoiceDueDate ? `due ${formatDay(c.invoiceDueDate)}` : "overdue"}`,
      href: `/clients?client=${c.id}`,
      tone: "rose" as const,
      icon: ReceiptText,
    })),
    ...r.inbox.attention.slice(0, 3).map((t) => ({
      key: `msg-${t.id}`,
      title: t.name || `+${t.phone}`,
      detail: t.lastPreview || "Waiting for your reply",
      href: `/messages?t=${t.id}`,
      tone: "amber" as const,
      icon: MessageSquareText,
    })),
    ...(expectingUpdates ? r.missing : []).slice(0, 3).map((md) => ({
      key: `upd-${md.member.id}`,
      title: md.member.name,
      detail: "No update yet today",
      href: `/messages?member=${md.member.id}`,
      tone: "amber" as const,
      icon: ClipboardList,
    })),
    // What Chitti remembered from the chat: a blocker said out loud comes before a quiet update.
    ...r.chatSignals
      .filter((c) => c.kind !== "progress")
      .slice(0, 3)
      .map((c) => {
        const first = c.memberName.split(" ")[0];
        const saidOn = c.createdAt ? zonedNow(s.timezone, new Date(c.createdAt)).date : now.date;
        const older = saidOn < now.date;
        return {
          key: `chat-${c.id}`,
          title:
            c.kind === "blocker"
              ? `${first} is blocked${c.taskTitle ? ` on ${c.taskTitle}` : ""}${older ? ` since ${relativeDay(saidOn, now.date)}` : ""}`
              : c.kind === "away"
                ? `${first} is away ${relativeDay(c.date ?? now.date, now.date)}`
                : c.kind === "done"
                  ? `${first} says ${c.taskTitle ?? "a task"} is done`
                  : `${first} asked in the team chat${older ? ` (${relativeDay(saidOn, now.date)})` : ""}`,
          detail: c.text,
          href: "/chat",
          tone: c.kind === "blocker" ? ("rose" as const) : c.kind === "done" || c.kind === "away" ? ("sky" as const) : ("amber" as const),
          icon: c.kind === "away" ? CalendarDays : MessageCircle,
        };
      }),
  ];

  // Every step of the card below must be reflected here, or a step can vanish while still undone.
  const setupIncomplete =
    r.members.length === 0 ||
    activeClients.length === 0 ||
    !whatsappLive ||
    (r.openTasks.length === 0 && r.doneToday.length === 0);

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={30} />

      {/* Greeting */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            {formatDay(now.date)} · {now.time} · {r.workday ? "Workday" : "Day off"}
          </p>
          <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-slate-900">
            {greetingFor(now.minutes)}
            {s.ownerName ? `, ${s.ownerName.split(" ")[0]}` : ""}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {attention.length === 0
              ? "Everything is on track — nothing waiting on you."
              : attention.length === 1
                ? "1 thing needs your attention today."
                : `${attention.length} things need your attention today.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/tasks?new=1" className={btn.primary}>
            <ListChecks /> New task
          </Link>
          <Link href="/clients" className={btn.secondary}>
            <Briefcase /> Clients
          </Link>
          <Link href="/messages" className={btn.secondary}>
            <MessagesSquare /> Message
          </Link>
        </div>
      </div>

      {disconnected && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          <span className="flex items-center gap-2.5">
            <AlertTriangle className="size-4 shrink-0 text-rose-600" />
            <span>WhatsApp disconnected — scan the QR code to reconnect.</span>
          </span>
          <Link href="/connect" className="font-semibold underline underline-offset-2">
            Reconnect
          </Link>
        </div>
      )}

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Active clients"
          value={activeClients.length}
          sub={unpaid.length ? `${unpaid.length} with an open invoice` : "All invoices settled"}
          icon={Briefcase}
          tone="bg-indigo-50 text-indigo-600"
          href="/clients"
        />
        <Kpi
          label="Open tasks"
          value={r.openTasks.length}
          sub={
            r.overdue.length
              ? `${r.overdue.length} overdue${openDeliverables ? ` · ${openDeliverables} client ${openDeliverables === 1 ? "deliverable" : "deliverables"}` : ""}`
              : "Nothing overdue"
          }
          icon={ListChecks}
          tone={r.overdue.length ? "bg-rose-50 text-rose-600" : "bg-sky-50 text-sky-600"}
          href="/tasks"
        />
        <Kpi
          label="Team updates"
          value={`${r.submitted.length}/${r.members.length}`}
          sub={r.missing.length ? `${r.missing.length} still to report` : "Everyone checked in"}
          icon={ClipboardList}
          tone="bg-emerald-50 text-emerald-600"
          href="/updates"
        />
        <Kpi
          label="Inbox"
          value={r.inbox.attention.length}
          sub={r.inbox.attention.length ? "Waiting for a reply" : `${r.inbox.messages} messages today`}
          icon={Inbox}
          tone={r.inbox.attention.length ? "bg-amber-50 text-amber-600" : "bg-slate-100 text-slate-600"}
          href="/messages"
        />
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <BrainCircuit className="size-4 text-brand-600" />
            <h2 className="text-sm font-semibold text-slate-900">Chitti&apos;s read</h2>
            <span className="hidden text-[11px] text-slate-400 sm:inline">What I would raise first in a stand up</span>
          </div>
          {reads.some((x) => x.level !== "low") && (
            <span className="rounded-full bg-rose-50 px-1.5 text-[11px] font-bold text-rose-600">
              {reads.filter((x) => x.level === "high").length || reads.filter((x) => x.level !== "low").length} to look at
            </span>
          )}
        </div>
        <ul className="divide-y divide-slate-100">
          {reads.map((item, i) => {
            const dot = item.level === "high" ? "bg-rose-500" : item.level === "medium" ? "bg-amber-400" : "bg-emerald-500";
            const inner = (
              <>
                <span className={cn("mt-[7px] size-2 shrink-0 rounded-full", dot)} />
                <span className="min-w-0 flex-1 text-[13px] leading-snug text-slate-700">{item.text}</span>
                {item.href && <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-slate-300" />}
              </>
            );
            return (
              <li key={`${item.level}-${i}`} className={cn("px-4 py-2.5", item.href && "transition hover:bg-slate-50")}>
                {item.href ? (
                  <Link href={item.href} className="flex items-start gap-3">
                    {inner}
                  </Link>
                ) : (
                  <div className="flex items-start gap-3">{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      {setupIncomplete && (
        <Card className="border-brand-200 bg-brand-50/50 p-4">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-lg bg-brand-600 text-white">
              <Sparkles className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">Get your workspace running</p>
              <p className="text-[11px] text-slate-500">Four steps — the dashboard fills itself in as you go.</p>
            </div>
          </div>
          <ol className="mt-3 grid gap-2 sm:grid-cols-2">
            {[
              {
                done: r.members.length > 0,
                title: "Add your team",
                detail: "Names and WhatsApp numbers, so Chitti can ask them for updates.",
                href: "/team",
                cta: "Add people",
              },
              {
                done: activeClients.length > 0,
                title: "Add a client",
                detail: "Their project, retainer and invoice — everything else hangs off it.",
                href: "/clients",
                cta: "Add client",
              },
              {
                done: whatsappLive,
                title: "Link WhatsApp",
                detail: "Scan one QR code so messages actually go out.",
                href: "/connect",
                cta: "Connect",
              },
              {
                done: r.openTasks.length > 0 || r.doneToday.length > 0,
                title: "Plan the first task",
                detail: "Assign it and the 7 PM check-in starts tracking it by itself.",
                href: "/tasks?new=1",
                cta: "New task",
              },
            ].map((step, i) => (
              <li
                key={step.title}
                className={cn(
                  "flex items-start gap-2.5 rounded-xl border bg-white px-3 py-2.5",
                  step.done ? "border-emerald-200" : "border-slate-200",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold",
                    step.done ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-500",
                  )}
                >
                  {step.done ? <Check className="size-3" /> : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-slate-800">{step.title}</span>
                  <span className="block text-[11px] leading-snug text-slate-500">{step.detail}</span>
                </span>
                {!step.done && (
                  <Link href={step.href} className="shrink-0 self-center text-[11px] font-semibold text-brand-700 hover:text-brand-800">
                    {step.cta}
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </Card>
      )}

      {projectRows.length > 0 && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <FolderKanban className="size-4 text-slate-400" />
              <h2 className="text-sm font-semibold text-slate-900">Projects in flight</h2>
              <span className="text-[11px] text-slate-400">
                {liveProjects.length} live{projectsAtRisk > 0 ? ` · ${projectsAtRisk} need attention` : ""}
              </span>
            </div>
            <Link href="/projects" className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-600 hover:text-brand-700">
              All projects <ArrowRight className="size-3" />
            </Link>
          </div>
          <ul className="divide-y divide-slate-100">
            {projectsByRisk.slice(0, 4).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <Link href={`/projects/${p.id}`} className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800 hover:text-brand-700">
                  {p.name}
                  <span className="ml-2 text-[11px] font-normal text-slate-400">{p.clientName ?? "Internal"}</span>
                </Link>
                <div className="hidden w-28 shrink-0 sm:block">
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={cn(
                        "h-full rounded-full",
                        p.health.level === "off_track" ? "bg-rose-500" : p.health.level === "at_risk" ? "bg-amber-500" : "bg-brand-500",
                      )}
                      style={{ width: `${Math.max(p.counts.progress, 2)}%` }}
                    />
                  </div>
                </div>
                <span className="w-9 shrink-0 text-right text-[11px] font-semibold text-slate-600">{p.counts.progress}%</span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
                    p.health.level === "off_track"
                      ? "bg-rose-50 text-rose-700 ring-rose-200"
                      : p.health.level === "at_risk"
                        ? "bg-amber-50 text-amber-700 ring-amber-200"
                        : "bg-emerald-50 text-emerald-700 ring-emerald-200",
                  )}
                  title={p.health.reason}
                >
                  {p.health.label}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Needs attention + team */}
        <div className="space-y-5 lg:col-span-2">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className={cn("size-4", attention.length ? "text-rose-500" : "text-slate-300")} />
                <h2 className="text-sm font-semibold text-slate-900">Needs attention</h2>
                {attention.length > 0 && (
                  <span className="rounded-full bg-rose-50 px-1.5 text-[11px] font-bold text-rose-600">
                    {attention.length}
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-400">Sorted by urgency</span>
            </div>

            {attention.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <CheckCircle2 className="size-7 text-emerald-500" />
                <p className="mt-2 text-sm font-semibold text-slate-800">You are all caught up</p>
                <p className="mt-0.5 text-xs text-slate-500">No overdue work, unpaid invoices or unanswered messages.</p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {attention.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.key}>
                      <Link href={item.href} className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-slate-50">
                        <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", TONE[item.tone].row)}>
                          <Icon className="size-3.5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-slate-800">{item.title}</span>
                          <span className="block truncate text-[11px] text-slate-500">{item.detail}</span>
                        </span>
                        <ArrowRight className="size-3.5 shrink-0 text-slate-300" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <Users className="size-4 text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900">Team today</h2>
                <span className="rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-600">
                  {r.submitted.length}/{r.members.length}
                </span>
              </div>
              <Link href="/updates" className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-600 hover:text-brand-700">
                All updates <ArrowRight className="size-3" />
              </Link>
            </div>

            {r.members.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-700">No team members yet</p>
                <p className="mt-1 text-xs text-slate-500">Add your team so {s.assistantName} can check in on WhatsApp.</p>
                <Link href="/team" className={cn(btn.primary, "mt-3")}>
                  Add team member
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {r.members.map((md) => {
                  const st = memberState(md, r.workday);
                  return (
                    <li key={md.member.id} className="flex items-center gap-2.5 px-4 py-2.5 transition hover:bg-slate-50/70">
                      <Avatar name={md.member.name} size="sm" src={md.member.avatar} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <Link href={`/team/${md.member.id}`} className="truncate text-[13px] font-medium text-slate-900 hover:text-brand-600">
                            {md.member.name}
                          </Link>
                          <Pill className={st.cls}>{st.label}</Pill>
                          {md.openTasks.length > 0 && (
                            <span className="text-[11px] text-slate-400">{md.openTasks.length} open</span>
                          )}
                        </div>
                        <p className="line-clamp-1 text-[11px] text-slate-500">
                          {md.merged
                            ? md.merged.inProgress || md.merged.completed || md.merged.blockers
                            : md.onLeave
                              ? "On leave today"
                              : "No update yet today"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Link
                          href={`/messages?member=${md.member.id}`}
                          title={`Chat with ${md.member.name}`}
                          className="grid size-7 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                        >
                          <MessageSquareText className="size-3.5" />
                        </Link>
                        <Link
                          href={`/call?member=${md.member.id}`}
                          title={`Call ${md.member.name}`}
                          className="grid size-7 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Video className="size-3.5" />
                        </Link>
                        {!md.onLeave && <AskUpdateButton memberId={md.member.id} name={md.member.name} compact />}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        {/* Right rail */}
        <div className="space-y-5">
          <Card className="p-4">
            <h2 className="text-sm font-semibold text-slate-900">Quick actions</h2>
            <p className="mb-3 mt-0.5 text-[11px] text-slate-500">One click — no typing needed</p>
            <QuickActions />
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <MonitorPlay className="size-4 text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900">Screen recordings</h2>
              </div>
              <Link href="/recordings" className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-600 hover:text-brand-700">
                All {recordings.length} <ArrowRight className="size-3" />
              </Link>
            </div>
            {latestRecording ? (
              <ul className="divide-y divide-slate-100">
                {recordings.slice(0, 3).map((rec) => (
                  <li key={rec.id}>
                    <Link href="/recordings" className="flex items-center gap-2.5 px-4 py-2.5 transition hover:bg-slate-50">
                      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-slate-900 text-white">
                        <Play className="size-3" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-slate-900">{rec.name}</span>
                        <span className="block truncate text-[11px] text-slate-500">
                          {clipLength(rec.durationSec)} · {rec.views ? `${rec.views} view${rec.views === 1 ? "" : "s"}` : "not opened yet"}
                        </span>
                      </span>
                      {rec.shareToken ? (
                        <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">shared</Pill>
                      ) : (
                        <Pill>private</Pill>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="px-4 py-6 text-center">
                <p className="text-xs text-slate-500">Nothing recorded yet.</p>
                <Link href="/recordings" className={cn(btn.secondary, "mt-3 px-3 py-1.5 text-xs")}>
                  Record your screen
                </Link>
              </div>
            )}
            <div className="border-t border-slate-100 px-4 py-2.5">
              <Link href="/recordings" className="text-[11px] font-semibold text-brand-600 hover:text-brand-700">
                Record screen + voice + camera →
              </Link>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <Briefcase className="size-4 text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900">Clients</h2>
              </div>
              <Link href="/clients" className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-600 hover:text-brand-700">
                All {clientList.length} <ArrowRight className="size-3" />
              </Link>
            </div>
            {activeClients.length === 0 ? (
              <div className="px-4 py-6 text-center">
                <p className="text-xs text-slate-500">No clients yet.</p>
                <Link href="/clients" className={cn(btn.secondary, "mt-3 px-3 py-1.5 text-xs")}>
                  Add your first client
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {activeClients.slice(0, 5).map((c) => (
                  <li key={c.id}>
                    <Link href={`/clients?client=${c.id}`} className="flex items-center gap-2.5 px-4 py-2.5 transition hover:bg-slate-50">
                      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-[11px] font-bold text-slate-600">
                        {c.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-slate-900">{c.name}</span>
                        <span className="block truncate text-[11px] text-slate-500">
                          {c.project || c.company || "Client"}
                          {c.openTasks.length ? ` · ${c.openTasks.length} open` : ""}
                        </span>
                      </span>
                      {c.invoiceStatus !== "none" ? (
                        <Pill className={INVOICE_BADGE[c.invoiceStatus] ?? "bg-slate-100 text-slate-600 ring-slate-200"}>
                          {c.invoiceStatus}
                        </Pill>
                      ) : (
                        <Pill className={CLIENT_STATUS_BADGE[c.status] ?? "bg-slate-100 text-slate-600 ring-slate-200"}>
                          {c.status}
                        </Pill>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
