"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  CalendarDays,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  Clapperboard,
  Clock,
  Flag,
  FolderKanban,
  ListChecks,
  MessageCircle,
  Milestone,
  Paperclip,
  Play,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Video,
  Wallet,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { addDays, formatDay, greetingFor } from "@/lib/time";
import { readLocal, writeLocal } from "@/lib/storage";
import { jobTitleOf } from "@/lib/job-title";
import { CHAT_SEEN_KEY } from "@/lib/chat-client";
import MemberPerformance from "@/components/MemberPerformance";
import type { PortalProject, PortalTask, PortalView } from "@/lib/portal";
import type { MoneyTotal } from "@/lib/money";
import AvatarPicker from "./AvatarPicker";
import { BrandMark, LinkText } from "./ui";

// The call room and the chat only load when their tab is opened: a teammate who comes for
// their tasks on mobile data should not download the video code first.
const VideoRoom = dynamic(() => import("./VideoRoom"), { ssr: false, loading: () => <TabLoading /> });
const TeamChat = dynamic(() => import("@/components/TeamChat"), { ssr: false, loading: () => <TabLoading /> });

function TabLoading() {
  return (
    <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 text-sm text-slate-400">
      <span className="size-4 animate-spin rounded-full border-2 border-slate-300 border-t-brand-500" />
      <span className="ml-2">Loading…</span>
    </div>
  );
}

type Tab = "work" | "money" | "chat" | "call" | "clips" | "report";

