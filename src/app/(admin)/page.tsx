import Link from "next/link";
import { desc } from "drizzle-orm";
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
  Rocket,
  Users,
  type LucideIcon,
} from "lucide-react";
import { db } from "@/db";
import { activity, summaries } from "@/db/schema";
import { AskUpdateButton, AutoRefresh, QuickActions } from "@/components/QuickActions";
import { Avatar, Card, PageHeader, Pill, Stars, WaText, btn } from "@/components/ui";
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

function Stat({ label, value, sub, icon: Icon, tone, href }: { label: string; value: string | number; sub: string; icon: LucideIcon; tone: string; href: string }) {
  return (
    <Link href={href} className="block">
      <Card className="h-full p-5 transition hover:shadow-md">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-500">{label}</p>
            <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{value}</p>
            <p className="mt-1 truncate text-xs text-slate-400">{sub}</p>
          </div>
          <div className={cn("grid size-10 shrink-0 place-items-center rounded-xl", tone)}>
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
  const [r, feed, latest] = await Promise.all([
    getDayReport(s, now.date),
    db.select().from(activity).orderBy(desc(activity.id)).limit(15),
    db.select().from(summaries).orderBy(desc(summaries.id)).limit(1),
  ]);
  const last = latest[0];
  const ai = getAIConfig().configured;
  const wa = getEvolutionConfig().configured;

  const realMembers = r.members.filter((md) => !isDemoPhone(md.member.phone));
  const linked = wa && s.waState === "open";
  const disconnected = wa && s.waState === "close" && Boolean(s.chittiNumber);
  const setup = [
    { done: linked, title: `Link ${s.assistantName}'s own WhatsApp`, text: "Option A — scan a QR code from the dashboard", href: "/connect#link" },
    { done: Boolean(s.ownerPhone), title: "Add your personal number", text: `So ${s.assistantName} takes your commands and reports to you`, href: "/connect#owner" },
    { done: r.members.length > 0, title: "Add your team members", text: "Name, role and WhatsApp number", href: "/team" },
    {
      done: realMembers.length > 0 && realMembers.every((md) => md.member.introducedAt || md.member.lastMessageAt),
      title: `Introduce ${s.assistantName} to the team`,
      text: "Invite link for your group, or a direct intro",
      href: "/connect#team",
    },
    { done: ai, title: "Add your OpenRouter key", text: "OPENROUTER_API_KEY unlocks full AI understanding", href: "/settings#ai" },
  ];
  const pending = setup.filter((x) => !x.done);

  const schedule = [
    { label: "Morning check-in", time: s.checkinTime, on: s.checkinEnabled && r.workday, done: r.members.some((md) => md.checkin?.sentAt) },
    { label: "Reminder for missing updates", time: s.reminderTime, on: s.reminderEnabled && r.workday, done: r.members.some((md) => md.checkin?.remindedAt) },
    { label: "Daily summary to you", time: s.summaryTime, on: s.summaryEnabled && (r.workday || s.summaryEveryday), done: last?.date === now.date },
  ];
  const nextJob = schedule.find((j) => j.on && !j.done && (parseHHMM(j.time) ?? 0) > now.minutes);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <AutoRefresh seconds={30} />
      <PageHeader
        title={`${greetingFor(now.minutes)}${s.ownerName ? `, ${s.ownerName.split(" ")[0]}` : ""}`}
        description={`${formatDay(now.date)} at ${now.time} (${s.timezone}). Here is how your team is progressing today.`}
        actions={
          <>
            <Link href="/clients" className={btn.secondary}>
              <Briefcase /> Clients
            </Link>
            <Link href="/brain" className={btn.secondary}>
              <BrainCircuit /> Super brain
            </Link>
            <Link href="/deploy" className={btn.secondary}>
              <Rocket /> Auto deploy
            </Link>
            <Link href="/meetings" className={btn.secondary}>
              <NotebookPen /> Meeting studio
            </Link>
            <Link href="/chat" className={btn.primary}>
              <MessageSquareText /> Talk to {s.assistantName}
            </Link>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-900 px-5 py-4 text-white">
        <span className="relative flex size-3">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex size-3 rounded-full bg-emerald-400" />
        </span>
        <p className="flex-1 text-sm">
          <span className="font-semibold">{s.assistantName} is on duty 24/7.</span>{" "}
          <span className="text-slate-300">
            {nextJob
              ? `Next: ${nextJob.label.toLowerCase()} at ${nextJob.time}.`
              : r.workday
                ? "Today's routine is complete — still listening to WhatsApp."
                : "Day off — no check-ins today, still watching your WhatsApp."}
          </span>
        </p>
        <span className="text-xs text-slate-400">
          {ai ? "AI brain online" : "Offline mode"} ·{" "}
          {linked ? `WhatsApp +${s.chittiNumber || "linked"}` : disconnected ? "WhatsApp disconnected" : "WhatsApp not linked"}
        </span>
      </div>

      {disconnected && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
          <span className="text-lg">⚠️</span>
          <p className="flex-1">
            <b>{s.assistantName}&apos;s WhatsApp (+{s.chittiNumber}) is disconnected.</b> Check-ins, replies and your summary can&apos;t be
            delivered until you relink it.
          </p>
          <Link href="/connect#link" className={btn.primary}>
            Relink now
          </Link>
        </div>
      )}

      {pending.length > 0 && (
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-slate-900">Finish setting up {s.assistantName}</h2>
            <span className="text-xs font-medium text-slate-500">
              {setup.length - pending.length}/{setup.length} done
            </span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {setup.map((x) => (
              <Link key={x.title} href={x.href} className={cn("flex gap-3 rounded-xl border p-3 transition hover:bg-slate-50", x.done ? "border-emerald-100 bg-emerald-50/50" : "border-slate-200")}>
                {x.done ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-500" /> : <Circle className="mt-0.5 size-5 shrink-0 text-slate-300" />}
                <div className="min-w-0">
                  <div className={cn("text-sm font-medium", x.done ? "text-slate-500 line-through" : "text-slate-800")}>{x.title}</div>
                  <div className="text-xs text-slate-400">{x.text}</div>
                </div>
              </Link>
            ))}
          </div>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Updates today"
          value={r.members.length ? `${r.submitted.length}/${r.members.length}` : "—"}
          sub={r.workday ? `${r.missing.length} still pending` : "Day off"}
          icon={ClipboardList}
          tone="bg-emerald-50 text-emerald-600"
          href="/updates"
        />
        <Stat
          label="Blocked"
          value={r.blocked.length}
          sub={r.blocked.length ? r.blocked.map((b) => b.member.name.split(" ")[0]).join(", ") : "Nobody is blocked"}
          icon={AlertTriangle}
          tone="bg-rose-50 text-rose-600"
          href="/updates"
        />
        <Stat
          label="Open tasks"
          value={r.openTasks.length}
          sub={r.overdue.length ? `${r.overdue.length} overdue` : `${r.dueSoon.length} due soon`}
          icon={ListChecks}
          tone="bg-sky-50 text-sky-600"
          href="/tasks"
        />
        <Stat
          label="Inbox needs you"
          value={r.inbox.attention.length}
          sub={`${r.inbox.messages} outside messages in 24h`}
          icon={Inbox}
          tone="bg-amber-50 text-amber-600"
          href="/messages?f=attention"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-semibold text-slate-900">Team today</h2>
              <Link href="/updates" className="text-xs font-medium text-emerald-700 hover:underline">
                All updates →
              </Link>
            </div>
            {r.members.length === 0 ? (
              <div className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
                No team members yet.{" "}
                <Link href="/team" className="font-medium text-emerald-700 hover:underline">
                  Add your team
                </Link>{" "}
                (or load a demo team) and {s.assistantName} starts managing them.
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {r.members.map((md) => {
                  const st = memberState(md, r.workday);
                  const lastUpdate = md.updates[md.updates.length - 1];
                  return (
                    <div key={md.member.id} className="rounded-xl border border-slate-200 p-4">
                      <div className="flex items-start gap-3">
                        <Avatar name={md.member.name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <Link href={`/team/${md.member.id}`} className="block truncate text-sm font-semibold text-slate-900 hover:underline">
                            {md.member.name}
                          </Link>
                          <p className="truncate text-xs text-slate-400">{md.member.role || "Team member"}</p>
                        </div>
                        <Pill className={st.cls}>{st.label}</Pill>
                      </div>
                      {md.merged ? (
                        <div className="mt-3 space-y-1 text-xs text-slate-600">
                          {md.merged.completed !== "None" && (
                            <p className="line-clamp-2">
                              <span className="font-medium text-slate-800">Done:</span> {md.merged.completed}
                            </p>
                          )}
                          {md.merged.inProgress !== "None" && (
                            <p className="line-clamp-2">
                              <span className="font-medium text-slate-800">Doing:</span> {md.merged.inProgress}
                            </p>
                          )}
                          {md.merged.blockers !== "None" && (
                            <p className="line-clamp-2 text-rose-600">
                              <span className="font-medium">Blocker:</span> {md.merged.blockers}
                            </p>
                          )}
                          <div className="flex items-center justify-between pt-1">
                            <Stars value={md.quality} />
                            {lastUpdate && <span className="text-slate-400">{formatClock(lastUpdate.createdAt, s.timezone)}</span>}
                          </div>
                        </div>
                      ) : md.onLeave ? (
                        <div className="mt-3 text-xs text-violet-700">
                          Away until {md.member.leaveUntil ? formatDay(md.member.leaveUntil) : "today"}
                          {md.member.leaveReason ? ` (${md.member.leaveReason})` : ""}
                        </div>
                      ) : (
                        <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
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

          {(r.blocked.length > 0 || r.overdue.length > 0) && (
            <Card className="border-rose-200 p-5">
              <h2 className="flex items-center gap-2 font-semibold text-slate-900">
                <AlertTriangle className="size-4 text-rose-500" /> Needs your attention
              </h2>
              <ul className="mt-3 space-y-2 text-sm">
                {r.blocked.map((md) => (
                  <li key={`b${md.member.id}`} className="rounded-xl bg-rose-50 px-3 py-2 text-rose-800">
                    <b>{md.member.name}</b> is blocked: {md.merged?.blockers}
                  </li>
                ))}
                {r.overdue.slice(0, 5).map((t) => (
                  <li key={`t${t.id}`} className="rounded-xl bg-amber-50 px-3 py-2 text-amber-900">
                    Overdue: <b>{t.title}</b> assigned to {t.assigneeName ?? "unassigned"} (due {t.dueDate})
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {last && (
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-semibold text-slate-900">Latest daily summary</h2>
                <Link href="/summaries" className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline">
                  All summaries <ArrowRight className="size-3" />
                </Link>
              </div>
              <div className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
                <WaText text={last.content} />
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="font-semibold text-slate-900">Today&apos;s routine</h2>
            <ul className="mt-3 space-y-2">
              {schedule.map((j) => (
                <li key={j.label} className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5">
                  {j.done ? (
                    <CheckCircle2 className="size-5 shrink-0 text-emerald-500" />
                  ) : (
                    <Circle className={cn("size-5 shrink-0", j.on ? "text-slate-300" : "text-slate-200")} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className={cn("text-sm font-medium", j.on ? "text-slate-800" : "text-slate-400")}>{j.label}</div>
                    <div className="text-xs text-slate-400">{j.on ? (j.done ? "Done" : "Scheduled") : "Off today"}</div>
                  </div>
                  <span className="font-mono text-sm text-slate-500">{j.time}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 font-semibold text-slate-900">Quick actions</h2>
            <QuickActions />
          </Card>

          {r.pendingFollowups.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-3 font-semibold text-slate-900">Scheduled followups</h2>
              <ul className="space-y-2">
                {r.pendingFollowups.slice(0, 6).map((f) => (
                  <li key={f.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2 font-medium text-slate-800">
                      <span>{f.name || f.targetType}</span>
                      <span className="font-mono text-[11px] text-slate-500">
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
                <h2 className="font-semibold text-slate-900">Inbox needs you</h2>
                <Link href="/messages" className="text-xs font-medium text-emerald-700 hover:underline">
                  Open →
                </Link>
              </div>
              <ul className="space-y-2">
                {r.inbox.attention.slice(0, 5).map((t) => (
                  <li key={t.id}>
                    <Link href={`/messages?t=${t.id}`} className="block rounded-xl border border-slate-100 p-3 transition hover:bg-slate-50">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-slate-800">{t.name || `+${t.phone}`}</span>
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
            <h2 className="mb-3 font-semibold text-slate-900">Recent activity</h2>
            {feed.length === 0 ? (
              <p className="text-sm text-slate-400">Activity appears here as {s.assistantName} coordinates the team.</p>
            ) : (
              <ul className="space-y-3">
                {feed.map((a) => (
                  <li key={a.id} className="flex gap-3 text-sm">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-emerald-500" />
                    <div className="min-w-0 flex-1">
                      <p className="text-slate-700">{a.text}</p>
                      <p className="text-xs text-slate-400">{timeAgo(a.createdAt)}</p>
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
