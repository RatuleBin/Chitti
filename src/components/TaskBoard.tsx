"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Check, ListChecks, Loader2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { Avatar, Card, PageHeader, Pill, btn, inputCls } from "./ui";
import { PRIORITY_STYLES, TASK_STATUS_LABEL, cn, timeAgo } from "@/lib/utils";

type Status = "todo" | "in_progress" | "blocked" | "done";
type TaskRow = {
  id: number;
  title: string;
  description: string;
  assigneeId: number | null;
  assigneeName: string | null;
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
  dueDate: string;
  priority: string;
  status: Status;
  notify: boolean;
};

const COLUMNS: { key: Status; label: string; tone: string }[] = [
  { key: "todo", label: "To do", tone: "bg-slate-400" },
  { key: "in_progress", label: "In progress", tone: "bg-sky-500" },
  { key: "blocked", label: "Blocked", tone: "bg-rose-500" },
  { key: "done", label: "Done", tone: "bg-emerald-500" },
];

export default function TaskBoard({ members, today }: { members: { id: number; name: string }[]; today: string }) {
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickAssignee, setQuickAssignee] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/tasks", { cache: "no-store" });
    if (res.ok) setTasks(((await res.json()) as { tasks: TaskRow[] }).tasks);
  }

  useEffect(() => {
    void Promise.resolve().then(load);
  }, []);

  function openNew(status: Status = "todo") {
    setError(null);
    setEditing({ title: "", description: "", assigneeId: filter !== "all" ? filter : "", dueDate: "", priority: "medium", status, notify: true });
  }

  async function save() {
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const payload = { ...editing, assigneeId: editing.assigneeId ? Number(editing.assigneeId) : null, dueDate: editing.dueDate || null };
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

  async function setStatus(t: TaskRow, status: Status) {
    setTasks((prev) => prev?.map((x) => (x.id === t.id ? { ...x, status } : x)) ?? prev);
    await fetch(`/api/tasks/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
    await load();
  }

  async function remove(t: TaskRow) {
    if (!window.confirm(`Delete “${t.title}”?`)) return;
    await fetch(`/api/tasks/${t.id}`, { method: "DELETE" });
    await load();
  }

  async function quickAdd(e: React.FormEvent) {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title || quickBusy) return;
    setQuickBusy(true);
    try {
      const assigneeId = quickAssignee ? Number(quickAssignee) : filter !== "all" ? Number(filter) : null;
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description: "",
          assigneeId,
          dueDate: null,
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

  const visible = (tasks ?? []).filter((t) => {
    if (filter !== "all" && String(t.assigneeId) !== filter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      t.title.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q) ||
      (t.assigneeName ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Team & Client Deliverables"
        title="Tasks & Deliverables"
        description="Assign work in one line or use the full form. Chitti notifies teammates on WhatsApp, tracks progress from their updates, and flags overdue items."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tasks..."
                className={cn(inputCls, "w-44 py-2 pl-8.5 text-xs sm:w-52")}
              />
            </div>
            <select value={filter} onChange={(e) => setFilter(e.target.value)} className={cn(inputCls, "w-auto py-2 text-xs")}>
              <option value="all">Everyone</option>
              {members.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.name}
                </option>
              ))}
            </select>
            <button onClick={() => openNew()} className={btn.primary}>
              <Plus /> Detailed task
            </button>
          </div>
        }
      />

      {/* Effortless 1-line Quick Add Bar */}
      <Card className="p-3">
        <form onSubmit={quickAdd} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex flex-1 items-center gap-2.5 px-2">
            <Plus className="size-4 shrink-0 text-emerald-600" />
            <input
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Quick add a task — type what needs to get done and press Enter..."
              className="h-9 w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <select
              value={quickAssignee}
              onChange={(e) => setQuickAssignee(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-700 outline-none focus:border-emerald-500"
            >
              <option value="">{filter !== "all" ? "Filtered teammate" : "Unassigned (optional)"}</option>
              {members.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  Assign to {m.name}
                </option>
              ))}
            </select>
            <button type="submit" disabled={!quickTitle.trim() || quickBusy} className={cn(btn.primary, "py-2 text-xs")}>
              {quickBusy ? <Loader2 className="animate-spin" /> : <Plus />} Add task
            </button>
          </div>
        </form>
      </Card>

      {tasks === null ? (
        <div className="grid place-items-center p-16 text-slate-400">
          <Loader2 className="size-6 animate-spin" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const items = visible.filter((t) => t.status === col.key).slice(0, col.key === "done" ? 20 : 200);
            return (
              <div key={col.key} className="flex flex-col rounded-2xl bg-slate-100/70 p-3">
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                    <span className={cn("size-2 rounded-full", col.tone)} /> {col.label}
                    <span className="text-xs font-normal text-slate-400">{items.length}</span>
                  </div>
                  <button onClick={() => openNew(col.key)} className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-700" title="Add task">
                    <Plus className="size-4" />
                  </button>
                </div>
                <div className="space-y-2">
                  {items.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-400">Nothing here</p>}
                  {items.map((t) => {
                    const overdue = t.dueDate && t.dueDate < today && t.status !== "done";
                    const dueToday = t.dueDate === today && t.status !== "done";
                    return (
                      <Card key={t.id} className="p-3.5 transition hover:border-slate-300/90">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-2">
                            <button
                              type="button"
                              onClick={() => setStatus(t, t.status === "done" ? "todo" : "done")}
                              title={t.status === "done" ? "Reopen task" : "Mark as done"}
                              className={cn(
                                "mt-0.5 grid size-4.5 shrink-0 place-items-center rounded-md border transition",
                                t.status === "done"
                                  ? "border-emerald-500 bg-emerald-500 text-white"
                                  : "border-slate-300 bg-white text-transparent hover:border-emerald-500 hover:text-emerald-500",
                              )}
                            >
                              <Check className="size-3" />
                            </button>
                            <p className={cn("text-sm font-medium text-slate-900", t.status === "done" && "text-slate-400 line-through")}>{t.title}</p>
                          </div>
                          <div className="flex shrink-0 gap-0.5">
                            <button
                              onClick={() => {
                                setError(null);
                                setEditing({
                                  id: t.id,
                                  title: t.title,
                                  description: t.description,
                                  assigneeId: t.assigneeId ? String(t.assigneeId) : "",
                                  dueDate: t.dueDate ?? "",
                                  priority: t.priority,
                                  status: t.status,
                                  notify: true,
                                });
                              }}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              title="Edit"
                            >
                              <Pencil className="size-3.5" />
                            </button>
                            <button onClick={() => remove(t)} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Delete">
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>
                        {t.description && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{t.description}</p>}
                        {t.lastNote && <p className="mt-1.5 line-clamp-2 text-xs italic text-slate-400">“{t.lastNote}”</p>}
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          {t.priority !== "medium" && <Pill className={PRIORITY_STYLES[t.priority]}>{t.priority}</Pill>}
                          {t.dueDate && (
                            <Pill
                              className={
                                overdue
                                  ? "bg-rose-50 text-rose-700 ring-rose-200"
                                  : dueToday
                                    ? "bg-amber-50 text-amber-700 ring-amber-200"
                                    : "bg-slate-50 text-slate-500 ring-slate-200"
                              }
                            >
                              <CalendarDays className="size-3" /> {overdue ? "Overdue · " : dueToday ? "Today · " : ""}
                              {t.dueDate}
                            </Pill>
                          )}
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                          <div className="flex min-w-0 items-center gap-1.5">
                            {t.assigneeName ? (
                              <>
                                <Avatar name={t.assigneeName} size="sm" />
                                <span className="truncate text-xs text-slate-600">{t.assigneeName}</span>
                              </>
                            ) : (
                              <span className="text-xs text-slate-400">Unassigned</span>
                            )}
                          </div>
                          <select
                            value={t.status}
                            onChange={(e) => setStatus(t, e.target.value as Status)}
                            className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-600 outline-none"
                          >
                            {COLUMNS.map((c) => (
                              <option key={c.key} value={c.key}>
                                {TASK_STATUS_LABEL[c.key]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <p className="mt-1.5 text-[10px] text-slate-400">Updated {timeAgo(t.updatedAt)}</p>
                      </Card>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tasks?.length === 0 && (
        <Card className="p-8 text-center">
          <ListChecks className="mx-auto size-9 text-slate-300" />
          <p className="mt-2 text-sm text-slate-500">No tasks yet. Create one here or just tell Chitti: “Assign Rafi to finish the landing page by Friday”.</p>
        </Card>
      )}

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 backdrop-blur-sm sm:items-center"
          onClick={() => !saving && setEditing(null)}
        >
          <div className="w-full max-w-lg animate-fade-in rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <h2 className="font-semibold text-slate-900">{editing.id ? "Edit task" : "New task"}</h2>
              <button onClick={() => setEditing(null)} className={cn(btn.ghost, "px-2")} aria-label="Close">
                <X />
              </button>
            </div>
            <div className="space-y-4 p-6">
              <label className="block">
                <span className="text-sm font-medium text-slate-700">Title</span>
                <input className={cn(inputCls, "mt-1.5")} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} autoFocus />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-700">Details</span>
                <textarea rows={3} className={cn(inputCls, "mt-1.5")} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">Assignee</span>
                  <select className={cn(inputCls, "mt-1.5")} value={editing.assigneeId} onChange={(e) => setEditing({ ...editing, assigneeId: e.target.value })}>
                    <option value="">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.id} value={String(m.id)}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">Due date</span>
                  <input type="date" className={cn(inputCls, "mt-1.5")} value={editing.dueDate} onChange={(e) => setEditing({ ...editing, dueDate: e.target.value })} />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">Priority</span>
                  <select className={cn(inputCls, "mt-1.5")} value={editing.priority} onChange={(e) => setEditing({ ...editing, priority: e.target.value })}>
                    {["low", "medium", "high", "urgent"].map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">Status</span>
                  <select className={cn(inputCls, "mt-1.5")} value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as Status })}>
                    {COLUMNS.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={editing.notify} onChange={(e) => setEditing({ ...editing, notify: e.target.checked })} className="size-4 accent-emerald-600" />
                Notify the assignee on WhatsApp
              </label>
              {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4">
              <button onClick={() => setEditing(null)} className={btn.secondary} disabled={saving}>
                Cancel
              </button>
              <button onClick={save} disabled={saving || !editing.title.trim()} className={btn.primary}>
                {saving && <Loader2 className="animate-spin" />} Save task
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
