"use client";

import { useMemo, useState } from "react";
import {
  Banknote,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clapperboard,
  FolderKanban,
  ListChecks,
  MessageCircle,
  Sparkles,
  TrendingUp,
  Video,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDay } from "@/lib/time";
import type { PortalTask, PortalView } from "@/lib/portal";
import type { MoneyTotal } from "@/lib/money";
import VideoRoom from "./VideoRoom";

type Tab = "work" | "money" | "call" | "clips" | "report";

const TABS: Array<{ id: Tab; label: string; icon: typeof ListChecks }> = [
  { id: "work", label: "Work", icon: ListChecks },
  { id: "money", label: "Money", icon: Banknote },
  { id: "call", label: "Call", icon: Video },
  { id: "clips", label: "Clips", icon: Clapperboard },
  { id: "report", label: "Report", icon: TrendingUp },
];

const STATUS_WORD: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
};

const chips = (value: string) =>
  value === "done"
    ? "bg-emerald-50 text-emerald-700"
    : value === "blocked"
      ? "bg-rose-50 text-rose-700"
      : value === "in_progress"
        ? "bg-violet-50 text-violet-700"
        : "bg-slate-100 text-slate-600";

const money = (totals: MoneyTotal[], fallback = "—") =>
  totals.length === 0 ? fallback : totals.map((t) => `${t.symbol}${t.amount.toLocaleString("en-US")}`).join(" + ");

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60_000);
  if (mins < 60) return mins <= 1 ? "just now" : `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

function TaskRow({ task, today }: { task: PortalTask; today: string }) {
  const [open, setOpen] = useState(false);
  const late = task.status !== "done" && task.dueDate && task.dueDate < today;
  const dueToday = task.status !== "done" && task.dueDate === today;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <button
        onClick={() => setOpen(!open)}
        className="flex w-full items-start gap-3 text-left"
      >
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-slate-900">{task.title}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {[task.projectName, task.clientName].filter(Boolean).join(" · ") ||
              "No project"}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                chips(task.status),
              )}
            >
              {STATUS_WORD[task.status] ?? task.status}
            </span>
            {task.dueDate && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-medium",
                  late
                    ? "bg-rose-50 text-rose-700"
                    : dueToday
                      ? "bg-amber-50 text-amber-700"
                      : "bg-slate-100 text-slate-600",
                )}
              >
                {late ? "Was due " : "Due "}
                {formatDay(task.dueDate)}
              </span>
            )}
            {(task.priority === "high" || task.priority === "urgent") && (
              <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-white">
                {task.priority === "urgent" ? "Urgent" : "High"}
              </span>
            )}
          </div>
        </div>
        <ChevronRight
          className={cn(
            "mt-1 size-4 shrink-0 text-slate-400 transition",
            open && "rotate-90",
          )}
        />
      </button>
      {open && (
        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-sm text-slate-600">
          <p className="whitespace-pre-line">
            {task.description || "No notes on this one yet."}
          </p>
          {task.completedDate && (
            <p className="text-xs text-slate-500">
              Finished {formatDay(task.completedDate)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: React.ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-700">
        {title}
        {typeof count === "number" && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
            {count}
          </span>
        )}
      </h3>
      {children}
    </section>
  );
}

export default function PortalApp({ view }: { view: PortalView }) {
  const [tab, setTab] = useState<Tab>("work");
  const [playing, setPlaying] = useState<string | null>(null);

  const first = view.member.name.trim().split(/\s+/)[0] || view.member.name;
  const open = useMemo(
    () => view.tasks.filter((t) => t.status !== "done"),
    [view.tasks],
  );
  const overdue = open.filter((t) => t.dueDate && t.dueDate < view.today);
  const dueToday = open.filter((t) => t.dueDate === view.today);
  const upcoming = open.filter((t) => t.dueDate && t.dueDate > view.today);
  const undated = open.filter((t) => !t.dueDate);
  const done = view.tasks.filter((t) => t.status === "done").slice(0, 8);
  const ownerWa = view.ownerPhone.replace(/[^\d]/g, "");
  const report = view.report;

  return (
    <div className="min-h-dvh bg-slate-50 pb-24 text-slate-900">
      <header className="bg-gradient-to-br from-violet-700 via-violet-600 to-indigo-600 px-4 pb-6 pt-6 text-white sm:px-6">
        <div className="mx-auto max-w-3xl">
          <p className="text-xs font-medium uppercase tracking-wide text-white/70">
            {view.companyName} · private link for {view.member.name}
          </p>
          <h1 className="mt-1 text-2xl font-semibold">Hi {first}</h1>
          <p className="mt-1 text-sm text-white/80">
            {open.length} open {open.length === 1 ? "task" : "tasks"}
            {overdue.length > 0 && `, ${overdue.length} behind`}
            {view.paymentTotals.pending &&
              ` · ${view.paymentTotals.pending} pending payment`}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {view.member.role && (
              <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
                {view.member.role}
              </span>
            )}
            {view.member.department && (
              <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
                {view.member.department}
              </span>
            )}
            {ownerWa && (
              <a
                href={`https://wa.me/${ownerWa}?text=${encodeURIComponent(`Hi ${view.ownerName}, it is ${first}.`)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-semibold text-violet-700"
              >
                <MessageCircle className="size-3.5" /> Message{" "}
                {view.ownerName.split(/\s+/)[0] || "the boss"}
              </a>
            )}
          </div>
        </div>
      </header>

      <nav className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-2 backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-3xl gap-1 overflow-x-auto py-1.5">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition",
                tab === t.id
                  ? "bg-violet-600 text-white"
                  : "text-slate-600 hover:bg-slate-100",
              )}
            >
              <t.icon className="size-4" />
              {t.label}
            </button>
          ))}
        </div>
      </nav>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-5 sm:px-6">
        {tab === "work" && (
          <>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: "Open", value: open.length, tone: "text-slate-900" },
                {
                  label: "Behind",
                  value: overdue.length,
                  tone: "text-rose-600",
                },
                {
                  label: "Done this week",
                  value: report.weekDone,
                  tone: "text-emerald-600",
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-slate-200 bg-white p-3 text-center"
                >
                  <p className={cn("text-2xl font-semibold", stat.tone)}>
                    {stat.value}
                  </p>
                  <p className="text-[11px] text-slate-500">{stat.label}</p>
                </div>
              ))}
            </div>

            <Section title="Behind schedule" count={overdue.length}>
              {overdue.map((t) => (
                <TaskRow key={t.id} task={t} today={view.today} />
              ))}
            </Section>
            <Section title="Due today" count={dueToday.length}>
              {dueToday.map((t) => (
                <TaskRow key={t.id} task={t} today={view.today} />
              ))}
            </Section>
            <Section title="Coming up" count={upcoming.length}>
              {upcoming.map((t) => (
                <TaskRow key={t.id} task={t} today={view.today} />
              ))}
            </Section>
            <Section title="No date yet" count={undated.length}>
              {undated.map((t) => (
                <TaskRow key={t.id} task={t} today={view.today} />
              ))}
            </Section>
            {open.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <CheckCircle2 className="mx-auto size-8 text-emerald-500" />
                <p className="mt-2 font-medium">Nothing open right now</p>
                <p className="text-sm text-slate-500">
                  New work will land here the moment it is assigned.
                </p>
              </div>
            )}

            <Section title="Recently finished" count={done.length}>
              {done.map((t) => (
                <TaskRow key={t.id} task={t} today={view.today} />
              ))}
            </Section>

            {view.projects.length > 0 && (
              <section className="space-y-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                  <FolderKanban className="size-4" /> Projects you are on
                </h3>
                {view.projects.map((p) => {
                  const total = p.counts.total || 0;
                  const finished = p.counts.done || 0;
                  const percent = total
                    ? Math.round((finished / total) * 100)
                    : 0;
                  return (
                    <div
                      key={p.id}
                      className="rounded-xl border border-slate-200 bg-white p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{p.name}</p>
                          <p className="text-xs text-slate-500">
                            {p.clientName ?? "Internal"}
                            {p.dueDate ? ` · due ${formatDay(p.dueDate)}` : ""}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                            chips(p.status),
                          )}
                        >
                          {STATUS_WORD[p.status] ?? p.status}
                        </span>
                      </div>
                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-violet-500"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500">
                        {finished} of {total} tasks done
                        {p.milestonesTotal
                          ? ` · ${p.milestonesDone}/${p.milestonesTotal} milestones`
                          : ""}
                      </p>
                    </div>
                  );
                })}
              </section>
            )}
          </>
        )}

        {tab === "money" && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Paid so far
                </p>
                <p className="mt-1 text-xl font-semibold text-emerald-600">
                  {money(view.paymentTotals.paid)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Pending
                </p>
                <p className="mt-1 text-xl font-semibold text-amber-600">
                  {money(view.paymentTotals.pending)}
                </p>
              </div>
            </div>
            {view.payments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <Banknote className="mx-auto size-8 text-slate-400" />
                <p className="mt-2 font-medium">No payments logged yet</p>
                <p className="text-sm text-slate-500">
                  Every payment tied to your tasks shows up here.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {view.payments.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-200 bg-white p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold">{p.amount}</p>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-medium",
                          p.status === "paid"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-700",
                        )}
                      >
                        {p.status === "paid" ? "Paid" : "Pending"}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {p.taskTitle ?? (p.note || "General payment")}
                    </p>
                    <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                      <CalendarDays className="size-3.5" />
                      {p.paidAt
                        ? `Paid ${formatDay(p.paidAt)}`
                        : `Logged ${formatDay(p.createdAt.slice(0, 10))}`}
                    </p>
                    {p.taskTitle && p.note && (
                      <p className="mt-1 text-xs text-slate-500">{p.note}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === "call" && (
          <div className="space-y-3">
            <VideoRoom
              room={view.callRoom}
              name={view.member.name}
              hint={`Opens a private room with ${view.ownerName || "your manager"}. Nobody else can join it.`}
            />
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
              <p className="font-medium text-slate-900">How the call works</p>
              <p className="mt-1">
                Tap join and allow the camera once.{" "}
                {view.ownerName || "Your manager"} opens the same room from the
                dashboard, and the two of you see and hear each other directly.
                If the room still says waiting, send a quick WhatsApp so they
                know you are ready.
              </p>
            </div>
          </div>
        )}

        {tab === "clips" && (
          <div className="space-y-2">
            {view.recordings.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <Clapperboard className="mx-auto size-8 text-slate-400" />
                <p className="mt-2 font-medium">No recordings for you yet</p>
                <p className="text-sm text-slate-500">
                  Only clips assigned to you appear on this page.
                </p>
              </div>
            ) : (
              view.recordings.map((r) => (
                <div
                  key={r.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  <div className="flex items-center gap-3 p-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600">
                      <Clapperboard className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{r.name}</p>
                      <p className="text-xs text-slate-500">
                        {Math.floor(r.durationSec / 60)}:
                        {String(r.durationSec % 60).padStart(2, "0")} ·{" "}
                        {timeAgo(r.createdAt)}
                      </p>
                    </div>
                    <button
                      onClick={() => setPlaying(playing === r.id ? null : r.id)}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
                    >
                      {playing === r.id ? "Close" : "Watch"}
                    </button>
                  </div>
                  {playing === r.id && (
                    <video
                      controls
                      autoPlay
                      src={`/api/m/${view.token}/recordings/${r.id}`}
                      className="aspect-video w-full bg-black"
                    />
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === "report" && (
          <>
            <div className="grid grid-cols-2 gap-2">
              {[
                {
                  label: "Done this week",
                  value: String(report.weekDone),
                  tone: "text-emerald-600",
                },
                {
                  label: "Done in 30 days",
                  value: String(report.monthDone),
                  tone: "text-slate-900",
                },
                {
                  label: "Open now",
                  value: String(report.openNow),
                  tone: "text-violet-600",
                },
                {
                  label: "On time",
                  value:
                    report.onTimeRate == null ? "—" : `${report.onTimeRate}%`,
                  tone:
                    report.onTimeRate != null && report.onTimeRate < 70
                      ? "text-rose-600"
                      : "text-slate-900",
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-slate-200 bg-white p-3"
                >
                  <p className={cn("text-2xl font-semibold", stat.tone)}>
                    {stat.value}
                  </p>
                  <p className="text-[11px] text-slate-500">{stat.label}</p>
                </div>
              ))}
            </div>

            {report.kudos.length > 0 && (
              <section className="space-y-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                  <Sparkles className="size-4" /> Praise from the team
                </h3>
                {report.kudos.map((k, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
                  >
                    <p>{k.reason}</p>
                    <p className="mt-1 text-xs text-amber-700">
                      {k.fromName} · {timeAgo(k.createdAt)}
                    </p>
                  </div>
                ))}
              </section>
            )}

            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-700">
                Your recent updates
              </h3>
              {report.updates.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
                  No daily updates logged in the last two weeks.
                </p>
              ) : (
                report.updates.map((u) => (
                  <div
                    key={u.date}
                    className="rounded-xl border border-slate-200 bg-white p-3"
                  >
                    <p className="text-xs font-medium text-slate-500">
                      {formatDay(u.date)}
                    </p>
                    {u.completed && (
                      <p className="mt-1 text-sm text-slate-700">
                        Finished: {u.completed}
                      </p>
                    )}
                    {u.inProgress && (
                      <p className="mt-1 text-sm text-slate-600">
                        Working on: {u.inProgress}
                      </p>
                    )}
                    {u.blockers && (
                      <p className="mt-1 text-sm text-rose-600">
                        Held up by: {u.blockers}
                      </p>
                    )}
                  </div>
                ))
              )}
            </section>
          </>
        )}
      </main>

      <footer className="mx-auto max-w-3xl px-4 pb-6 text-center text-xs text-slate-400 sm:px-6">
        This page is yours alone. Do not share the link — it opens your tasks,
        payments and clips.
      </footer>
    </div>
  );
}
