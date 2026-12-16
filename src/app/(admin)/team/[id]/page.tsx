import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import DetailCrumb from "@/components/DetailCrumb";
import DetailTabs from "@/components/DetailTabs";
import { asc, desc, eq } from "drizzle-orm";
import { ArrowLeft, Award, Ban, CalendarClock, CalendarOff, ClipboardList, FolderOpen, Inbox, ListChecks, MessageCircle, MessagesSquare, Pencil, Phone, Send, Sparkles, Star, Video, Wallet, XCircle, Zap } from "lucide-react";
import { db, ensureDb } from "@/db";
import { checkins, kudos, members, messages, payments, tasks, threads, updates, type Update } from "@/db/schema";
import { KudosButton } from "@/components/KudosButton";
import MemberPerformance from "@/components/MemberPerformance";
import MemberTasks from "@/components/MemberTasks";
import PortalLinkButton from "@/components/PortalLinkButton";
import { AskUpdateButton } from "@/components/QuickActions";
import { Card, Pill, Stars, WaText, btn } from "@/components/ui";
import AvatarPicker from "@/components/AvatarPicker";
import { CHAT_ICON, CHAT_LABEL, CHAT_PILL, chatNoteRank, chatDayLabel } from "@/components/chat-notes";
import { openChatNotes } from "@/lib/chat-brain";
import { getSettings } from "@/lib/settings";
import { addDays, formatClock, formatDay, formatDayClock, parseWorkdays, weekdayOf, zonedNow } from "@/lib/time";
import { UPDATE_STATUS_STYLES, cn } from "@/lib/utils";
import { isMemberOnLeave, memberTaskCondition } from "@/lib/data";

export const dynamic = "force-dynamic";

const TABS = ["tasks", "updates", "kudos", "whatsapp", "payments"] as const;
type Tab = (typeof TABS)[number];

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await ensureDb();
  const id = Number((await params).id);
  const [row] = await db.select({ name: members.name }).from(members).where(eq(members.id, id)).limit(1);
  // Unknown id → notFound here too, so metadata can't fabricate a "Teammate" title
  // while the page streams its loader. (The admin loading boundary still flushes the
  // shell first, so the status line stays 200 — the not-found UI replaces the stuck
  // "Loading your workspace…" either way.)
  if (!row) notFound();
  return { title: row.name };
}

/** A card's empty state, the same shape everywhere on this page: icon, title, hint. */
function Empty({ icon: Icon, title, text }: { icon: typeof ListChecks; title: string; text?: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-8 text-center">
      <span className="mx-auto grid size-10 place-items-center rounded-full bg-white text-slate-400 ring-1 ring-slate-200">
        <Icon className="size-5" />
      </span>
      <p className="mt-3 text-sm font-semibold text-slate-700">{title}</p>
      {text && <p className="mt-1 text-xs text-slate-500">{text}</p>}
    </div>
  );
}