const TABS: Array<{ id: Tab; label: string; icon: typeof ListChecks }> = [
  { id: "work", label: "Work", icon: ListChecks },
  { id: "money", label: "Money", icon: Banknote },
  { id: "chat", label: "Team chat", icon: MessageCircle },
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

const STATUS_STYLES: Record<string, string> = {
  todo: "bg-slate-100 text-slate-600",
  in_progress: "bg-brand-50 text-brand-700",
  blocked: "bg-rose-50 text-rose-700",
  done: "bg-emerald-50 text-emerald-700",
};

/** The round marker on the left of a task card, filled by status. */
const STATUS_DOT: Record<string, string> = {
  todo: "border-slate-300 bg-white",
  in_progress: "border-brand-500 bg-brand-500/15",
  blocked: "border-rose-500 bg-rose-500/15",
  done: "border-emerald-500 bg-emerald-500 text-white",
};

const PROJECT_STATUS_WORD: Record<string, string> = {
  planned: "Planned",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  archived: "Archived",
};

const HEALTH_STYLES: Record<string, string> = {
  on_track: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  at_risk: "bg-amber-50 text-amber-700 ring-amber-200",
  off_track: "bg-rose-50 text-rose-700 ring-rose-200",
  done: "bg-slate-100 text-slate-600 ring-slate-200",
  not_started: "bg-slate-100 text-slate-500 ring-slate-200",
};

const UPDATE_STYLES: Record<string, string> = {
  "On Track": "bg-emerald-50 text-emerald-700",
  "In Progress": "bg-sky-50 text-sky-700",
  Blocked: "bg-rose-50 text-rose-700",
  Completed: "bg-brand-50 text-brand-700",
};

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


function dueInfo(task: PortalTask, today: string) {
  if (!task.dueDate) return null;
  const late = task.status !== "done" && task.dueDate < today;
  const dueToday = task.status !== "done" && task.dueDate === today;
  return {
    late,
    label: late ? `Was due ${formatDay(task.dueDate)}` : dueToday ? "Due today" : `Due ${formatDay(task.dueDate)}`,
    cls: late ? "bg-rose-50 text-rose-700" : dueToday ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600",
  };
}

function TaskCard({ task, today, focus = false }: { task: PortalTask; today: string; focus?: boolean }) {
  const [open, setOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  // Arrived here through a link to this task (from WhatsApp): show it expanded and in view.
  useEffect(() => {
    if (!focus) return;
    void Promise.resolve().then(() => {
      setOpen(true);
      cardRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }, [focus]);
  const due = dueInfo(task, today);
  const done = task.status === "done";
  const context = [task.projectName, task.clientName].filter(Boolean).join(" · ");
  return (
    <div
      ref={cardRef}
      className={cn(
        "overflow-hidden rounded-xl border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition",
        due?.late ? "border-rose-200" : "border-slate-200",
        open && "ring-1 ring-brand-200",
        focus && "ring-2 ring-brand-300",
      )}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 p-3.5 text-left"
      >
        <span
          className={cn(
            "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2",
            STATUS_DOT[task.status] ?? STATUS_DOT.todo,
          )}
        >
          {done && <CheckCheck className="size-3" />}
          {task.status === "blocked" && <span className="text-[10px] font-bold leading-none text-rose-600">!</span>}
        </span>

        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "break-words text-sm font-medium leading-snug",
              done ? "text-slate-400 line-through" : "text-slate-900",
            )}
          >
            {task.title}
          </p>
          {context && (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
              <FolderKanban className="size-3 shrink-0" />
              <span className="truncate">{context}</span>
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                STATUS_STYLES[task.status] ?? "bg-slate-100 text-slate-600",
              )}
            >
              {STATUS_WORD[task.status] ?? task.status}
            </span>
            {due && (
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", due.cls)}>{due.label}</span>
            )}
            {(task.priority === "urgent" || task.priority === "high") && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  task.priority === "urgent" ? "bg-rose-600 text-white" : "bg-amber-100 text-amber-800",
                )}
              >
                <Flag className="size-3" /> {task.priority === "urgent" ? "Urgent" : "High priority"}
              </span>
            )}
          </div>
        </div>

        <ChevronRight className={cn("mt-1 size-4 shrink-0 text-slate-300 transition-transform", open && "rotate-90")} />
      </button>

      {open && (
        <div className="border-t border-slate-100 px-3.5 py-3">
          <p className="whitespace-pre-line text-sm leading-relaxed text-slate-600">
            {task.description ? <LinkText text={task.description} /> : "No notes on this one yet."}
          </p>
          {task.resources && task.resources.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {task.resources.map((r) => (
                <li key={r.url}>
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-600 hover:border-slate-300 hover:text-slate-800"
                  >
                    <Paperclip className="size-3" />
                    {r.title}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {task.completedDate && (
            <p className="mt-2 flex items-center gap-1 text-xs font-medium text-emerald-600">
              <CheckCircle2 className="size-3.5" /> Finished {formatDay(task.completedDate)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ProjectCard({ p }: { p: PortalProject }) {
  const total = p.counts.total || 0;
  const finished = p.counts.done || 0;
  const percent = total ? Math.round((finished / total) * 100) : 0;
  const health = p.health?.level ?? "not_started";
  const bar =
    health === "off_track" ? "bg-rose-500" : health === "at_risk" ? "bg-amber-500" : "bg-brand-500";
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{p.name}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {p.clientName ?? "Internal"}
            {p.status !== "active" && p.status !== "completed" ? ` · ${PROJECT_STATUS_WORD[p.status] ?? p.status}` : ""}
            {p.dueDate ? ` · due ${formatDay(p.dueDate)}` : ""}
          </p>
        </div>
        {p.health && (
          <span
            title={p.health.reason}
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
              HEALTH_STYLES[health] ?? HEALTH_STYLES.not_started,
            )}
          >
            {p.health.label}
          </span>
        )}
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className={cn("h-full rounded-full", bar)} style={{ width: `${percent}%` }} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
        <span>
          <span className="font-semibold text-slate-700">{finished}</span> of {total} tasks done
        </span>
        {p.milestonesTotal > 0 && (
          <span className="inline-flex items-center gap-1">
            <Milestone className="size-3" /> {p.milestonesDone}/{p.milestonesTotal} milestones
          </span>
        )}
        {p.counts.overdue > 0 && <span className="font-medium text-rose-600">{p.counts.overdue} overdue</span>}
      </div>
    </div>
  );
}

function Section({
  title,
  count,
  dot,
  children,
}: {
  title: string;
  count: number;
  dot?: string;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 px-0.5 text-sm font-semibold text-slate-800">
        {dot && <span className={cn("size-2 rounded-full", dot)} />}
        {title}
        <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-500">{count}</span>
      </h3>
      {children}
    </section>
  );
}

function EmptyCard({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">{icon}</span>
      <p className="mt-3 text-sm font-semibold text-slate-800">{title}</p>
      <p className="mt-1 text-sm text-slate-500">{text}</p>
    </div>
  );
}

export default function PortalApp({ view }: { view: PortalView }) {
  const [tab, setTab] = useState<Tab>("work");
  // New team chat lines since this browser last read them; shows on the tab until the chat is opened.
  const [chatUnread, setChatUnread] = useState(0);
  const [playing, setPlaying] = useState<string | null>(null);
  // `?task=<id>` (a link from a WhatsApp task notice) opens the portal on that task.
  const [focusId, setFocusId] = useState<number | null>(null);

  // The page is reopened daily — land back on the tab this teammate was last on, unless the link
  // asks for a specific task (which lives on the work tab) or for a tab by name (`?tab=chat`,
  // from the WhatsApp copy of a team chat post).
  useEffect(() => {
    void Promise.resolve().then(() => {
      const params = new URLSearchParams(window.location.search);
      const linked = Number(params.get("task"));
      if (Number.isInteger(linked) && linked > 0) {
        setFocusId(linked);
        return;
      }
      const wanted = params.get("tab");
      if (wanted === "work" || wanted === "money" || wanted === "chat" || wanted === "call" || wanted === "clips" || wanted === "report") {
        setTab(wanted);
        writeLocal("chitti:portal-tab", wanted);
        return;
      }
      const stored = readLocal("chitti:portal-tab");
      if (stored === "work" || stored === "money" || stored === "chat" || stored === "call" || stored === "clips" || stored === "report") {
        setTab(stored);
      }
    });
  }, []);
  useEffect(() => {
    writeLocal("chitti:portal-tab", tab);
  }, [tab]);

  const first = view.member.name.trim().split(/\s+/)[0] || view.member.name;
  // While another tab is open, look for new chat lines every half minute (only while the
  // page is on screen); the chat tab itself keeps count of what was read.
  useEffect(() => {
    if (tab === "chat") return;
    let alive = true;
    const check = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const since = Number(readLocal(CHAT_SEEN_KEY)) || 0;
        const res = await fetch(`/api/m/${view.token}/chat?since=${since}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { messages: unknown[] };
        if (alive) setChatUnread(data.messages.length);
      } catch {
        // offline: the next tick tries again
      }
    };
    void Promise.resolve().then(check);
    const timer = setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [tab, view.token]);

  const ownerFirst = view.ownerName.trim().split(/\s+/)[0] || "your manager";
  const open = useMemo(
    () => view.tasks.filter((t) => t.status !== "done"),
    [view.tasks],
  );
  const overdue = open.filter((t) => t.dueDate && t.dueDate < view.today);
  const dueToday = open.filter((t) => t.dueDate === view.today);
  const upcoming = open.filter((t) => t.dueDate && t.dueDate > view.today);
  const undated = open.filter((t) => !t.dueDate);
  const done = view.tasks.filter((t) => t.status === "done").slice(0, 6);
  const ownerWa = view.ownerPhone.replace(/[^\d]/g, "");
  const report = view.report;
  const perf = view.performance;

  // The daily report form. Prefilled with today's update if one already landed — from this
  // form or from a WhatsApp reply — so "edit" starts from what the manager has already read.
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);
  const [reportSaving, setReportSaving] = useState(false);
  const [reportSaved, setReportSaved] = useState(false);
  const [reportError, setReportError] = useState("");
  const todayUpdate = report.updates.find((u) => u.date === view.today);
  const [reportStatus, setReportStatus] = useState<string>(todayUpdate?.status ?? "On Track");
  const [reportCompleted, setReportCompleted] = useState(todayUpdate && todayUpdate.completed !== "None" ? todayUpdate.completed : "");
  const [reportInProgress, setReportInProgress] = useState(todayUpdate && todayUpdate.inProgress !== "None" ? todayUpdate.inProgress : "");
  const [reportBlockers, setReportBlockers] = useState(todayUpdate && todayUpdate.blockers !== "None" ? todayUpdate.blockers : "");
  // The work itself, by name: what closed this week and what is still open.
  const weekFinished = useMemo(() => {
    const weekAgo = addDays(view.today, -7);
    return view.tasks
      .filter((t) => t.status === "done" && t.completedDate && t.completedDate >= weekAgo)
      .sort((a, b) => ((a.completedDate ?? "") < (b.completedDate ?? "") ? 1 : -1))
      .slice(0, 10);
  }, [view.tasks, view.today]);

  const submitReport = async (e: FormEvent) => {
    e.preventDefault();
    setReportSaving(true);
    setReportError("");
    try {
      const res = await fetch(`/api/m/${view.token}/updates`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          status: reportStatus,
          completed: reportCompleted,
          inProgress: reportInProgress,
          blockers: reportBlockers,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setReportError(data.error || "Could not send your report — please try again.");
        return;
      }
      setReportSaved(true);
      // Keep the form up through the confirmation: without this, the refresh flips
      // reportedToday and the form folds away before "Saved" can ever be seen.
      setFormOpen(true);
      window.setTimeout(() => setReportSaved(false), 4000);
      // The page is server-rendered from the portal loader, so a refresh brings the new
      // report, the streak and the owner's "who has not updated" list all in step.
      router.refresh();
    } catch {
      setReportError("Could not reach the server — check your connection and try again.");
    } finally {
      setReportSaving(false);
    }
  };
  const roleLine = [view.member.role, view.member.department].filter(Boolean).join(" · ");
  // Greeting follows the teammate's own clock. The server cannot know that clock, so the first
  // frame says Hello and the real greeting arrives once the page is running on their phone.
  const [minutes, setMinutes] = useState<number | null>(null);
  useEffect(() => {
    void Promise.resolve().then(() => {
      const now = new Date();
      setMinutes(now.getHours() * 60 + now.getMinutes());
    });
  }, []);

  return (
    <div className="min-h-dvh bg-slate-50 pb-16 text-slate-900">
      <header className="relative overflow-hidden bg-gradient-to-br from-brand-800 via-brand-600 to-indigo-500 px-4 pb-14 pt-5 text-white sm:px-6">
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 size-64 rounded-full bg-white/10 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-16 size-56 rounded-full bg-indigo-300/20 blur-3xl" />

        <div className="relative mx-auto max-w-3xl">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <BrandMark size={9} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{view.companyName || "Your team"}</p>
                <p className="text-[11px] text-white/60">{formatDay(view.today)}</p>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/80 ring-1 ring-inset ring-white/15">
              <ShieldCheck className="size-3.5" /> Private page
            </span>
          </div>

          <div className="mt-6 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-[26px] font-semibold leading-tight tracking-tight" suppressHydrationWarning>
                {minutes === null ? "Hello" : greetingFor(minutes)}, {first}
              </h1>
              <p className="mt-1 text-sm text-white/75">{roleLine || "Here is everything on your plate."}</p>
            </div>
            <AvatarPicker
              name={view.member.name}
              src={view.member.avatar}
              size="xl"
              saveUrl={`/api/m/${view.token}/profile`}
              titleAdd="Add your photo"
              titleChange="Change your photo"
            />
          </div>

          {ownerWa && (
            <a
              href={`https://wa.me/${ownerWa}?text=${encodeURIComponent(`Hi ${view.ownerName}, it is ${first}.`)}`}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-brand-700 shadow-sm transition active:scale-[0.98]"
            >
              <MessageCircle className="size-4" /> Message {ownerFirst}
            </a>
          )}
        </div>
      </header>

      {/* The strip tucks under the hero, so the numbers are the first thing after the greeting. */}
      <div className="relative z-10 mx-auto -mt-9 grid max-w-3xl grid-cols-3 gap-2 px-4 sm:px-6">
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Open</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{open.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
            <CalendarClock className="size-3 text-amber-500" /> Due today
          </p>
          <p className={cn("mt-1 text-2xl font-semibold tracking-tight", dueToday.length ? "text-amber-600" : "text-slate-900")}>
            {dueToday.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
            <CheckCheck className="size-3 text-emerald-500" /> Done this week
          </p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-emerald-600">{report.weekDone}</p>
        </div>
      </div>

      <nav className="sticky top-0 z-20 mt-4 border-b border-slate-200/80 bg-slate-50/90 backdrop-blur">
        <div className="mx-auto flex max-w-3xl gap-1 overflow-x-auto px-3 py-2 sm:px-6">
          {TABS.map((t) => {
            const active = tab === t.id;
            const badge =
              t.id === "work" && overdue.length > 0 ? overdue.length : t.id === "chat" && chatUnread > 0 ? chatUnread : null;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  if (t.id === "chat") setChatUnread(0);
                }}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition",
                  active ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-white hover:text-slate-900",
                )}
              >
                <t.icon className="size-4" />
                {t.label}
                {badge !== null && (
                  <span
                    className={cn(
                      "ml-0.5 rounded-full px-1.5 py-px text-[10px] font-bold",
                      active ? "bg-white/20 text-white" : t.id === "chat" ? "bg-brand-600 text-white" : "bg-rose-100 text-rose-700",
                    )}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-5 sm:px-6">
        {tab === "work" && (
          <>
            {overdue.length > 0 && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-rose-900">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-500" />
                <p className="text-sm leading-relaxed">
                  <span className="font-semibold">
                    {overdue.length} {overdue.length === 1 ? "task is" : "tasks are"} behind schedule.
                  </span>{" "}
                  These were due before today — let {ownerFirst} know on WhatsApp as soon as they move.
                </p>
              </div>
            )}

            {open.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
                <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-500 ring-1 ring-emerald-100">
                  <CheckCircle2 className="size-6" />
                </span>
                <p className="mt-3 text-sm font-semibold text-slate-800">Nothing open right now</p>
                <p className="mt-1 text-sm text-slate-500">New work lands here the moment it is assigned to you.</p>
              </div>
            ) : (
              <>
                <Section title="Behind schedule" count={overdue.length} dot="bg-rose-500">
                  {overdue.map((t) => (
                    <TaskCard key={t.id} task={t} today={view.today} focus={focusId === t.id} />
                  ))}
                </Section>
                <Section title="Due today" count={dueToday.length} dot="bg-amber-500">
                  {dueToday.map((t) => (
                    <TaskCard key={t.id} task={t} today={view.today} focus={focusId === t.id} />
                  ))}
                </Section>
                <Section title="Coming up" count={upcoming.length} dot="bg-sky-500">
                  {upcoming.map((t) => (
                    <TaskCard key={t.id} task={t} today={view.today} focus={focusId === t.id} />
                  ))}
                </Section>
                <Section title="No date yet" count={undated.length} dot="bg-slate-300">
                  {undated.map((t) => (
                    <TaskCard key={t.id} task={t} today={view.today} focus={focusId === t.id} />
                  ))}
                </Section>
              </>
            )}

            {view.projects.length > 0 && (
              <section className="space-y-2">
                <h3 className="flex items-center gap-2 px-0.5 text-sm font-semibold text-slate-800">
                  <FolderKanban className="size-4 text-brand-600" /> Projects you are on
                  <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                    {view.projects.length}
                  </span>
                </h3>
                {view.projects.map((p) => (
                  <ProjectCard key={p.id} p={p} />
                ))}
              </section>
            )}

            <Section title="Recently finished" count={done.length} dot="bg-emerald-500">
              {done.map((t) => (
                <TaskCard key={t.id} task={t} today={view.today} focus={focusId === t.id} />
              ))}
            </Section>
          </>
        )}

        {tab === "chat" && (
          <TeamChat
            loadUrl={`/api/m/${view.token}/chat`}
            actionBase={`/api/m/${view.token}/chat/`}
            imageBase={`/api/m/${view.token}/chat/image/`}
            viewer={{ kind: "member", id: view.member.id, name: view.member.name, role: jobTitleOf(view.member) }}
            compact
          />
        )}

        {tab === "money" && (
          <>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="grid grid-cols-2 divide-x divide-slate-100">
                <div className="p-4">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                    <Wallet className="size-3.5" /> Paid so far
                  </p>
                  <p className="mt-1.5 text-xl font-semibold tracking-tight text-emerald-600">
                    {money(view.paymentTotals.paid)}
                  </p>
                </div>
                <div className="p-4">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                    <Clock className="size-3.5" /> Pending
                  </p>
                  <p className="mt-1.5 text-xl font-semibold tracking-tight text-amber-600">
                    {money(view.paymentTotals.pending)}
                  </p>
                </div>
              </div>
              {view.paymentTotals.count > 0 && (
                <p className="border-t border-slate-100 bg-slate-50/60 px-4 py-2 text-xs text-slate-500">
                  {view.paymentTotals.count} {view.paymentTotals.count === 1 ? "payment" : "payments"} logged against
                  your work.
                </p>
              )}
            </div>

            {view.payments.length === 0 ? (
              <EmptyCard
                icon={<Banknote className="size-6" />}
                title="No payments logged yet"
                text="Every payment tied to your tasks shows up here."
              />
            ) : (
              <div className="space-y-2">
                {view.payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                  >
                    <span
                      className={cn(
                        "grid size-9 shrink-0 place-items-center rounded-lg",
                        p.status === "paid" ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600",
                      )}
                    >
                      <Banknote className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-slate-900">{p.amount}</p>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                            p.status === "paid" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
                          )}
                        >
                          {p.status === "paid" ? "Paid" : "Pending"}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-sm text-slate-600">
                        {p.taskTitle ?? p.note ?? "General payment"}
                      </p>
                      <p className="mt-1 flex items-center gap-1 text-xs text-slate-400">
                        <CalendarDays className="size-3" />
                        {p.paidAt ? `Paid ${formatDay(p.paidAt)}` : `Logged ${formatDay(p.createdAt.slice(0, 10))}`}
                      </p>
                      {p.taskTitle && p.note && <p className="mt-1 text-xs text-slate-500">{p.note}</p>}
                    </div>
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
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-sm font-semibold text-slate-900">How the call works</p>
              <ol className="mt-3 space-y-2.5">
                {[
                  "Tap join and allow the camera and microphone once.",
                  `${ownerFirst === "your manager" ? "Your manager" : ownerFirst} opens the same room from the dashboard.`,
                  "You see and hear each other directly — nothing to install, on either side.",
                ].map((step, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm text-slate-600">
                    <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-50 text-[11px] font-bold text-brand-700 ring-1 ring-brand-100">
                      {i + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
              <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                Still waiting after a minute? Send a quick WhatsApp so they know you are ready.
              </p>
            </div>
          </div>
        )}

        {tab === "clips" && (
          <div className="space-y-2">
            {view.recordings.length === 0 ? (
              <EmptyCard
                icon={<Clapperboard className="size-6" />}
                title="No recordings for you yet"
                text="Only clips assigned to you appear on this page."
              />
            ) : (
              view.recordings.map((r) => (
                <div
                  key={r.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex items-center gap-3 p-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                      <Clapperboard className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900">{r.name}</p>
                      <p className="text-xs text-slate-500">
                        {Math.floor(r.durationSec / 60)}:{String(r.durationSec % 60).padStart(2, "0")} ·{" "}
                        {timeAgo(r.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPlaying(playing === r.id ? null : r.id)}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition active:scale-[0.98]",
                        playing === r.id ? "bg-slate-100 text-slate-600" : "bg-slate-900 text-white",
                      )}
                    >
                      {playing === r.id ? <X className="size-3.5" /> : <Play className="size-3.5" />}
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
            {/* The day's report, answered or not — the one thing this page is really for. */}
            <section className="space-y-2">
              {report.reportedToday ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                  <p className="text-sm font-medium text-emerald-800">
                    <CheckCheck className="mr-1.5 inline size-4 align-[-3px]" />
                    Today&apos;s report is in{report.updateStreak > 1 ? ` — ${report.updateStreak} days in a row` : ""}.
                  </p>
                  <button
                    type="button"
                    onClick={() => setFormOpen((v) => !v)}
                    className="text-xs font-medium text-emerald-700 underline-offset-2 hover:underline"
                  >
                    {formOpen ? "Close the form" : "Edit today's report"}
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <p className="text-sm font-medium text-amber-800">
                    You haven&apos;t reported today — a minute is enough.
                    {report.updateStreak > 1 ? ` Keep the ${report.updateStreak}-day streak going.` : ""}
                  </p>
                </div>
              )}

              {(formOpen || !report.reportedToday) && (
                <form onSubmit={submitReport} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-800">Today&apos;s report</h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Three lines is plenty — this is what your manager reads with the board.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(["On Track", "In Progress", "Blocked", "Completed"] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setReportStatus(s)}
                        className={cn(
                          "rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition",
                          reportStatus === s
                            ? "bg-slate-900 text-white ring-slate-900"
                            : "bg-white text-slate-600 ring-slate-200 hover:ring-slate-300",
                        )}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  <label className="block text-xs font-medium text-slate-600">
                    What did you finish?
                    <input
                      value={reportCompleted}
                      onChange={(e) => setReportCompleted(e.target.value)}
                      maxLength={300}
                      placeholder="Shipped the login fix, answered the client…"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-600">
                    What are you working on?
                    <input
                      value={reportInProgress}
                      onChange={(e) => setReportInProgress(e.target.value)}
                      maxLength={300}
                      placeholder="The resource flow, this week's invoice…"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-600">
                    Anything in the way? <span className="font-normal text-slate-400">optional</span>
                    <input
                      value={reportBlockers}
                      onChange={(e) => setReportBlockers(e.target.value)}
                      maxLength={300}
                      placeholder="Waiting on the client's copy…"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none"
                    />
                  </label>
                  {reportError && <p className="text-xs text-rose-600">{reportError}</p>}
                  <div className="flex items-center gap-3">
                    <button
                      type="submit"
                      disabled={reportSaving}
                      className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-60"
                    >
                      {reportSaving ? "Sending…" : "Send report"}
                    </button>
                    {reportSaved && (
                      <span role="status" className="text-xs font-medium text-emerald-600">
                        Saved — thank you.
                      </span>
                    )}
                  </div>
                </form>
              )}
            </section>

            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "Finished this week", value: String(report.weekDone), tone: "text-emerald-600" },
                { label: "Finished in 30 days", value: String(report.monthDone), tone: "text-slate-900" },
                { label: "Open now", value: String(report.openNow), tone: "text-brand-600" },
                {
                  label: "On time",
                  value: report.onTimeRate == null ? "—" : `${report.onTimeRate}%`,
                  tone: report.onTimeRate != null && report.onTimeRate < 70 ? "text-rose-600" : "text-slate-900",
                },
                {
                  label: "Reported (7 days)",
                  value: `${report.updatesThisWeek} of 7`,
                  tone: report.updatesThisWeek >= 5 ? "text-emerald-600" : "text-amber-600",
                },
                {
                  label: "Report streak",
                  value: `${report.updateStreak} ${report.updateStreak === 1 ? "day" : "days"}`,
                  tone: report.updateStreak >= 3 ? "text-emerald-600" : "text-slate-900",
                },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
                  <p className={cn("text-2xl font-semibold tracking-tight", stat.tone)}>{stat.value}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{stat.label}</p>
                </div>
              ))}
            </div>

            <MemberPerformance
              days={perf.days}
              response={perf.response}
              updates={perf.updates}
              progress={perf.progress}
              score={perf.score}
              onLeave={perf.onLeave}
              firstName={view.member.name.split(" ")[0]}
              self
            />

            {/* The work itself, by name: what closed this week and what is still open. */}
            {weekFinished.length > 0 && (
              <section className="space-y-2">
                <h3 className="flex items-center gap-2 px-0.5 text-sm font-semibold text-slate-800">
                  <CheckCircle2 className="size-4 text-emerald-500" /> Finished this week
                </h3>
                <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  {weekFinished.map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <p className="min-w-0 truncate text-sm text-slate-700">{t.title}</p>
                      <span className="shrink-0 text-xs text-slate-400">
                        {t.completedDate ? formatDay(t.completedDate) : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {open.length > 0 && (
              <section className="space-y-2">
                <h3 className="flex items-center gap-2 px-0.5 text-sm font-semibold text-slate-800">
                  <ListChecks className="size-4 text-brand-500" /> Still open
                  <span className="font-normal text-slate-400">
                    {open.length} {open.length === 1 ? "task" : "tasks"}
                  </span>
                </h3>
                <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  {open.slice(0, 8).map((t) => {
                    const d = dueInfo(t, view.today);
                    return (
                      <div key={t.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                        <p className="min-w-0 truncate text-sm text-slate-700">{t.title}</p>
                        {d && (
                          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", d.cls)}>
                            {d.label}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
                {open.length > 8 && (
                  <p className="px-1 text-xs text-slate-400">
                    +{open.length - 8} more — the Work tab has the full list.
                  </p>
                )}
              </section>
            )}

            {report.kudos.length > 0 && (
              <section className="space-y-2">
                <h3 className="flex items-center gap-2 px-0.5 text-sm font-semibold text-slate-800">
                  <Sparkles className="size-4 text-amber-500" /> Praise from the team
                </h3>
                {report.kudos.map((k, i) => (
                  <div key={i} className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                    <p className="text-sm text-amber-900">{k.reason}</p>
                    <p className="mt-1.5 text-xs text-amber-700/80">
                      {k.fromName} · {timeAgo(k.createdAt)}
                    </p>
                  </div>
                ))}
              </section>
            )}

            <section className="space-y-2">
              <h3 className="px-0.5 text-sm font-semibold text-slate-800">Your updates, day by day</h3>
              {report.updates.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
                  Nothing here yet — send today&apos;s report above and it will show up on this list.
                </p>
              ) : (
                report.updates.map((u) => (
                  <div
                    key={u.date}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-slate-500">{formatDay(u.date)}</p>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-medium",
                          UPDATE_STYLES[u.status] ?? "bg-slate-100 text-slate-600",
                        )}
                      >
                        {u.status}
                      </span>
                    </div>
                    <div className="mt-2 space-y-1 break-words text-sm">
                      {u.completed && (
                        <p className="text-slate-700">
                          <span className="font-medium">Finished:</span> {u.completed}
                        </p>
                      )}
                      {u.inProgress && (
                        <p className="text-slate-600">
                          <span className="font-medium">Working on:</span> {u.inProgress}
                        </p>
                      )}
                      {u.blockers && u.blockers !== "None" && (
                        <p className="text-rose-600">
                          <span className="font-medium">Held up by:</span> {u.blockers}
                        </p>
                      )}
                    </div>
                  </div>
                ))
              )}
            </section>
          </>
        )}
      </main>

      <footer className="mx-auto max-w-3xl px-4 pb-8 text-center sm:px-6">
        <p className="inline-flex items-start gap-1.5 text-xs text-slate-400">
          <ShieldCheck className="mt-px size-3.5 shrink-0" />
          <span>This page is yours alone — it opens your tasks, payments, clips and the team chat. Please don&apos;t share the link.</span>
        </p>
      </footer>
    </div>
  );
}
