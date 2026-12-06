import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { ArrowLeft, Award, MessagesSquare, Phone, Video, Zap } from "lucide-react";
import { db, ensureDb } from "@/db";
import { checkins, kudos, members, messages, tasks, threads, updates, type Update } from "@/db/schema";
import { KudosButton } from "@/components/KudosButton";
import { AskUpdateButton } from "@/components/QuickActions";
import { Avatar, Card, Pill, Stars, WaText, btn } from "@/components/ui";
import { getSettings } from "@/lib/settings";
import { formatClock, formatDay, zonedNow } from "@/lib/time";
import { PRIORITY_STYLES, TASK_STATUS_LABEL, TASK_STATUS_STYLES, UPDATE_STATUS_STYLES, cn, formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const s = await getSettings();
  const [m] = await db.select().from(members).where(eq(members.id, id)).limit(1);
  if (!m) notFound();

  const today = zonedNow(s.timezone).date;
  const [ups, memberTasks, cks, thread, praise] = await Promise.all([
    db.select().from(updates).where(eq(updates.memberId, id)).orderBy(desc(updates.date), desc(updates.id)).limit(60),
    db.select().from(tasks).where(eq(tasks.assigneeId, id)).orderBy(asc(tasks.dueDate), desc(tasks.id)),
    db.select().from(checkins).where(eq(checkins.memberId, id)).orderBy(desc(checkins.date)).limit(14),
    db.select().from(threads).where(eq(threads.memberId, id)).limit(1),
    db.select().from(kudos).where(eq(kudos.memberId, id)).orderBy(desc(kudos.id)).limit(5),
  ]);
  const recent = thread[0]
    ? (await db.select().from(messages).where(eq(messages.threadId, thread[0].id)).orderBy(desc(messages.id)).limit(10)).reverse()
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

  return (
    <div className="space-y-6">
      <Link href="/team" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" /> Team
      </Link>

      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <Avatar name={m.name} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{m.name}</h1>
              {m.department && <Pill className="bg-slate-100 text-slate-700 ring-slate-200">{m.department}</Pill>}
              {(m.experienceYears ?? 0) > 0 && (
                <Pill className="bg-amber-50 text-amber-800 ring-amber-200">
                  <Award className="size-3" /> {m.experienceYears} years experience
                </Pill>
              )}
              {!m.active && <Pill>Paused</Pill>}
            </div>
            <p className="mt-0.5 text-sm font-semibold text-slate-700">{m.role || "Team Member"}</p>
            {m.phone && (
              <p className="mt-1 flex items-center gap-1 text-xs text-slate-400">
                <Phone className="size-3" /> +{m.phone}
              </p>
            )}
            {m.keyStrengths && (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <Zap className="size-3.5 text-amber-500" /> {m.keyStrengths}
              </p>
            )}
            {m.responsibilities && <p className="mt-3 text-sm leading-relaxed text-slate-600">{m.responsibilities}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/call?member=${m.id}`} className={btn.secondary}>
              <Video /> Call
            </Link>
            {m.active && <AskUpdateButton memberId={m.id} name={m.name} />}
            <KudosButton memberId={m.id} name={m.name} compact />
            <Link href={thread[0] ? `/messages?t=${thread[0].id}` : `/messages?member=${m.id}`} className={btn.secondary}>
              <MessagesSquare /> WhatsApp chat
            </Link>
          </div>
        </div>
        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-xs text-slate-400">Response rate (14d)</dt>
            <dd className="mt-1 text-lg font-semibold text-slate-900">{asked ? `${Math.round((responded / asked) * 100)}%` : "—"}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-xs text-slate-400">Avg. update quality</dt>
            <dd className="mt-1 flex items-center gap-2 text-lg font-semibold text-slate-900">
              {avgQuality ? avgQuality.toFixed(1) : "—"} <Stars value={avgQuality} />
            </dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-xs text-slate-400">Missed check-ins (14d)</dt>
            <dd className={cn("mt-1 text-lg font-semibold", missed ? "text-rose-600" : "text-slate-900")}>{missed}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-xs text-slate-400">Days blocked</dt>
            <dd className={cn("mt-1 text-lg font-semibold", blockedDays ? "text-amber-600" : "text-slate-900")}>{blockedDays}</dd>
          </div>
        </dl>

        {/* How much of their work is actually finished — the first thing to look at. */}
        <div className="mt-4 rounded-xl border border-slate-200/80 bg-white p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900">Task progress</p>
            <p className="text-xs text-slate-500">
              <span className="font-semibold text-slate-900">{doneTasks}</span> of {memberTasks.length} done
              {memberTasks.length > 0 && <span className="ml-1 text-slate-400">· {taskProgress}%</span>}
            </p>
          </div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                taskProgress >= 80 ? "bg-emerald-500" : taskProgress >= 40 ? "bg-brand-500" : "bg-amber-500",
              )}
              style={{ width: `${taskProgress}%` }}
              role="progressbar"
              aria-valuenow={taskProgress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Tasks completed"
            />
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <div>
              <p className="text-[11px] text-slate-400">Open tasks</p>
              <p className="text-sm font-semibold text-slate-800">{openTasks.length}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Reply rate (14d)</p>
              <p className="text-sm font-semibold text-slate-800">{responseRate === null ? "—" : `${responseRate}%`}</p>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-sky-500"
                  style={{ width: `${responseRate ?? 0}%` }}
                />
              </div>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Days blocked</p>
              <p className={cn("text-sm font-semibold", blockedDays ? "text-amber-600" : "text-slate-800")}>
                {blockedDays}
              </p>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="font-semibold text-slate-900">Work history</h2>
          {days.length === 0 ? (
            <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No updates yet.</p>
          ) : (
            <ol className="mt-4 space-y-4">
              {days.map((u) => (
                <li key={u.id} className="relative border-l-2 border-slate-100 pl-4">
                  <span className="absolute -left-[7px] top-1.5 size-3 rounded-full bg-emerald-500 ring-4 ring-white" />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-800">{u.date === today ? "Today" : formatDay(u.date)}</span>
                    <Pill className={UPDATE_STATUS_STYLES[u.status]}>
                      {u.status}
                    </Pill>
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

        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="font-semibold text-slate-900">Tasks ({openTasks.length} open)</h2>
            {memberTasks.length === 0 ? (
              <p className="mt-3 text-sm text-slate-400">No tasks assigned.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {memberTasks.slice(0, 12).map((t) => (
                  <li key={t.id} className="rounded-xl border border-slate-100 p-3">
                    <p className={cn("text-sm font-medium text-slate-800", t.status === "done" && "text-slate-400 line-through")}>{t.title}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <Pill className={TASK_STATUS_STYLES[t.status]}>{TASK_STATUS_LABEL[t.status]}</Pill>
                      {t.priority !== "medium" && <Pill className={PRIORITY_STYLES[t.priority]}>{t.priority}</Pill>}
                      {t.dueDate && (
                        <Pill className={t.dueDate < today && t.status !== "done" ? "bg-rose-50 text-rose-700 ring-rose-200" : undefined}>
                          due {formatDay(t.dueDate)}
                        </Pill>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-1.5 font-semibold text-slate-900">
              <Award className="size-4 text-amber-500" /> Appreciation
            </h2>
            {praise.length === 0 ? (
              <p className="mt-3 text-sm text-slate-400">
                Nothing yet. A quick kudos note shows up in {m.name.split(" ")[0]}&apos;s portal.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {praise.map((k) => (
                  <li key={k.id} className="rounded-xl bg-amber-50/70 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-100">
                    <p className="whitespace-pre-wrap">{k.reason}</p>
                    <div className="mt-1 text-[10px] text-amber-700/70">
                      {k.fromName} · {formatDay(k.createdAt.toISOString().slice(0, 10))}
                      {k.sharedInTeam ? " · shared with the team" : ""}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="font-semibold text-slate-900">Recent WhatsApp</h2>
            {recent.length === 0 ? (
              <p className="mt-3 text-sm text-slate-400">No messages yet.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {recent.map((msg) => (
                  <li key={msg.id} className={cn("rounded-xl px-3 py-2 text-xs", msg.direction === "in" ? "bg-slate-50 text-slate-700" : "bg-emerald-50 text-emerald-900")}>
                    <div className="mb-0.5 text-[10px] text-slate-400">
                      {msg.direction === "in" ? m.name.split(" ")[0] : msg.kind === "manual" ? "You" : s.assistantName} · {formatDateTime(msg.createdAt)}
                    </div>
                    <p className="line-clamp-4 whitespace-pre-wrap">
                      <WaText text={msg.content} />
                    </p>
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
