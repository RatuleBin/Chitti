"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  Clock3,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { Avatar, Card, EmptyState, PageHeader, Pill, btn, inputCls } from "./ui";
import { PRIORITY_STYLES, TASK_STATUS_LABEL, TASK_STATUS_STYLES, cn } from "@/lib/utils";

type Status = "todo" | "in_progress" | "blocked" | "done";
type TaskRow = {
  id: number;
  title: string;
  description: string;
  assigneeId: number | null;
  assigneeName: string | null;
  clientId: number | null;
  clientName: string | null;
  status: Status;
  priority: string;
  dueDate: string | null;
  lastNote: string | null;
  updatedAt: string;
  createdBy: string;
};

type Draft = {
  id?: number;
  title: string;
  description: string;
  assigneeId: string;
  clientId: string;
  dueDate: string;
  priority: string;
  status: Status;
  notify: boolean;
};

const TABS: { key: "open" | Status | "all"; label: string }[] = [
  { key: "open", label: "Active" },
  { key: "todo", label: "To do" },
  { key: "in_progress", label: "In progress" },
  { key: "blocked", label: "Blocked" },
  { key: "done", label: "Done" },
];

const STATUS_ORDER: Status[] = ["todo", "in_progress", "blocked", "done"];

const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

const GROUPS = [
  { key: "overdue", label: "Overdue", dot: "bg-rose-500" },
  { key: "today", label: "Today", dot: "bg-amber-500" },
  { key: "tomorrow", label: "Tomorrow", dot: "bg-sky-500" },
  { key: "week", label: "Next 7 days", dot: "bg-indigo-400" },
  { key: "later", label: "Later", dot: "bg-slate-300" },
  { key: "none", label: "No due date", dot: "bg-slate-200" },
  { key: "done", label: "Completed", dot: "bg-emerald-500" },
] as const;

const dayDiff = (date: string, today: string) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

function bucketOf(t: TaskRow, today: string) {
  if (t.status === "done") return "done";
  if (!t.dueDate) return "none";
  const d = dayDiff(t.dueDate, today);
  if (d < 0) return "overdue";
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d <= 7) return "week";
  return "later";
}