export default async function MemberPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const s = await getSettings();
  const [m] = await db.select().from(members).where(eq(members.id, id)).limit(1);
  if (!m) notFound();

  const today = zonedNow(s.timezone).date;
  const tab = TABS.includes((await searchParams).tab as Tab) ? ((await searchParams).tab as Tab) : "tasks";
  const [ups, memberTasks, cks, thread, praise, paid, remembered] = await Promise.all([
    db.select().from(updates).where(eq(updates.memberId, id)).orderBy(desc(updates.date), desc(updates.id)).limit(60),
    db.select().from(tasks).where(await memberTaskCondition(id, false)).orderBy(asc(tasks.dueDate), desc(tasks.id)),
    db.select().from(checkins).where(eq(checkins.memberId, id)).orderBy(desc(checkins.date)).limit(14),
    db.select().from(threads).where(eq(threads.memberId, id)).limit(1),
    db.select().from(kudos).where(eq(kudos.memberId, id)).orderBy(desc(kudos.id)).limit(10),
    db
      .select({ payment: payments, taskTitle: tasks.title })
      .from(payments)
      .leftJoin(tasks, eq(tasks.id, payments.taskId))
      .where(eq(payments.memberId, id))
      .orderBy(desc(payments.createdAt))
      .limit(50),
    openChatNotes(today, 100).then((all) => all.filter((n) => n.memberId === id)),
  ]);
  const recent = thread[0]
    ? (await db.select().from(messages).where(eq(messages.threadId, thread[0].id)).orderBy(desc(messages.id)).limit(20)).reverse()
    : [];

  const byDate = new Map<string, Update>();
  for (const u of ups) if (!byDate.has(u.date)) byDate.set(u.date, u);
  const days = Array.from(byDate.values());
  const qualities = days.map((u) => u.quality).filter((q): q is number => typeof q === "number");
  const avgQuality = qualities.length ? qualities.reduce((a, b) => a + b, 0) / qualities.length : null;
  const asked = cks.filter((c) => c.sentAt).length;
  const responded = cks.filter((c) => c.status === "responded").length;
  const missed = cks.filter((c) => c.status === "missed").length;
  const blockedDays = days.filter((u) => u.status === "Blocked").length;
  const openTasks = memberTasks.filter((t) => t.status !== "done");
  const doneTasks = memberTasks.filter((t) => t.status === "done").length;
  const taskProgress = memberTasks.length ? Math.round((doneTasks / memberTasks.length) * 100) : 0;
  const responseRate = asked ? Math.round((responded / asked) * 100) : null;
  // Someone on leave is not late — showing that up front stops the "why is he ignoring us" question.
  const onLeave = isMemberOnLeave(m, today);
  const overdueTasks = openTasks.filter((t) => t.dueDate && t.dueDate < today).length;

  // Performance report: the last 14 days of check-in replies and work updates, plus where the
  // tasks stand. The update denominator is clamped to when the member joined, so a new face is
  // not judged for days before they existed, and only configured workdays count as expected.
  const WINDOW = 14;
  const windowDates = Array.from({ length: WINDOW }, (_, i) => addDays(today, i - (WINDOW - 1)));
  const windowSet = new Set(windowDates);
  const cksByDate = new Map(cks.map((c) => [c.date, c]));
  const memberSince = m.createdAt.toISOString().slice(0, 10);
  const startIdx = windowDates.findIndex((d) => d >= memberSince);
  const activeDates = startIdx === -1 ? [] : windowDates.slice(startIdx);
  const workdaySet = new Set(parseWorkdays(s.workdays));
  const expectedDays = activeDates.filter((d) => workdaySet.has(weekdayOf(d))).length;
  const updateDays = activeDates.filter((d) => byDate.has(d)).length;
  const windowCks = cks.filter((c) => windowSet.has(c.date) && c.sentAt);
  const windowResponded = windowCks.filter((c) => c.status === "responded").length;
  const windowResponseRate = windowCks.length ? Math.round((windowResponded / windowCks.length) * 100) : null;
  const updateRate = expectedDays ? Math.min(100, Math.round((updateDays / expectedDays) * 100)) : null;
  const scoreParts: Array<[number, number]> = [];
  if (windowResponseRate !== null) scoreParts.push([windowResponseRate, 40]);
  if (updateRate !== null) scoreParts.push([updateRate, 30]);
  if (memberTasks.length) scoreParts.push([taskProgress, 30]);
  const score = scoreParts.length
    ? Math.round(scoreParts.reduce((sum, [v, w]) => sum + v * w, 0) / scoreParts.reduce((sum, [, w]) => sum + w, 0))
    : null;
  const chartDays = windowDates.map((date) => {
    const u = byDate.get(date) ?? null;
    const ck = cksByDate.get(date) ?? null;
    const response = !ck?.sentAt ? ("none" as const) : ck.status === "responded" ? ("responded" as const) : ck.status === "missed" ? ("missed" as const) : ("pending" as const);
    return { date, label: String(Number(date.slice(8))), quality: u?.quality ?? null, updateStatus: u?.status ?? null, hasUpdate: Boolean(u), response };
  });

  // Today at a glance: what they said, or where the ask stands.
  const todayUpdate = byDate.get(today) ?? null;
  const todayCheckin = cks.find((c) => c.date === today) ?? null;
  const todayState = todayUpdate ? "responded" : todayCheckin?.status === "missed" ? "missed" : todayCheckin?.sentAt ? "waiting" : "notAsked";
  const TODAY_STYLE: Record<typeof todayState, { label: string; tone: string }> = {
    responded: { label: "Updated today", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
    waiting: { label: "Asked, waiting", tone: "bg-amber-50 text-amber-700 ring-amber-200" },
    missed: { label: "Missed today", tone: "bg-rose-50 text-rose-700 ring-rose-200" },
    notAsked: { label: "Not asked yet", tone: "bg-slate-100 text-slate-600 ring-slate-200" },
  };
  // The most urgent thing Chitti still remembers from their team chat lines.
  const topNote = remembered.slice().sort((a, b) => chatNoteRank(a.kind) - chatNoteRank(b.kind) || Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null;
  const ChatIcon = topNote ? CHAT_ICON[topNote.kind] : Sparkles;

  const tabs = [
    { id: "tasks", label: "Tasks", href: `/team/${id}?tab=tasks`, active: tab === "tasks", count: openTasks.length },
    { id: "updates", label: "Updates", href: `/team/${id}?tab=updates`, active: tab === "updates", count: days.length },
    { id: "kudos", label: "Appreciation", href: `/team/${id}?tab=kudos`, active: tab === "kudos", count: praise.length },
    { id: "whatsapp", label: "WhatsApp", href: `/team/${id}?tab=whatsapp`, active: tab === "whatsapp", count: recent.length },
    { id: "payments", label: "Payments", href: `/team/${id}?tab=payments`, active: tab === "payments", count: paid.length },
  ];

  const tiles = [
    {
      icon: ListChecks,
      label: "Tasks finished",
      value: memberTasks.length ? `${doneTasks} of ${memberTasks.length}` : "—",
      hint: taskProgress,
      render: (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={taskProgress} aria-valuemin={0} aria-valuemax={100} aria-label="Tasks completed">
          <div className={cn("h-full rounded-full", taskProgress >= 80 ? "bg-emerald-500" : taskProgress >= 40 ? "bg-brand-500" : "bg-amber-500")} style={{ width: `${taskProgress}%` }} />
        </div>
      ),
    },
    { icon: FolderOpen, label: "Open tasks", value: String(openTasks.length), hint: overdueTasks ? `${overdueTasks} overdue` : "nothing overdue", hintTone: overdueTasks ? "text-rose-600" : "text-slate-500" },
    { icon: MessageCircle, label: "Check-in replies (14 days)", value: responseRate === null ? "—" : `${responseRate}%`, hint: asked ? `${responded} of ${asked} answered` : "not asked yet" },
    { icon: Star, label: "Update quality", value: avgQuality ? avgQuality.toFixed(1) : "—", hint: "", render: <Stars value={avgQuality} /> },
    { icon: XCircle, label: "Missed check-ins (14 days)", value: String(missed), hint: "", valueTone: missed ? "text-rose-600" : "text-slate-900" },
    { icon: Ban, label: "Days blocked", value: String(blockedDays), hint: days.length ? `of ${days.length} updates` : "", valueTone: blockedDays ? "text-amber-600" : "text-slate-900" },
  ];

  return (
    <div className="space-y-5">
      <DetailCrumb label={m.name} />
      <Link
        href="/team"
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-slate-300 hover:bg-slate-50"
      >
        <ArrowLeft className="size-3.5" /> Team
      </Link>

      {/* Who they are: a real profile — cover, avatar riding its edge, then everything you can do. */}
      <Card className="overflow-hidden p-0">
        <div className="relative h-24 bg-gradient-to-r from-brand-600 via-brand-700 to-slate-900 sm:h-28">
          <div
            aria-hidden
            className="absolute inset-0 bg-[radial-gradient(circle_at_18%_15%,rgba(255,255,255,0.16),transparent_42%),radial-gradient(circle_at_85%_70%,rgba(255,255,255,0.10),transparent_38%)]"
          />
          {/* Status belongs on the cover — the first thing the eye lands on. */}
          <div className="absolute right-4 top-3.5 flex flex-wrap justify-end gap-2">
            {!m.active && (
              <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white ring-1 ring-white/25">
                Paused
              </span>
            )}
            {onLeave && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white ring-1 ring-white/25">
                <CalendarOff className="size-3" />
                On leave{m.leaveUntil ? ` until ${formatDay(m.leaveUntil)}` : ""}
              </span>
            )}
          </div>
        </div>
        <div className="px-5 pb-5 sm:px-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          {/* The avatar rides the bottom edge of the cover. */}
          <span className="-mt-9 block shrink-0 self-start rounded-full ring-4 ring-white sm:-mt-11">
            <AvatarPicker name={m.name} src={m.avatar} saveUrl={`/api/members/${m.id}`} size="2xl" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{m.name}</h1>
              {m.department && <Pill className="bg-slate-100 text-slate-700 ring-slate-200">{m.department}</Pill>}
              {(m.experienceYears ?? 0) > 0 && (
                <Pill className="bg-amber-50 text-amber-800 ring-amber-200">
                  <Award className="size-3" /> {m.experienceYears} years experience
                </Pill>
              )}
            </div>
            <p className="mt-1 text-sm font-semibold text-brand-700">{m.role || "Team Member"}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              {m.phone && (
                <a href={`tel:+${m.phone}`} className="inline-flex items-center gap-1 hover:text-slate-800">
                  <Phone className="size-3.5" /> +{m.phone}
                </a>
              )}
              {m.phone2 && (
                <a
                  href={`tel:+${m.phone2}`}
                  className="inline-flex items-center gap-1 hover:text-slate-800"
                  title="Second WhatsApp number — notifications go to both"
                >
                  <Phone className="size-3.5" /> +{m.phone2}
                  <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">2nd</span>
                </a>
              )}
              {m.keyStrengths && (
                <span className="inline-flex items-center gap-1">
                  <Zap className="size-3.5 text-amber-500" /> {m.keyStrengths}
                </span>
              )}
            </div>
            {m.responsibilities && <p className="mt-3 border-l-2 border-slate-200 pl-3 text-sm leading-relaxed text-slate-600">{m.responsibilities}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:max-w-sm lg:justify-end">
            <Link href={`/call?member=${m.id}`} className={btn.primary}>
              <Video /> Call
            </Link>
            {/* Nudging someone who is on leave only teaches them to ignore the nudges. */}
            {m.active && !onLeave && <AskUpdateButton memberId={m.id} name={m.name} />}
            <KudosButton memberId={m.id} name={m.name} compact />
            <Link href={thread[0] ? `/messages?t=${thread[0].id}` : `/messages?member=${m.id}`} className={btn.secondary}>
              <MessagesSquare /> WhatsApp
            </Link>
            <PortalLinkButton memberId={m.id} memberName={m.name} phone={m.phone} compact />
            <Link href={`/team?edit=${m.id}`} className={btn.ghost} aria-label="Edit this teammate">
              <Pencil /> Edit
            </Link>
          </div>
        </div>
        {onLeave && (
          <p className="mt-5 flex items-start gap-2 rounded-xl bg-violet-50 px-3.5 py-2.5 text-xs text-violet-900 ring-1 ring-violet-100">
            <CalendarOff className="mt-0.5 size-3.5 shrink-0" />
            <span>
              <span className="font-semibold">On leave{m.leaveUntil ? ` until ${formatDay(m.leaveUntil)}` : ""}.</span>{" "}
              {m.leaveReason ? `${m.leaveReason}. ` : ""}Check-ins are paused for this person, so an empty day here is expected.
            </span>
          </p>
        )}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Today first: the reason most people open this page. */}
        <Card className="flex flex-col p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <CalendarClock className="size-4 text-brand-500" /> Today
            </h2>
            <Pill className={TODAY_STYLE[todayState].tone}>{TODAY_STYLE[todayState].label}</Pill>
          </div>
          {todayUpdate ? (
            <div className="mt-3 space-y-2 text-sm">
              <p className="text-[11px] text-slate-400">Sent at {formatClock(todayUpdate.createdAt, s.timezone)}</p>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Done</p>
                <p className="whitespace-pre-wrap text-slate-700">{todayUpdate.completed !== "None" ? todayUpdate.completed : "Nothing listed"}</p>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Doing</p>
                <p className="whitespace-pre-wrap text-slate-700">{todayUpdate.inProgress !== "None" ? todayUpdate.inProgress : "Nothing listed"}</p>
              </div>
              {todayUpdate.blockers !== "None" && (
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-rose-500">Blocked by</p>
                  <p className="whitespace-pre-wrap text-rose-700">{todayUpdate.blockers}</p>
                </div>
              )}
              {todayUpdate.assessment && <p className="rounded-lg bg-violet-50 px-2.5 py-1.5 text-xs text-violet-800">{s.assistantName}&apos;s private review: {todayUpdate.assessment}</p>}
            </div>
          ) : (
            <div className="mt-3 space-y-2.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-4 text-sm text-slate-500">
              <p>{todayState === "waiting" ? `Asked at ${formatClock(todayCheckin!.sentAt!, s.timezone)}. Nothing back yet.` : todayState === "missed" ? "The check-in went unanswered today." : "No update today, and the check-in has not gone out yet."}</p>
              {m.active && !onLeave && <AskUpdateButton memberId={m.id} name={m.name} />}
              {onLeave && <p className="text-xs">Check-ins are paused while they are on leave.</p>}
            </div>
          )}
          {topNote && (
            <Link href="/chat" className="group mt-auto pt-4">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">In the team chat</p>
              <span className={cn("mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1", CHAT_PILL[topNote.kind])}>
                <ChatIcon className="size-3" />
                {CHAT_LABEL[topNote.kind]}
                {topNote.kind === "away" && topNote.date ? ` ${chatDayLabel(topNote.date, today)}` : ""}
              </span>
              <p className="mt-1.5 line-clamp-3 text-[13px] leading-snug text-slate-700 group-hover:text-slate-900">“{topNote.text}”</p>
            </Link>
          )}
        </Card>

        {/* The numbers behind the work, six tiles to scan. */}
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">At a glance</h2>
            <p className="text-xs text-slate-400">Last 14 days unless stated</p>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {tiles.map((t) => (
              <div key={t.label} className="rounded-xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-100">
                <dt className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <t.icon className="size-3.5 text-slate-400" aria-hidden /> {t.label}
                </dt>
                <dd className="mt-1 flex items-center gap-2 text-lg font-semibold tabular-nums text-slate-900">
                  <span className={t.valueTone}>{t.value}</span>
                  {t.render}
                </dd>
                {t.hint !== "" && typeof t.hint === "string" && <p className={cn("mt-0.5 text-[11px]", t.hintTone ?? "text-slate-500")}>{t.hint}</p>}
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <MemberPerformance
        days={chartDays}
        response={windowCks.length ? { responded: windowResponded, asked: windowCks.length } : null}
        updates={{ days: updateDays, expected: expectedDays }}
        progress={{ done: doneTasks, total: memberTasks.length }}
        score={score}
        onLeave={onLeave}
        firstName={m.name.split(" ")[0]}
      />

      <DetailTabs items={tabs} label={`${m.name.split(" ")[0]}'s sections`} />

      {tab === "tasks" && (
        <Card className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-1.5 font-semibold text-slate-900">
              <ListChecks className="size-4 text-slate-400" /> Tasks
            </h2>
            <Link href={`/tasks?assignee=${m.id}`} className="text-xs font-medium text-brand-700 hover:text-brand-800">
              Open on the board
            </Link>
          </div>
          <div className="mt-3">
            <MemberTasks
              today={today}
              tasks={memberTasks.map((t) => ({
                id: t.id,
                title: t.title,
                status: t.status,
                priority: t.priority,
                dueDate: t.dueDate,
                resources: t.resources ?? [],
              }))}
            />
          </div>
        </Card>
      )}

      {tab === "updates" && (
        <Card className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-1.5 font-semibold text-slate-900">
              <ClipboardList className="size-4 text-slate-400" /> Work history
            </h2>
            <Link href="/updates" className="text-xs font-medium text-brand-700 hover:text-brand-800">
              All updates
            </Link>
          </div>
          {days.length === 0 ? (
            <div className="mt-4">
              <Empty icon={ClipboardList} title="No updates yet" text="Daily reports land here as soon as they send one." />
            </div>
          ) : (
            <ol className="mt-4 space-y-4">
              {days.map((u, index) => (
                <li key={u.id} className="relative border-l-2 border-slate-100 pl-4">
                  <span className="absolute -left-[7px] top-1.5 size-3 rounded-full bg-emerald-500 ring-4 ring-white" />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-800">{u.date === today ? "Today" : formatDay(u.date)}</span>
                    {index === 0 && <Pill className="bg-slate-900 text-white ring-slate-900">Latest</Pill>}
                    <Pill className={UPDATE_STATUS_STYLES[u.status]}>{u.status}</Pill>
                    <Stars value={u.quality} />
                    <span className="text-xs text-slate-400">{formatClock(u.createdAt, s.timezone)}</span>
                  </div>
                  <div className="mt-2 space-y-1 text-sm text-slate-600">
                    <p>
                      <span className="font-medium text-slate-800">Done:</span> {u.completed}
                    </p>
                    <p>
                      <span className="font-medium text-slate-800">Doing:</span> {u.inProgress}
                    </p>
                    {u.blockers !== "None" && (
                      <p className="text-rose-600">
                        <span className="font-medium">Blockers:</span> {u.blockers}
                      </p>
                    )}
                    {u.assessment && (
                      <p className="mt-1 rounded-lg bg-violet-50 px-2.5 py-1.5 text-xs text-violet-800">
                        {s.assistantName}&apos;s private review: {u.assessment}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      )}

      {tab === "kudos" && (
        <Card className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-1.5 font-semibold text-slate-900">
              <Award className="size-4 text-amber-500" /> Appreciation
            </h2>
            <KudosButton memberId={m.id} name={m.name} />
          </div>
          {praise.length === 0 ? (
            <div className="mt-4">
              <Empty icon={Award} title="No appreciation yet" text={`A quick kudos note shows up in ${m.name.split(" ")[0]}'s portal.`} />
            </div>
          ) : (
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {praise.map((k) => (
                <li key={k.id} className="rounded-xl bg-amber-50/70 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-amber-100">
                  <p className="whitespace-pre-wrap">{k.reason}</p>
                  <div className="mt-1.5 text-[11px] text-amber-700/80">
                    {k.fromName} · {formatDay(k.createdAt.toISOString().slice(0, 10))}
                    {k.sharedInTeam ? " · shared with the team" : ""}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === "whatsapp" && (
        <Card className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-1.5 font-semibold text-slate-900">
              <MessagesSquare className="size-4 text-slate-400" /> WhatsApp conversation
            </h2>
            <Link href={thread[0] ? `/messages?t=${thread[0].id}` : `/messages?member=${m.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:text-brand-800">
              Open in Messages <Send className="size-3" />
            </Link>
          </div>
          {recent.length === 0 ? (
            <div className="mt-4">
              <Empty icon={Inbox} title="No messages yet" text="The WhatsApp conversation shows up here once it starts." />
            </div>
          ) : (
            <ul className="mt-4 space-y-2">
              {recent.map((msg) => (
                <li key={msg.id} className={cn("flex", msg.direction === "in" ? "justify-start" : "justify-end")}>
                  <div className={cn("max-w-[85%] rounded-2xl px-3.5 py-2 text-sm", msg.direction === "in" ? "rounded-bl-md bg-slate-100 text-slate-700" : "rounded-br-md bg-emerald-50 text-emerald-900")}>
                    <div className="mb-0.5 text-[10px] text-slate-400">
                      {msg.direction === "in" ? m.name.split(" ")[0] : msg.kind === "manual" ? "You" : s.assistantName} · {formatDayClock(msg.createdAt, s.timezone)}
                    </div>
                    <p className="whitespace-pre-wrap">
                      <WaText text={msg.content} />
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === "payments" && (
        <Card className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-1.5 font-semibold text-slate-900">
              <Wallet className="size-4 text-slate-400" /> Payments
            </h2>
            <Link href="/payments" className="text-xs font-medium text-brand-700 hover:text-brand-800">
              Open payments
            </Link>
          </div>
          {paid.length === 0 ? (
            <div className="mt-4">
              <Empty icon={Wallet} title="No payments yet" text={`Payments recorded for ${m.name.split(" ")[0]} show up here.`} />
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {paid.map(({ payment: p, taskTitle }) => (
                <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{p.amount || "Payment"}</p>
                    <p className="truncate text-xs text-slate-500">
                      {taskTitle ? `For ${taskTitle}` : ""}
                      {taskTitle && p.note ? " · " : ""}
                      {p.note}
                    </p>
                  </div>
                  <div className="text-right text-xs text-slate-500">
                    <Pill className={p.status === "paid" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-amber-50 text-amber-700 ring-amber-200"}>{p.status}</Pill>
                    <p className="mt-1">{p.paidAt ? `Paid ${formatDay(p.paidAt)}` : `Recorded ${formatDay(p.createdAt.toISOString().slice(0, 10))}`}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
