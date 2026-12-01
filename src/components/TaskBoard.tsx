"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Briefcase, CalendarDays, Check, ListChecks, Loader2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { Avatar, Card, EmptyState, PageHeader, Pill, btn, inputCls } from "./ui";
import { PRIORITY_STYLES, cn } from "@/lib/utils";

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
  const [quickTitle, setQuickTitle] = useState("");
  const [quickAssignee, setQuickAssignee] = useState("");
  const [search, setSearch] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/tasks", { cache: "no-store" });
    if (res.ok) setTasks(((await res.json()) as { tasks: TaskRow[] }).tasks);
  }

  useEffect(() => {
    void Promise.resolve().then(load);
  }, []);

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
        await load();
      }
    } finally {
      setQuickBusy(false);
    }
  }

  async function setStatus(t: TaskRow, status: Status) {
    setTasks((prev) => prev?.map((x) => (x.id === t.id ? { ...x, status } : x)) ?? prev);
    await fetch(`/api/tasks/${t.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    await load();
  }

  async function remove(t: TaskRow) {
    if (!confirm(`Delete task "${t.title}"?`)) return;
    await fetch(`/api/tasks/${t.id}`, { method: "DELETE" });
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
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const q = search.trim().toLowerCase();
  const filtered = (tasks ?? []).filter((t) => {
    if (tab === "open" && t.status === "done") return false;
    if (tab !== "open" && tab !== "all" && t.status !== tab) return false;
    if (assigneeFilter !== "all") {
      if (assigneeFilter === "none" ? t.assigneeId !== null : t.assigneeId !== Number(assigneeFilter)) return false;
    }
    if (overdueOnly && !(t.status !== "done" && t.dueDate && t.dueDate < today)) return false;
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

  const overdueCount = (tasks ?? []).filter((t) => t.status !== "done" && t.dueDate && t.dueDate < today).length;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Tasks"
        description="Assign work and notify teammates on WhatsApp"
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
            <Plus /> New Task
          </button>
        }
      />

      {/* Simple 1-line Quick Add */}
      <Card className="p-3.5">
        <form onSubmit={quickAdd} className="flex flex-col gap-2.5 sm:flex-row">
          <input
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder="Quick add a task..."
            className={cn(inputCls, "flex-1")}
          />
          <select
            value={quickAssignee}
            onChange={(e) => setQuickAssignee(e.target.value)}
            className={cn(inputCls, "sm:w-52")}
          >
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <button type="submit" disabled={quickBusy || !quickTitle.trim()} className={btn.primary}>
            {quickBusy ? <Loader2 className="animate-spin" /> : <Plus />} Add
          </button>
        </form>
      </Card>

      {/* Status tabs + filters */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap gap-1.5">
        {TABS.map((t) => {
          const count =
            t.key === "open"
              ? (tasks ?? []).filter((x) => x.status !== "done").length
              : (tasks ?? []).filter((x) => x.status === t.key).length;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-medium transition",
                active
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900",
              )}
            >
              {t.label} ({count})
            </button>
          );
        })}
      </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks..."
              className={cn(inputCls, "h-9 w-full py-1.5 pl-8 text-xs sm:w-52")}
            />
          </div>
          <select
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className={cn(inputCls, "h-9 w-full py-1.5 text-xs sm:w-44")}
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
          {overdueCount > 0 && (
            <button
              type="button"
              onClick={() => setOverdueOnly((v) => !v)}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition",
                overdueOnly
                  ? "bg-rose-600 text-white"
                  : "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100",
              )}
            >
              <AlertTriangle className="size-3.5" /> Overdue ({overdueCount})
            </button>
          )}
        </div>
      </div>

      {/* Clean Task List */}
      {tasks === null ? (
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="size-6 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="size-6" />}
          title="No tasks here"
          description="Type a task above to assign it to a team member."
        />
      ) : (
        <Card className="divide-y divide-slate-100 overflow-hidden">
          {filtered.map((t) => {
            const done = t.status === "done";
            const overdue = !done && t.dueDate && t.dueDate < today;
            return (
              <div key={t.id} className="flex items-start gap-3.5 px-5 py-4 transition hover:bg-slate-50/60">
                <button
                  type="button"
                  onClick={() => setStatus(t, done ? "todo" : "done")}
                  className={cn(
                    "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border transition",
                    done
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-slate-300 bg-white hover:border-emerald-500",
                  )}
                  aria-label={done ? "Mark incomplete" : "Mark done"}
                >
                  {done && <Check className="size-3.5" />}
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className={cn("text-sm font-medium text-slate-900", done && "line-through text-slate-400")}>
                      {t.title}
                    </p>
                    {t.priority !== "medium" && (
                      <Pill className={PRIORITY_STYLES[t.priority]}>{t.priority}</Pill>
                    )}
                    {t.clientName && (
                      <Pill className="bg-indigo-50 text-indigo-700 ring-indigo-200">
                        <Briefcase className="size-3" /> {t.clientName}
                      </Pill>
                    )}
                    {t.dueDate && (
                      <Pill className={overdue ? "bg-rose-50 text-rose-700 ring-rose-200" : undefined}>
                        <CalendarDays className="size-3" />
                        {t.dueDate === today ? "Today" : overdue ? `Overdue · ${t.dueDate}` : t.dueDate}
                      </Pill>
                    )}
                  </div>
                  {t.description && <p className="mt-1 text-xs text-slate-500">{t.description}</p>}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {t.assigneeName && (
                    <span className="hidden items-center gap-1.5 text-xs text-slate-600 sm:inline-flex">
                      <Avatar name={t.assigneeName} size="sm" />
                      {t.assigneeName.split(" ")[0]}
                    </span>
                  )}

                  <select
                    value={t.status}
                    onChange={(e) => setStatus(t, e.target.value as Status)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 outline-none focus:border-emerald-500"
                  >
                    <option value="todo">To do</option>
                    <option value="in_progress">In progress</option>
                    <option value="blocked">Blocked</option>
                    <option value="done">Done</option>
                  </select>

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
                    className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    title="Edit"
                  >
                    <Pencil className="size-3.5" />
                  </button>

                  <button
                    onClick={() => remove(t)}
                    className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Delete"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {/* Simple Task Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">{editing.id ? "Edit Task" : "New Task"}</h2>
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
                <label className="mb-1 block text-xs font-medium text-slate-700">Task Title</label>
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
                  <label className="mb-1 block text-xs font-medium text-slate-700">Assign To</label>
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

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Due Date</label>
                <input
                  type="date"
                  value={editing.dueDate}
                  onChange={(e) => setEditing({ ...editing, dueDate: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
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

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Status</label>
                  <select
                    value={editing.status}
                    onChange={(e) => setEditing({ ...editing, status: e.target.value as Status })}
                    className={inputCls}
                  >
                    <option value="todo">To do</option>
                    <option value="in_progress">In progress</option>
                    <option value="blocked">Blocked</option>
                    <option value="done">Done</option>
                  </select>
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
                  {saving && <Loader2 className="animate-spin" />} Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
