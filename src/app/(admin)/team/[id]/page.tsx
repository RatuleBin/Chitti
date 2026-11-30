import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { ArrowLeft, Award, BrainCircuit, Cpu, MessagesSquare, Phone, Sparkles, UserRound, Video, Zap } from "lucide-react";
import { db, ensureDb } from "@/db";
import { checkins, members, messages, tasks, threads, updates, type Update } from "@/db/schema";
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
  const [ups, memberTasks, cks, thread] = await Promise.all([
    db.select().from(updates).where(eq(updates.memberId, id)).orderBy(desc(updates.date), desc(updates.id)).limit(60),
    db.select().from(tasks).where(eq(tasks.assigneeId, id)).orderBy(asc(tasks.dueDate), desc(tasks.id)),
    db.select().from(checkins).where(eq(checkins.memberId, id)).orderBy(desc(checkins.date)).limit(14),
    db.select().from(threads).where(eq(threads.memberId, id)).limit(1),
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

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      <Link href="/team" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" /> Team
      </Link>

      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <Avatar name={m.name} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{m.name}</h1>
              {m.isAi ? (
                <Pill className="bg-violet-50 text-violet-700 ring-violet-200">
                  <Sparkles className="size-3" /> AI High-Brain
                </Pill>
              ) : (
                <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">
                  <UserRound className="size-3" /> Human
                </Pill>
              )}
              {m.department && <Pill className="bg-slate-100 text-slate-700 ring-slate-200">{m.department}</Pill>}
              {(m.experienceYears ?? 0) > 0 && (
                <Pill className="bg-amber-50 text-amber-800 ring-amber-200">
                  <Award className="size-3" /> {m.experienceYears} years experience
                </Pill>
              )}
              {!m.active && <Pill>Paused</Pill>}
            </div>
            <p className="mt-0.5 text-sm font-semibold text-slate-700">{m.role || "Team Member"}</p>
            {!m.isAi && (
              <p className="mt-1 flex items-center gap-1 text-xs text-slate-400">
                <Phone className="size-3" /> +{m.phone}
              </p>
            )}
            {m.aiSpecialty && (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3 py-1.5 text-xs font-medium text-emerald-900">
                <BrainCircuit className="size-4 text-emerald-600" /> {m.aiSpecialty}
              </p>
            )}
            {m.keyStrengths && (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <Zap className="size-3.5 text-amber-500" /> {m.keyStrengths}
              </p>
            )}
            {m.aiStack && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <Cpu className="size-3.5 text-slate-400" />
                {m.aiStack
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .map((tool) => (
                    <span
                      key={tool}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-600"
                    >
                      {tool}
                    </span>
                  ))}
              </div>
            )}
            {m.responsibilities && <p className="mt-3 text-sm leading-relaxed text-slate-600">{m.responsibilities}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {m.isAi && (
              <Link href={`/call?member=${m.id}`} className={btn.primary}>
                <Video /> Video Call &amp; Work
              </Link>
            )}
            {m.active && <AskUpdateButton memberId={m.id} name={m.name} />}
            <Link href={thread[0] ? `/messages?t=${thread[0].id}` : `/messages?member=${m.id}`} className={btn.secondary}>
              <MessagesSquare /> {m.isAi ? "Chat" : "WhatsApp chat"}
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
                          due {t.dueDate}
                        </Pill>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="font-semibold text-slate-900">{m.isAi ? "Recent Conversation" : "Recent WhatsApp"}</h2>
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
