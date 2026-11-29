import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import {
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  Briefcase,
  CheckCircle2,
  Circle,
  ClipboardList,
  Inbox,
  ListChecks,
  MessageSquareText,
  NotebookPen,
  PackageCheck,
  Rocket,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { db } from "@/db";
import { activity, clients, gmailProducts, summaries } from "@/db/schema";
import { AskUpdateButton, AutoRefresh, QuickActions } from "@/components/QuickActions";
import QuickCommandBar from "@/components/QuickCommandBar";
import { Avatar, Card, Pill, Stars, WaText, btn } from "@/components/ui";
import { getAIConfig } from "@/lib/ai";
import { getDayReport, isDemoPhone, type MemberDay } from "@/lib/data";
import { getEvolutionConfig } from "@/lib/evolution";
import { getSettings } from "@/lib/settings";
import { formatClock, formatDay, greetingFor, parseHHMM, zonedNow } from "@/lib/time";
import { UPDATE_STATUS_STYLES, cn, timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

function memberState(md: MemberDay, workday: boolean) {
  if (md.onLeave) return { label: "On leave", cls: "bg-violet-50 text-violet-700 ring-violet-200" };
  if (md.merged) return { label: md.merged.status, cls: UPDATE_STATUS_STYLES[md.merged.status] };
  if (!workday) return { label: "Day off", cls: UPDATE_STATUS_STYLES.Off };
  if (md.checkin?.status === "missed") return { label: "Missed", cls: UPDATE_STATUS_STYLES.Missed };
  if (md.checkin?.sentAt) return { label: md.checkin.remindedAt ? "Reminded" : "Waiting", cls: UPDATE_STATUS_STYLES.Waiting };
  return { label: "Not asked yet", cls: UPDATE_STATUS_STYLES.Off };
}

function MetricCard({
  label,
  value,
  sub,
  icon: Icon,
  tone,
  accentBar,
  href,
}: {
  label: string;
  value: string | number;
  sub: string;
  icon: LucideIcon;
  tone: string;
  accentBar: string;
  href: string;
}) {
  return (
    <Link href={href} className="group block">
      <Card className="relative h-full overflow-hidden p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300/90 hover:shadow-md">
        <div className={cn("absolute inset-x-0 top-0 h-1 opacity-80 transition-opacity group-hover:opacity-100", accentBar)} />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-400">{label}</p>
            <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{value}</p>
            <p className="mt-1.5 flex items-center gap-1 truncate text-xs text-slate-500">
              <span className="truncate">{sub}</span>
            </p>
          </div>
          <div className={cn("grid size-10 shrink-0 place-items-center rounded-xl ring-1 ring-inset transition-transform group-hover:scale-105", tone)}>
            <Icon className="size-5" />
          </div>
        </div>
      </Card>
    </Link>
  );
}

export default async function TodayPage() {
  const s = await getSettings();
  const now = zonedNow(s.timezone);
  const [r, feed, latest, clientList, productCounts] = await Promise.all([
    getDayReport(s, now.date),
    db.select().from(activity).orderBy(desc(activity.id)).limit(12),
    db.select().from(summaries).orderBy(desc(summaries.id)).limit(1),
    db.select().from(clients).where(eq(clients.active, true)).orderBy(desc(clients.id)).limit(6),
    db
      .select({
        total: sql<number>`count(*)::int`,
        recurring: sql<number>`count(*) filter (where ${gmailProducts.billingCycle} in ('monthly', 'yearly'))::int`,
      })
      .from(gmailProducts),
  ]);
  const last = latest[0];
  const ai = getAIConfig().configured;
  const wa = getEvolutionConfig().configured;
  const prodStats = productCounts[0] ?? { total: 0, recurring: 0 };
  const pendingClientInvoices = clientList.filter((c) => c.invoiceStatus === "pending" || c.invoiceStatus === "overdue").length;

  const realMembers = r.members.filter((md) => !isDemoPhone(md.member.phone));
  const linked = wa && s.waState === "open";
  const disconnected = wa && s.waState === "close" && Boolean(s.chittiNumber);
  const setup = [
    { done: linked, title: `Link ${s.assistantName}'s WhatsApp`, text: "Scan a QR code from the dashboard", href: "/connect#link" },
    { done: Boolean(s.ownerPhone), title: "Set your manager number", text: `Receive executive reports & alerts`, href: "/connect#owner" },
    { done: r.members.length > 0, title: "Add your team", text: "Roles and WhatsApp numbers", href: "/team" },
    {
      done: realMembers.length > 0 && realMembers.every((md) => md.member.introducedAt || md.member.lastMessageAt),
      title: `Introduce ${s.assistantName}`,
      text: "Warm intro to teammates",
      href: "/connect#team",
    },
    { done: ai, title: "Connect OpenRouter AI", text: "Multi-model Super Brain reasoning", href: "/settings#ai" },
  ];
  const pending = setup.filter((x) => !x.done);
  const completedSetup = setup.length - pending.length;

  const schedule = [
    { label: "Morning check-in", time: s.checkinTime, on: s.checkinEnabled && r.workday, done: r.members.some((md) => md.checkin?.sentAt) },
    { label: "Missing update nudge", time: s.reminderTime, on: s.reminderEnabled && r.workday, done: r.members.some((md) => md.checkin?.remindedAt) },
    { label: "Executive summary", time: s.summaryTime, on: s.summaryEnabled && (r.workday || s.summaryEveryday), done: last?.date === now.date },
  ];
  const nextJob = schedule.find((j) => j.on && !j.done && (parseHHMM(j.time) ?? 0) > now.minutes);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <AutoRefresh seconds={30} />

      {/* Executive Command Hero Banner */}
      <div className="relative overflow-hidden rounded-3xl border border-slate-800/80 bg-linear-to-br from-slate-950 via-slate-900 to-emerald-950 p-6 text-white shadow-xl sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-emerald-500/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-1/3 size-64 rounded-full bg-teal-400/10 blur-3xl"
        />

        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-xs text-emerald-200 backdrop-blur-xs">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
              </span>
              <span className="font-medium">{s.assistantName} · Agency Founder on duty 24/7</span>
              <span className="text-white/30">·</span>
              <span className="text-slate-300">
                {formatDay(now.date)} · {now.time} ({s.timezone})
              </span>
            </div>

            <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              {greetingFor(now.minutes)}
              {s.ownerName ? `, ${s.ownerName.split(" ")[0]}` : ""}
            </h1>

            <p className="max-w-2xl text-sm leading-relaxed text-slate-300">
              {nextJob
                ? `Next scheduled routine: ${nextJob.label.toLowerCase()} at ${nextJob.time}. Managing ${r.members.length} team member${r.members.length === 1 ? "" : "s"}, ${clientList.length} active client${clientList.length === 1 ? "" : "s"}, and ${prodStats.total} synced Gmail product${prodStats.total === 1 ? "" : "s"}.`
                : r.workday
                  ? `Today's scheduled routine is complete. Watching WhatsApp across ${r.members.length} teammates and ${clientList.length} client accounts.`
                  : `Scheduled day off for check-ins. Still actively assisting your clients and monitoring urgent WhatsApp threads.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/clients"
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-sm font-medium text-white backdrop-blur-xs transition hover:bg-white/15"
            >
              <Briefcase className="size-4 text-sky-300" /> Clients
            </Link>
            <Link
              href="/brain"
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-sm font-medium text-white backdrop-blur-xs transition hover:bg-white/15"
            >
              <BrainCircuit className="size-4 text-violet-300" /> Super brain
            </Link>
            <Link
              href="/deploy"
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-sm font-medium text-white backdrop-blur-xs transition hover:bg-white/15"
            >
              <Rocket className="size-4 text-amber-300" /> Auto deploy
            </Link>
            <Link
              href="/chat"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:bg-emerald-400"
            >
              <MessageSquareText className="size-4" /> Talk to {s.assistantName}
            </Link>
          </div>
        </div>

        <div className="relative mt-5">
          <QuickCommandBar assistantName={s.assistantName} />
        </div>
      </div>

      {disconnected && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
          <AlertTriangle className="size-5 shrink-0 text-rose-600" />
          <p className="flex-1">
            <b>{s.assistantName}&apos;s WhatsApp (+{s.chittiNumber}) is disconnected.</b> Check-ins, client updates, and summaries cannot be delivered until relinked.
          </p>
          <Link href="/connect#link" className={btn.primary}>
            Relink now
          </Link>
        </div>
      )}

      {/* 5 Executive KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <MetricCard
          label="Team updates"
          value={r.members.length ? `${r.submitted.length}/${r.members.length}` : "0"}
          sub={r.workday ? `${r.missing.length} pending · ${r.blocked.length} blocked` : "Scheduled day off"}
          icon={ClipboardList}
          tone="bg-emerald-50 text-emerald-600 ring-emerald-200/70"
          accentBar="bg-linear-to-r from-emerald-500 to-teal-500"
          href="/updates"
        />
        <MetricCard
          label="Active clients"
          value={clientList.length}
          sub={pendingClientInvoices ? `${pendingClientInvoices} open invoice${pendingClientInvoices === 1 ? "" : "s"}` : "24/7 partner active"}
          icon={Briefcase}
          tone="bg-sky-50 text-sky-600 ring-sky-200/70"
          accentBar="bg-linear-to-r from-sky-500 to-indigo-500"
          href="/clients"
        />
        <MetricCard
          label="Open tasks"
          value={r.openTasks.length}
          sub={r.overdue.length ? `${r.overdue.length} overdue deliverables` : `${r.dueSoon.length} due soon`}
          icon={ListChecks}
          tone="bg-indigo-50 text-indigo-600 ring-indigo-200/70"
          accentBar="bg-linear-to-r from-indigo-500 to-violet-500"
          href="/tasks"
        />
        <MetricCard
          label="Gmail stack"
          value={prodStats.total}
          sub={`${prodStats.recurring} recurring subscriptions`}
          icon={PackageCheck}
          tone="bg-violet-50 text-violet-600 ring-violet-200/70"
          accentBar="bg-linear-to-r from-violet-500 to-fuchsia-500"
          href="/brain"
        />
        <MetricCard
          label="Inbox triage"
          value={r.inbox.attention.length}
          sub={`${r.inbox.messages} outside messages in 24h`}
          icon={Inbox}
          tone="bg-amber-50 text-amber-600 ring-amber-200/70"
          accentBar="bg-linear-to-r from-amber-500 to-orange-500"
          href="/messages?f=attention"
        />
      </div>

      {pending.length > 0 && (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="grid size-8 place-items-center rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-200/70">
                <Sparkles className="size-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Production readiness checklist</h2>
                <p className="text-xs text-slate-500">Optional steps to link live WhatsApp & external keys</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-linear-to-r from-emerald-500 to-teal-500 transition-all"
                  style={{ width: `${Math.round((completedSetup / setup.length) * 100)}%` }}
                />
              </div>
              <span className="text-xs font-semibold text-slate-600">
                {completedSetup}/{setup.length}
              </span>
            </div>
          </div>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {setup.map((x) => (
              <Link
                key={x.title}
                href={x.href}
                className={cn(
                  "flex gap-2.5 rounded-xl border p-3 transition-all hover:shadow-xs",
                  x.done
                    ? "border-emerald-200/70 bg-emerald-50/40"
                    : "border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/70",
                )}
              >
                {x.done ? (
                  <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-emerald-500" />
                ) : (
                  <Circle className="mt-0.5 size-4.5 shrink-0 text-slate-300" />
                )}
                <div className="min-w-0">
                  <div className={cn("truncate text-xs font-semibold", x.done ? "text-slate-500 line-through" : "text-slate-800")}>
                    {x.title}
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">{x.text}</div>
                </div>
              </Link>
            ))}
          </div>
        </Card>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {/* Team Today */}
          <Card className="p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-slate-900">AI Agency Departments Today</h2>
                <p className="text-xs text-slate-400">15-year Bangladeshi principals & department leads under Founder {s.assistantName}</p>
              </div>
              <div className="flex items-center gap-3">
                <Link href="/team" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900">
                  Org chart <ArrowRight className="size-3.5" />
                </Link>
                <Link href="/updates" className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800">
                  All updates <ArrowRight className="size-3.5" />
                </Link>
              </div>
            </div>
            {r.members.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-8 text-center text-sm text-slate-500">
                No team members yet.{" "}
                <Link href="/team" className="font-semibold text-emerald-700 hover:underline">
                  Add your team
                </Link>{" "}
                (or load a demo team) so {s.assistantName} can coordinate daily check-ins.
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {r.members.map((md) => {
                  const st = memberState(md, r.workday);
                  const lastUpdate = md.updates[md.updates.length - 1];
                  return (
                    <div
                      key={md.member.id}
                      className="group rounded-2xl border border-slate-200/80 bg-slate-50/40 p-4 transition-all hover:border-slate-300 hover:bg-white hover:shadow-xs"
                    >
                      <div className="flex items-start gap-3">
                        <Avatar name={md.member.name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <Link href={`/team/${md.member.id}`} className="truncate text-sm font-semibold text-slate-900 hover:text-emerald-700">
                              {md.member.name}
                            </Link>
                            {md.member.department && md.member.department !== "General" && (
                              <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                {md.member.department.replace(" Team", "")}
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-slate-500">{md.member.role || "AI Specialist"}</p>
                        </div>
                        <Pill className={st.cls}>{st.label}</Pill>
                      </div>
                      {md.merged ? (
                        <div className="mt-3 space-y-1.5 border-t border-slate-200/60 pt-3 text-xs text-slate-600">
                          {md.merged.completed !== "None" && (
                            <p className="line-clamp-2">
                              <span className="font-semibold text-slate-800">Done:</span> {md.merged.completed}
                            </p>
                          )}
                          {md.merged.inProgress !== "None" && (
                            <p className="line-clamp-2">
                              <span className="font-semibold text-slate-800">Next:</span> {md.merged.inProgress}
                            </p>
                          )}
                          {md.merged.blockers !== "None" && (
                            <p className="line-clamp-2 rounded-lg bg-rose-50 px-2 py-1 text-rose-700">
                              <span className="font-semibold">Blocker:</span> {md.merged.blockers}
                            </p>
                          )}
                          <div className="flex items-center justify-between pt-1">
                            <Stars value={md.quality} />
                            {lastUpdate && <span className="text-[11px] text-slate-400">{formatClock(lastUpdate.createdAt, s.timezone)}</span>}
                          </div>
                        </div>
                      ) : md.onLeave ? (
                        <div className="mt-3 rounded-lg bg-violet-50/80 px-2.5 py-1.5 text-xs text-violet-700">
                          Away until {md.member.leaveUntil ? formatDay(md.member.leaveUntil) : "today"}
                          {md.member.leaveReason ? ` (${md.member.leaveReason})` : ""}
                        </div>
                      ) : (
                        <div className="mt-3 flex items-center justify-between border-t border-slate-200/60 pt-2.5 text-xs text-slate-400">
                          <span>{md.openTasks.length ? `${md.openTasks.length} open task${md.openTasks.length > 1 ? "s" : ""}` : "No open tasks"}</span>
                          <AskUpdateButton memberId={md.member.id} name={md.member.name} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Active Client Accounts Snapshot */}
          <Card className="p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-slate-900">Client accounts managed with you</h2>
                <p className="text-xs text-slate-400">{s.assistantName} handles client updates, revision tasks, and billing nudges</p>
              </div>
              <Link href="/clients" className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800">
                Manage clients <ArrowRight className="size-3.5" />
              </Link>
            </div>
            {clientList.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center text-sm text-slate-500">
                No clients added yet.{" "}
                <Link href="/clients" className="font-semibold text-emerald-700 hover:underline">
                  Add your first client
                </Link>{" "}
                so {s.assistantName} can work alongside you on client accounts.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {clientList.slice(0, 4).map((c) => (
                  <Link
                    key={c.id}
                    href="/clients"
                    className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-slate-50/40 p-4 transition-all hover:border-sky-300/80 hover:bg-white hover:shadow-xs"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900 group-hover:text-sky-700">{c.name}</div>
                          <div className="truncate text-xs text-slate-500">{c.project || c.company || "Active client"}</div>
                        </div>
                        <Pill
                          className={
                            c.invoiceStatus === "overdue"
                              ? "bg-rose-50 text-rose-700 ring-rose-200"
                              : c.invoiceStatus === "pending"
                                ? "bg-amber-50 text-amber-700 ring-amber-200"
                                : "bg-emerald-50 text-emerald-700 ring-emerald-200"
                          }
                        >
                          {c.invoiceStatus === "pending" || c.invoiceStatus === "overdue"
                            ? `${c.invoiceStatus}${c.invoiceAmount ? ` · ${c.invoiceAmount}` : ""}`
                            : c.status}
                        </Pill>
                      </div>
                      {c.nextMilestone && (
                        <p className="mt-2.5 line-clamp-1 text-xs text-slate-600">
                          <span className="font-medium text-slate-400">Milestone:</span> {c.nextMilestone}
                        </p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Card>

          {(r.blocked.length > 0 || r.overdue.length > 0) && (
            <Card className="border-rose-200/90 p-5">
              <h2 className="flex items-center gap-2 font-semibold text-slate-900">
                <AlertTriangle className="size-4 text-rose-500" /> Needs your attention
              </h2>
              <ul className="mt-3 space-y-2 text-sm">
                {r.blocked.map((md) => (
                  <li key={`b${md.member.id}`} className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-rose-800">
                    <b>{md.member.name}</b> is blocked: {md.merged?.blockers}
                  </li>
                ))}
                {r.overdue.slice(0, 5).map((t) => (
                  <li key={`t${t.id}`} className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-amber-900">
                    Overdue: <b>{t.title}</b> assigned to {t.assigneeName ?? "unassigned"} (due {t.dueDate})
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {last && (
            <Card className="p-5 sm:p-6">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="font-semibold text-slate-900">Latest executive summary</h2>
                  <p className="text-xs text-slate-400">{formatDay(last.date)}</p>
                </div>
                <Link href="/summaries" className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline">
                  All summaries <ArrowRight className="size-3.5" />
                </Link>
              </div>
              <div className="scrollbar-thin max-h-80 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-slate-100 bg-slate-50/80 p-4 text-sm leading-relaxed text-slate-700">
                <WaText text={last.content} />
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-slate-900">Daily autopilot</h2>
              <Link href="/settings" className="text-xs font-medium text-slate-400 hover:text-slate-600">
                Schedule
              </Link>
            </div>
            <ul className="mt-3 space-y-2">
              {schedule.map((j) => (
                <li key={j.label} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
                  {j.done ? (
                    <CheckCircle2 className="size-4.5 shrink-0 text-emerald-500" />
                  ) : (
                    <Circle className={cn("size-4.5 shrink-0", j.on ? "text-slate-300" : "text-slate-200")} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className={cn("text-sm font-medium", j.on ? "text-slate-800" : "text-slate-400")}>{j.label}</div>
                    <div className="text-[11px] text-slate-400">{j.on ? (j.done ? "Completed" : "Scheduled") : "Paused today"}</div>
                  </div>
                  <span className="rounded-md bg-white px-2 py-0.5 font-mono text-xs text-slate-600 ring-1 ring-slate-200/80">{j.time}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold text-slate-900">Instant actions</h2>
              <Link href="/meetings" className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline">
                <NotebookPen className="size-3" /> Meeting notes
              </Link>
            </div>
            <QuickActions />
          </Card>

          {r.pendingFollowups.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-3 font-semibold text-slate-900">Scheduled followups</h2>
              <ul className="space-y-2">
                {r.pendingFollowups.slice(0, 6).map((f) => (
                  <li key={f.id} className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2 font-semibold text-slate-800">
                      <span>{f.name || f.targetType}</span>
                      <span className="font-mono text-[11px] font-normal text-slate-500">
                        {formatDay(f.dueDate)} · {f.dueTime}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">{f.note}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {r.inbox.attention.length > 0 && (
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-semibold text-slate-900">Threads needing review</h2>
                <Link href="/messages?f=attention" className="text-xs font-semibold text-emerald-700 hover:underline">
                  Open inbox →
                </Link>
              </div>
              <ul className="space-y-2">
                {r.inbox.attention.slice(0, 5).map((t) => (
                  <li key={t.id}>
                    <Link
                      href={`/messages?t=${t.id}`}
                      className="block rounded-xl border border-slate-200/70 bg-slate-50/40 p-3 transition hover:border-slate-300 hover:bg-white"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-slate-800">{t.name || `+${t.phone}`}</span>
                        {t.urgency === "high" && <Pill className="bg-rose-50 text-rose-700 ring-rose-200">urgent</Pill>}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{t.summary ?? t.lastPreview}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="p-5">
            <h2 className="mb-3 font-semibold text-slate-900">Live activity stream</h2>
            {feed.length === 0 ? (
              <p className="text-sm text-slate-400">Activity appears here as {s.assistantName} coordinates your team and clients.</p>
            ) : (
              <ul className="relative space-y-3 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-slate-200">
                {feed.map((a) => (
                  <li key={a.id} className="relative flex gap-3 pl-4 text-xs">
                    <span className="absolute left-0 top-1.5 size-2.5 rounded-full border-2 border-white bg-emerald-500 shadow-2xs" />
                    <div className="min-w-0 flex-1">
                      <p className="leading-relaxed text-slate-700">{a.text}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">{timeAgo(a.createdAt)}</p>
                    </div>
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
