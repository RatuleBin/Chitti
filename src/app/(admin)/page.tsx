import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import {
  AlertTriangle,
  AlarmClock,
  ArrowRight,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Inbox,
  ListChecks,
  MessageSquareText,
  Smartphone,
  Users,
  Video,
  type LucideIcon,
} from "lucide-react";
import { db } from "@/db";
import { clients } from "@/db/schema";
import { AskUpdateButton, AutoRefresh, QuickActions } from "@/components/QuickActions";
import { Avatar, Card, Pill, btn } from "@/components/ui";
import { getDayReport, type MemberDay } from "@/lib/data";
import { getEvolutionConfig } from "@/lib/evolution";
import { getSettings } from "@/lib/settings";
import { formatDay, greetingFor, zonedNow } from "@/lib/time";
import { UPDATE_STATUS_STYLES, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

function memberState(md: MemberDay, workday: boolean) {
  if (md.onLeave) return { label: "On leave", cls: "bg-violet-50 text-violet-700 ring-violet-200" };
  if (md.merged) return { label: md.merged.status, cls: UPDATE_STATUS_STYLES[md.merged.status] };
  if (!workday) return { label: "Day off", cls: UPDATE_STATUS_STYLES.Off };
  if (md.checkin?.status === "missed") return { label: "Missed", cls: UPDATE_STATUS_STYLES.Missed };
  if (md.checkin?.sentAt) return { label: md.checkin.remindedAt ? "Reminded" : "Waiting", cls: UPDATE_STATUS_STYLES.Waiting };
  return { label: "Pending", cls: UPDATE_STATUS_STYLES.Off };
}

function StatCard({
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
      <Card className="h-full p-4 transition hover:border-slate-300 hover:shadow-xs sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
            <p className="mt-0.5 text-xs text-slate-500">{sub}</p>
          </div>
          <div className={cn("grid size-9 shrink-0 place-items-center rounded-xl", tone)}>
            <Icon className="size-4.5" />
          </div>
        </div>
      </Card>
    </Link>
  );
}

function FocusTile({
  label,
  count,
  detail,
  href,
  icon: Icon,
  tone,
}: {
  label: string;
  count: number;
  detail: string;
  href: string;
  icon: LucideIcon;
  tone: string;
}) {
  return (
    <Link
      href={href}
      className="group flex items-start gap-3 rounded-2xl border border-slate-200/75 bg-white px-4 py-3 shadow-[0_1px_3px_rgba(15,23,42,0.035)] transition hover:border-slate-300 hover:shadow-sm"
    >
      <div className={cn("grid size-9 shrink-0 place-items-center rounded-xl", tone)}>
        <Icon className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-1.5 text-sm font-semibold text-slate-900">
          {label}
          <span className="text-xs font-medium text-slate-400">{count}</span>
        </p>
        <p className="mt-0.5 truncate text-xs text-slate-500">{detail}</p>
      </div>
      <ArrowRight className="mt-1 size-3.5 shrink-0 text-slate-300 transition group-hover:text-slate-500" />
    </Link>
  );
}

function Onboarding({
  hasTeam,
  hasClients,
  whatsappLive,
  waConfigured,
}: {
  hasTeam: boolean;
  hasClients: boolean;
  whatsappLive: boolean;
  waConfigured: boolean;
}) {
  const steps = [
    {
      done: hasTeam,
      title: "Add your team",
      detail: "Name and WhatsApp number for each teammate.",
      href: "/team",
      cta: "Add teammates",
      icon: Users,
    },
    {
      done: hasClients,
      title: "Add your clients",
      detail: "Projects, milestones and invoices in one place.",
      href: "/clients",
      cta: "Add a client",
      icon: Briefcase,
    },
    {
      done: whatsappLive,
      title: "Link WhatsApp",
      detail: waConfigured
        ? "Scan the QR code so messages actually leave the dashboard."
        : "Add your Evolution API URL and key, then scan the QR.",
      href: "/connect",
      cta: "Open setup",
      icon: Smartphone,
    },
  ];
  const done = steps.filter((s) => s.done).length;

  return (
    <Card className="overflow-hidden border-emerald-200/70 bg-gradient-to-br from-emerald-50/70 via-white to-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100/80 px-4 py-3 sm:px-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Finish setting up</h2>
          <p className="mt-0.5 text-xs text-slate-500">{done} of {steps.length} done — three quick steps and Chitti is live.</p>
        </div>
        <div className="flex items-center gap-1.5">
          {steps.map((step, i) => (
            <span
              key={i}
              className={cn("h-1.5 w-8 rounded-full", step.done ? "bg-emerald-500" : "bg-slate-200")}
            />
          ))}
        </div>
      </div>
      <ul className="divide-y divide-emerald-100/70">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <li key={step.title} className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <div
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-xl ring-1 ring-inset",
                  step.done
                    ? "bg-emerald-600 text-white ring-emerald-600"
                    : "bg-white text-slate-500 ring-slate-200",
                )}
              >
                {step.done ? <CheckCircle2 className="size-4" /> : <Icon className="size-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm font-medium", step.done ? "text-slate-500 line-through" : "text-slate-900")}>
                  {step.title}
                </p>
                <p className="mt-0.5 truncate text-xs text-slate-500">{step.detail}</p>
              </div>
              {!step.done && (
                <Link href={step.href} className={cn(btn.secondary, "px-3 py-1.5 text-xs")}>
                  {step.cta}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export default async function HomePage() {
  const s = await getSettings();
  const now = zonedNow(s.timezone);
  const [r, clientList] = await Promise.all([
    getDayReport(s, now.date),
    db.select().from(clients).where(eq(clients.active, true)).orderBy(desc(clients.id)).limit(8),
  ]);

  const wa = getEvolutionConfig().configured;
  const whatsappLive = wa && s.waState === "open";
  const disconnected = wa && s.waState === "close" && Boolean(s.chittiNumber);

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={30} />

      {/* Greeting */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {formatDay(now.date)} · {now.time}
          </p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            {greetingFor(now.minutes)}
            {s.ownerName ? `, ${s.ownerName.split(" ")[0]}` : ""}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/tasks" className={btn.secondary}>
            <ListChecks /> Tasks
          </Link>
        </div>
      </div>

      {disconnected && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <span className="flex items-center gap-2.5">
            <AlertTriangle className="size-4.5 shrink-0 text-rose-600" />
            <span>WhatsApp disconnected — scan the QR code to reconnect.</span>
          </span>
          <Link href="/connect" className="font-semibold underline underline-offset-2">
            Reconnect
          </Link>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          label="Team Updates"
          value={`${r.submitted.length}/${r.members.length}`}
          sub={r.missing.length ? `${r.missing.length} still to report` : "Everyone caught up"}
          icon={ClipboardList}
          tone="bg-emerald-50 text-emerald-600"
          href="/updates"
        />
        <StatCard
          label="Open Tasks"
          value={r.openTasks.length}
          sub={
            r.overdue.length
              ? `${r.overdue.length} overdue`
              : r.doneToday.length
                ? `${r.doneToday.length} done today`
                : "All on schedule"
          }
          icon={ListChecks}
          tone="bg-sky-50 text-sky-600"
          href="/tasks"
        />
        <StatCard
          label="Clients"
          value={clientList.length}
          sub={clientList.length ? `${clientList.length} active` : "None yet"}
          icon={Briefcase}
          tone="bg-indigo-50 text-indigo-600"
          href="/clients"
        />
        <StatCard
          label="Messages"
          value={r.inbox.attention.length}
          sub={r.inbox.attention.length ? `${r.inbox.attention.length} need a reply` : "Inbox is clear"}
          icon={Inbox}
          tone={r.inbox.attention.length ? "bg-amber-50 text-amber-600" : "bg-slate-100 text-slate-600"}
          href="/messages"
        />
      </div>

      {/* Today at a glance */}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-900">Today at a glance</h2>
        <span className="text-xs text-slate-400">Tap any tile to jump in</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <FocusTile
          label="Overdue"
          count={r.overdue.length}
          detail={r.overdue[0]?.title ?? "No overdue tasks"}
          href="/tasks"
          icon={AlertTriangle}
          tone={r.overdue.length ? "bg-rose-50 text-rose-600" : "bg-slate-100 text-slate-500"}
        />
        <FocusTile
          label="Due today"
          count={r.dueSoon.length}
          detail={r.dueSoon[0]?.title ?? "Nothing due today"}
          href="/tasks"
          icon={CalendarDays}
          tone={r.dueSoon.length ? "bg-amber-50 text-amber-600" : "bg-slate-100 text-slate-500"}
        />
        <FocusTile
          label="Follow-ups"
          count={r.pendingFollowups.length}
          detail={r.pendingFollowups[0]?.note ?? "Nothing scheduled"}
          href="/followups"
          icon={AlarmClock}
          tone={r.pendingFollowups.length ? "bg-sky-50 text-sky-600" : "bg-slate-100 text-slate-500"}
        />
      </div>

      {(!r.members.length || !clientList.length || !whatsappLive) && (
        <Onboarding
          hasTeam={r.members.length > 0}
          hasClients={clientList.length > 0}
          whatsappLive={whatsappLive}
          waConfigured={wa}
        />
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Team today */}
        <Card className="overflow-hidden lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5 sm:px-5">
            <div className="flex items-center gap-2">
              <Users className="size-4.5 text-slate-400" />
              <h2 className="font-semibold text-slate-900">Team Today</h2>
              <Pill>{r.members.length}</Pill>
            </div>
            <Link href="/team" className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:text-emerald-700">
              View team <ArrowRight className="size-3.5" />
            </Link>
          </div>

          {r.members.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-700">No team members yet</p>
              <p className="mt-1 text-xs text-slate-500">Add your team so {s.assistantName} can check in on WhatsApp.</p>
              <Link href="/team" className={cn(btn.primary, "mt-4")}>
                Add team member
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {r.members.map((md) => {
                const st = memberState(md, r.workday);
                return (
                  <li key={md.member.id} className="flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50/60 sm:px-5">
                    <Avatar name={md.member.name} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Link href={`/messages?member=${md.member.id}`} className="text-sm font-medium text-slate-900 hover:text-emerald-600">
                          {md.member.name}
                        </Link>
                        <span className="text-xs text-slate-400">{md.member.department || md.member.role}</span>
                        <Pill className={st.cls}>{st.label}</Pill>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                        {md.merged
                          ? md.merged.completed || md.merged.inProgress || md.merged.blockers
                          : md.member.role || "No update yet today"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Link
                        href={`/messages?member=${md.member.id}`}
                        title={`Chat with ${md.member.name}`}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-slate-900 px-2.5 text-xs font-semibold text-white transition hover:bg-slate-800"
                      >
                        <MessageSquareText className="size-3.5" /> Chat
                      </Link>
                      <Link
                        href={`/call?member=${md.member.id}`}
                        title={`Start a call with ${md.member.name}`}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100"
                      >
                        <Video className="size-3.5" /> Call
                      </Link>
                      <AskUpdateButton memberId={md.member.id} name={md.member.name} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="space-y-5">
          <Card className="p-4 sm:p-5">
            <h2 className="font-semibold text-slate-900">Quick Actions</h2>
            <p className="mb-3 mt-0.5 text-xs text-slate-500">One click — no typing needed</p>
            <QuickActions />
          </Card>

          {clientList.length > 0 && (
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 sm:px-5">
                <h2 className="text-sm font-semibold text-slate-900">Clients</h2>
                <Link href="/clients" className="text-xs font-medium text-emerald-600 hover:text-emerald-700">
                  View all
                </Link>
              </div>
              <ul className="divide-y divide-slate-100">
                {clientList.slice(0, 4).map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">{c.name}</p>
                      <p className="truncate text-xs text-slate-500">{c.company || c.project || "Client"}</p>
                    </div>
                    {c.retainerAmount && (
                      <span className="shrink-0 text-xs font-medium text-slate-600">{c.retainerAmount}</span>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