const dueLabel = (t: TaskRow, today: string) => {
  if (!t.dueDate) return null;
  const d = dayDiff(t.dueDate, today);
  if (d === 0) return "Today";
  if (d === 1) return "Tomorrow";
  if (d === -1) return "Yesterday";
  if (d < -1) return `${Math.abs(d)}d overdue`;
  return new Date(`${t.dueDate}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
};

export default function TaskBoard({
  members,
  clients,
  today,
}: {
  members: { id: number; name: string }[];
  clients: { id: number; name: string }[];
  today: string;
}) {
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [tab, setTab] = useState<"open" | Status | "all">("open");
  const [search, setSearch] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [dueTodayOnly, setDueTodayOnly] = useState(false);
  const [sort, setSort] = useState<"due" | "priority" | "newest">("due");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickAssignee, setQuickAssignee] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMenu, setStatusMenu] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/tasks", { cache: "no-store" });
    if (res.ok) setTasks(((await res.json()) as { tasks: TaskRow[] }).tasks);
  }

  useEffect(() => {
    void Promise.resolve().then(load);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  async function quickAdd(e: FormEvent) {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    setQuickBusy(true);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: quickTitle.trim(),
          assigneeId: quickAssignee ? Number(quickAssignee) : null,
          priority: "medium",
          status: "todo",
          notify: true,
        }),
      });
      if (res.ok) {
        setQuickTitle("");
        setToast("Task added");
        await load();
      }
    } finally {
      setQuickBusy(false);
    }
  }

  async function setStatus(t: TaskRow, status: Status) {
    setStatusMenu(null);
    setTasks((prev) => prev?.map((x) => (x.id === t.id ? { ...x, status } : x)) ?? prev);
    await fetch(`/api/tasks/${t.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    setToast(status === "done" ? "Task completed" : `Moved to ${TASK_STATUS_LABEL[status].toLowerCase()}`);
    await load();
  }

  async function remove(t: TaskRow) {
    if (!confirm(`Delete task "${t.title}"?`)) return;
    setTasks((prev) => prev?.filter((x) => x.id !== t.id) ?? prev);
    await fetch(`/api/tasks/${t.id}`, { method: "DELETE" });
    setToast("Task deleted");
    await load();
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        ...editing,
        assigneeId: editing.assigneeId ? Number(editing.assigneeId) : null,
        clientId: editing.clientId ? Number(editing.clientId) : null,
        dueDate: editing.dueDate || null,
      };
      const res = await fetch(editing.id ? `/api/tasks/${editing.id}` : "/api/tasks", {
        method: editing.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      setEditing(null);
      setToast(editing.id ? "Task updated" : "Task created");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const all = tasks ?? [];
  const q = search.trim().toLowerCase();
  const openCount = all.filter((t) => t.status !== "done").length;
  const overdueCount = all.filter((t) => t.status !== "done" && t.dueDate && t.dueDate < today).length;
  const dueTodayCount = all.filter((t) => t.status !== "done" && t.dueDate === today).length;
  const blockedCount = all.filter((t) => t.status === "blocked").length;
  const doneCount = all.filter((t) => t.status === "done").length;
  const progress = all.length ? Math.round((doneCount / all.length) * 100) : 0;

  const filtered = all.filter((t) => {
    if (tab === "open" && t.status === "done") return false;
    if (tab !== "open" && tab !== "all" && t.status !== tab) return false;
    if (assigneeFilter !== "all") {
      if (assigneeFilter === "none" ? t.assigneeId !== null : t.assigneeId !== Number(assigneeFilter)) return false;
    }
    if (overdueOnly && !(t.status !== "done" && t.dueDate && t.dueDate < today)) return false;
    if (dueTodayOnly && t.dueDate !== today) return false;
    if (q) {
      return (
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        (t.assigneeName ?? "").toLowerCase().includes(q) ||
        (t.clientName ?? "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (sort === "priority") return (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
    if (sort === "newest") return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate.localeCompare(b.dueDate);
  });

  const groups =
    sort === "due"
      ? GROUPS.map((g) => ({ ...g, tasks: sorted.filter((t) => bucketOf(t, today) === g.key) })).filter(
          (g) => g.tasks.length > 0,
        )
      : [];

  const filtersActive = tab !== "open" || assigneeFilter !== "all" || overdueOnly || dueTodayOnly || q.length > 0;

  function clearFilters() {
    setTab("open");
    setAssigneeFilter("all");
    setOverdueOnly(false);
    setDueTodayOnly(false);
    setSearch("");
  }

  function renderRow(t: TaskRow) {
    const done = t.status === "done";
    const overdue = !done && t.dueDate && t.dueDate < today;
    const due = dueLabel(t, today);
    return (
      <div
        key={t.id}
        className={cn(
          "group relative flex items-start gap-3 px-4 py-3.5 transition sm:px-5",
          overdue ? "bg-rose-50/40 hover:bg-rose-50/70" : "hover:bg-slate-50/70",
        )}
      >
        <button
          type="button"
          onClick={() => setStatus(t, done ? "todo" : "done")}
          className={cn(
            "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border transition",
            done
              ? "border-emerald-600 bg-emerald-600 text-white"
              : "border-slate-300 bg-white hover:border-emerald-500 hover:bg-emerald-50",
          )}
          aria-label={done ? "Mark incomplete" : "Mark done"}
        >
          {done && <Check className="size-3.5" />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p
              className={cn(
                "min-w-0 text-sm font-medium leading-snug text-slate-900",
                done && "text-slate-400 line-through",
              )}
            >
              {t.title}
            </p>
            <div className="flex shrink-0 items-center gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:focus-within:opacity-100">
              <button
                onClick={() =>
                  setEditing({
                    id: t.id,
                    title: t.title,
                    description: t.description,
                    assigneeId: t.assigneeId ? String(t.assigneeId) : "",
                    clientId: t.clientId ? String(t.clientId) : "",
                    dueDate: t.dueDate ?? "",
                    priority: t.priority,
                    status: t.status,
                    notify: false,
                  })
                }
                className="grid size-7 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                title="Edit task"
              >
                <Pencil className="size-3.5" />
              </button>
              <button
                onClick={() => void remove(t)}
                className="grid size-7 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                title="Delete task"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          </div>

          {t.description && (
            <p className={cn("mt-0.5 line-clamp-1 text-xs text-slate-500", done && "text-slate-400")}>
              {t.description}
            </p>
          )}

          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <div className="relative">
              <button
                type="button"
                onClick={() => setStatusMenu(statusMenu === t.id ? null : t.id)}
                className={cn(
                  "inline-flex items-center gap-0.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset transition hover:brightness-[0.98]",
                  TASK_STATUS_STYLES[t.status],
                )}
                title="Change status"
              >
                {TASK_STATUS_LABEL[t.status]}
                <ChevronDown className="size-3 opacity-60" />
              </button>
              {statusMenu === t.id && (
                <>
                  <button
                    type="button"
                    className="fixed inset-0 z-10 cursor-default"
                    aria-label="Close menu"
                    onClick={() => setStatusMenu(null)}
                  />
                  <div className="absolute left-0 top-full z-20 mt-1 w-40 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                    {STATUS_ORDER.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => void setStatus(t, s)}
                        className={cn(
                          "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition hover:bg-slate-50",
                          s === t.status ? "text-slate-900" : "text-slate-600",
                        )}
                      >
                        {TASK_STATUS_LABEL[s]}
                        {s === t.status && <Check className="size-3.5 text-emerald-600" />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {(t.priority === "urgent" || t.priority === "high") && (
              <Pill className={PRIORITY_STYLES[t.priority]}>
                {t.priority === "urgent" ? <AlertTriangle className="size-3" /> : null}
                {t.priority}
              </Pill>
            )}

            {t.clientName && (
              <Pill className="bg-indigo-50 text-indigo-700 ring-indigo-200" title="Client">
                <Briefcase className="size-3" /> {t.clientName}
              </Pill>
            )}

            {due && (
              <Pill
                className={
                  overdue
                    ? "bg-rose-50 text-rose-700 ring-rose-200"
                    : t.dueDate === today
                      ? "bg-amber-50 text-amber-700 ring-amber-200"
                      : undefined
                }
                title={t.dueDate ?? undefined}
              >
                {overdue ? <Clock3 className="size-3" /> : <CalendarDays className="size-3" />} {due}
              </Pill>
            )}

            {t.assigneeName ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <Avatar name={t.assigneeName} size="sm" />
                {t.assigneeName.split(" ")[0]}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <UserRound className="size-3.5" /> Unassigned
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Tasks"
        description="Assign work, track progress and notify teammates on WhatsApp"
        actions={
          <button
            onClick={() =>
              setEditing({
                title: "",
                description: "",
                assigneeId: "",
                clientId: "",
                dueDate: "",
                priority: "medium",
                status: "todo",
                notify: true,
              })
            }
            className={btn.primary}
          >
            <Plus /> New task
          </button>
        }
      />

      {/* Progress + at a glance */}
      <Card className="p-4 sm:p-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">Overall progress</p>
            <p className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900">
              {doneCount}
              <span className="text-sm font-medium text-slate-400"> / {all.length} done</span>
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-400">{progress}%</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            {
              key: "open",
              label: "Open",
              value: openCount,
              icon: CircleDashed,
              tone: "text-sky-600 bg-sky-50",
              active: tab === "open" && !overdueOnly && !dueTodayOnly,
              onClick: () => {
                setTab("open");
                setOverdueOnly(false);
                setDueTodayOnly(false);
              },
            },
            {
              key: "overdue",
              label: "Overdue",
              value: overdueCount,
              icon: AlertTriangle,
              tone: overdueCount ? "text-rose-600 bg-rose-50" : "text-slate-500 bg-slate-100",
              active: overdueOnly,
              onClick: () => {
                setTab("open");
                setDueTodayOnly(false);
                setOverdueOnly((v) => !v);
              },
            },
            {
              key: "today",
              label: "Due today",
              value: dueTodayCount,
              icon: CalendarDays,
              tone: dueTodayCount ? "text-amber-600 bg-amber-50" : "text-slate-500 bg-slate-100",
              active: dueTodayOnly,
              onClick: () => {
                setTab("open");
                setOverdueOnly(false);
                setDueTodayOnly((v) => !v);
              },
            },
            {
              key: "blocked",
              label: "Blocked",
              value: blockedCount,
              icon: Clock3,
              tone: blockedCount ? "text-rose-600 bg-rose-50" : "text-slate-500 bg-slate-100",
              active: tab === "blocked",
              onClick: () => {
                setOverdueOnly(false);
                setDueTodayOnly(false);
                setTab(tab === "blocked" ? "open" : "blocked");
              },
            },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <button
                key={stat.key}
                type="button"
                onClick={stat.onClick}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition",
                  stat.active
                    ? "border-slate-900/10 bg-slate-50 ring-1 ring-slate-900/10"
                    : "border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/60",
                )}
              >
                <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", stat.tone)}>
                  <Icon className="size-3.5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold leading-none text-slate-900">{stat.value}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">{stat.label}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Quick add */}
      <Card className="p-3">
        <form onSubmit={quickAdd} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Plus className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Quick add a task and press Enter..."
              className={cn(inputCls, "h-10 py-2 pl-9 text-sm")}
            />
          </div>
          <select
            value={quickAssignee}
            onChange={(e) => setQuickAssignee(e.target.value)}
            className={cn(inputCls, "h-10 py-2 text-sm sm:w-44")}
            aria-label="Assign to"
          >
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <button type="submit" disabled={quickBusy || !quickTitle.trim()} className={cn(btn.primary, "sm:w-auto")}>
            {quickBusy ? <Loader2 className="animate-spin" /> : <Plus />} Add
          </button>
        </form>
      </Card>

      {/* Tabs + filters */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {TABS.map((t) => {
            const count =
              t.key === "open"
                ? openCount
                : t.key === "all"
                  ? all.length
                  : all.filter((x) => x.status === t.key).length;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition",
                  active
                    ? "bg-slate-900 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900",
                )}
              >
                {t.label}
                <span
                  className={cn(
                    "rounded-full px-1.5 text-[10px] font-semibold",
                    active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500",
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks, clients or people..."
              className={cn(inputCls, "h-9 py-1.5 pl-8 text-xs")}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              className={cn(inputCls, "h-9 py-1.5 text-xs sm:w-40")}
              aria-label="Filter by teammate"
            >
              <option value="all">Everyone</option>
              <option value="none">Unassigned</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as "due" | "priority" | "newest")}
              className={cn(inputCls, "h-9 py-1.5 text-xs sm:w-36")}
              aria-label="Sort tasks"
            >
              <option value="due">By due date</option>
              <option value="priority">By priority</option>
              <option value="newest">Recently updated</option>
            </select>
            {filtersActive && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="size-3.5" /> Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* List */}
      {tasks === null ? (
        <Card className="divide-y divide-slate-100 overflow-hidden">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-start gap-3 px-5 py-4">
              <div className="mt-0.5 size-5 shrink-0 animate-pulse rounded-md bg-slate-100" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-2/5 animate-pulse rounded bg-slate-100" />
                <div className="h-2.5 w-1/4 animate-pulse rounded bg-slate-100" />
              </div>
            </div>
          ))}
        </Card>
      ) : all.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="size-6" />}
          title="No tasks yet"
          description="Add your first task above — assign it to a teammate and Chitti will let them know on WhatsApp."
          action={
            <button
              onClick={() =>
                setEditing({
                  title: "",
                  description: "",
                  assigneeId: "",
                  clientId: "",
                  dueDate: "",
                  priority: "medium",
                  status: "todo",
                  notify: true,
                })
              }
              className={btn.primary}
            >
              <Plus /> New task
            </button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Search className="size-6" />}
          title="Nothing matches those filters"
          description="Try a different teammate, or clear the filters to see everything again."
          action={
            <button onClick={clearFilters} className={btn.secondary}>
              <X /> Clear filters
            </button>
          }
        />
      ) : sort === "due" ? (
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.key}>
              <div className="mb-2 flex items-center gap-2 px-1">
                <span className={cn("size-2 rounded-full", g.dot)} />
                <h2
                  className={cn(
                    "text-xs font-semibold uppercase tracking-wide",
                    g.key === "overdue" ? "text-rose-600" : "text-slate-500",
                  )}
                >
                  {g.label}
                </h2>
                <span className="text-xs font-medium text-slate-400">{g.tasks.length}</span>
                {g.key === "overdue" && (
                  <span className="text-[11px] text-rose-500">needs attention</span>
                )}
              </div>
              <Card className="divide-y divide-slate-100 overflow-hidden">{g.tasks.map(renderRow)}</Card>
            </div>
          ))}
        </div>
      ) : (
        <Card className="divide-y divide-slate-100 overflow-hidden">{sorted.map(renderRow)}</Card>
      )}

      {doneCount > 0 && tab !== "done" && tab !== "all" && (
        <button
          type="button"
          onClick={() => setTab("done")}
          className="mx-auto flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
        >
          <CheckCircle2 className="size-3.5" /> View {doneCount} completed
          <ArrowRight className="size-3.5" />
        </button>
      )}

      {/* Task modal */}
      {editing && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">{editing.id ? "Edit task" : "New task"}</h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={save} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Task title</label>
                <input
                  required
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  placeholder="What needs to be done?"
                  className={inputCls}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Details (optional)</label>
                <textarea
                  rows={2}
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  placeholder="Notes or requirements..."
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Assign to</label>
                  <select
                    value={editing.assigneeId}
                    onChange={(e) => setEditing({ ...editing, assigneeId: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Client (optional)</label>
                  <select
                    value={editing.clientId}
                    onChange={(e) => setEditing({ ...editing, clientId: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">No client</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Due date</label>
                  <input
                    type="date"
                    value={editing.dueDate}
                    onChange={(e) => setEditing({ ...editing, dueDate: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Priority</label>
                  <select
                    value={editing.priority}
                    onChange={(e) => setEditing({ ...editing, priority: e.target.value })}
                    className={inputCls}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Status</label>
                <div className="flex flex-wrap gap-1.5">
                  {STATUS_ORDER.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setEditing({ ...editing, status: s })}
                      className={cn(
                        "rounded-full px-3 py-1 text-xs font-medium capitalize transition ring-1 ring-inset",
                        editing.status === s ? TASK_STATUS_STYLES[s] : "bg-white text-slate-500 ring-slate-200",
                      )}
                    >
                      {TASK_STATUS_LABEL[s]}
                    </button>
                  ))}
                </div>
              </div>

              {!editing.id && editing.assigneeId && (
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={editing.notify}
                    onChange={(e) => setEditing({ ...editing, notify: e.target.checked })}
                    className="size-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  Notify teammate on WhatsApp
                </label>
              )}

              {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditing(null)} className={btn.ghost}>
                  Cancel
                </button>
                <button type="submit" disabled={saving} className={btn.primary}>
                  {saving ? <Loader2 className="animate-spin" /> : <Check />} Save task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast && (
        <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 -translate-x-1/2 animate-fade-in rounded-full bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-lg sm:bottom-6">
          {toast}
        </div>
      )}
    </div>
  );
}
