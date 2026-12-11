"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowUpDown,
  Briefcase,
  CalendarDays,
  Check,
  ChevronDown,
  Columns3,
  Flag,
  FolderKanban,
  Layers,
  ListChecks,
  ListFilter,
  Loader2,
  Pencil,
  Plus,
  Repeat,
  Rows3,
  Search,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { Avatar, Card, EmptyState, PageHeader, btn, inputCls } from "./ui";
import { toast } from "./Toast";
import { useDialogDismiss } from "./useDialogDismiss";
import { PRIORITY_STYLES, TASK_STATUS_STYLES, cn } from "@/lib/utils";
import { definitionOfDone } from "@/lib/brain";
import { REPEAT_KINDS, REPEAT_LABEL } from "@/lib/time";
import { readLocal, writeLocal } from "@/lib/storage";

type Status = "todo" | "in_progress" | "blocked" | "done";
export type TaskRow = {
  id: number;
  title: string;
  description: string;
  /** The "Resource" section: named links (doc, design, repo) saved with the task. */
  resources?: { title: string; url: string }[] | null;
  assigneeId: number | null;
  assigneeName: string | null;
  assigneeAvatar?: string | null;
  /** Everyone on the task when it is shared, lead first. */
  assignees?: { id: number; name: string; avatar?: string | null }[];
  clientId: number | null;
  clientName: string | null;
  projectId: number | null;
  projectName: string | null;
  status: Status;
  priority: string;
  dueDate: string | null;
  lastNote: string | null;
  updatedAt: string;
  createdBy: string;
  repeatKind: string;
};

type Draft = {
  id?: number;
  title: string;
  description: string;
  /** What the Resource section holds while the form is open. */
  resources: { title: string; url: string }[];
  /** Member ids as strings; the first one is the lead. */
  assigneeIds: string[];
  clientId: string;
  projectId: string;
  dueDate: string;
  priority: string;
  status: Status;
  repeatKind: string;
  notify: boolean;
};

type GroupBy = "status" | "priority" | "assignee" | "due";
type View = "list" | "board";

const STATUS_ORDER: Status[] = ["todo", "in_progress", "blocked", "done"];
const PRIORITY_ORDER = ["urgent", "high", "medium", "low"];

const STATUS_META: Record<Status, { label: string; dot: string; chip: string }> = {
  todo: { label: "To do", dot: "bg-slate-400", chip: TASK_STATUS_STYLES.todo },
  in_progress: { label: "In progress", dot: "bg-sky-500", chip: TASK_STATUS_STYLES.in_progress },
  blocked: { label: "Blocked", dot: "bg-rose-500", chip: TASK_STATUS_STYLES.blocked },
  done: { label: "Done", dot: "bg-emerald-500", chip: TASK_STATUS_STYLES.done },
};

const PRIORITY_META: Record<string, { dot: string; label: string }> = {
  urgent: { dot: "bg-rose-500", label: "Urgent" },
  high: { dot: "bg-amber-500", label: "High" },
  medium: { dot: "bg-sky-500", label: "Medium" },
  low: { dot: "bg-slate-400", label: "Low" },
};

const dayDiff = (date: string, today: string) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

function dueBucket(t: TaskRow, today: string) {
  if (!t.dueDate) return "none";
  const d = dayDiff(t.dueDate, today);
  if (d < 0) return "overdue";
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d <= 7) return "week";
  return "later";
}

const DUE_META = [
  { key: "overdue", label: "Overdue", dot: "bg-rose-500" },
  { key: "today", label: "Today", dot: "bg-amber-500" },
  { key: "tomorrow", label: "Tomorrow", dot: "bg-sky-500" },
  { key: "week", label: "Next 7 days", dot: "bg-indigo-400" },
  { key: "later", label: "Later", dot: "bg-slate-400" },
  { key: "none", label: "No due date", dot: "bg-slate-300" },
];

const emptyDraft = (): Draft => ({
  title: "",
  description: "",
  resources: [],
  assigneeIds: [],
  clientId: "",
  projectId: "",
  dueDate: "",
  priority: "medium",
  status: "todo",
  repeatKind: "none",
  notify: true,
});

export default function TaskBoard({
  members,
  clients,
  projects,
  today,
  initialTasks,
}: {
  members: { id: number; name: string }[];
  clients: { id: number; name: string }[];
  projects: { id: number; name: string; clientId: number | null }[];
  today: string;
  /** The list as rendered on the server, so the board is there with the page instead of after a second fetch. */
  initialTasks: TaskRow[];
}) {
  const [tasks, setTasks] = useState<TaskRow[] | null>(initialTasks);
  const [view, setView] = useState<View>("list");
  const [groupBy, setGroupBy] = useState<GroupBy>("status");
  const [sort, setSort] = useState<"due" | "priority" | "newest">("due");
  const [search, setSearch] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [openMenu, setOpenMenu] = useState<"group" | "filter" | "sort" | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  // The two boxes under "Resource": typed here, then added to the draft's list.
  const [resourceDraft, setResourceDraft] = useState({ title: "", url: "" });
  const [assigneeOpen, setAssigneeOpen] = useState(false);
  const assigneeMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!assigneeOpen) return;
    const close = (e: MouseEvent) => {
      if (!assigneeMenuRef.current?.contains(e.target as Node)) setAssigneeOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [assigneeOpen]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  const deepLinkRef = useRef<number | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useDialogDismiss(editing !== null, () => setEditing(null));

  async function load() {
    const res = await fetch("/api/tasks", { cache: "no-store" });
    if (!res.ok) return;
    const next = ((await res.json()) as { tasks: TaskRow[] }).tasks;
    setTasks(next);
  }

  useEffect(() => {
    // The first screen came with the page; the board fetches again after every change made here.
    void Promise.resolve().then(() => {
      const stored = readLocal("chitti:task-view");
      if (stored === "board" || stored === "list") setView(stored);
      const g = readLocal("chitti:task-group");
      if (g === "status" || g === "priority" || g === "assignee" || g === "due") setGroupBy(g);
      const params = new URLSearchParams(window.location.search);
      // "Everything for this project" — /tasks?project=12 (the project page links here).
      const projectParam = params.get("project");
      let projectPrefill = "";
      if (projectParam && (projectParam === "none" || Number.isInteger(Number(projectParam)))) {
        setProjectFilter(projectParam);
        projectPrefill = projectParam === "none" ? "" : projectParam;
        window.history.replaceState(null, "", "/tasks");
      }
      if (params.get("new") === "1") {
        setEditing({ ...emptyDraft(), projectId: projectPrefill });
        window.history.replaceState(null, "", "/tasks");
      }
      const taskParam = Number(params.get("task"));
      if (Number.isInteger(taskParam) && taskParam > 0) {
        deepLinkRef.current = taskParam;
        window.history.replaceState(null, "", "/tasks");
      }
      if (params.get("filter") === "overdue") {
        setOverdueOnly(true);
        window.history.replaceState(null, "", "/tasks");
      }
      // "Everything for this person" is a link people expect to work: /tasks?assignee=27
      const assigneeParam = params.get("assignee");
      if (assigneeParam && (assigneeParam === "none" || Number.isInteger(Number(assigneeParam)))) {
        setAssigneeFilter(assigneeParam);
        window.history.replaceState(null, "", "/tasks");
      }
    });
  }, []);

  useEffect(() => {
    if (editing) {
      const t = setTimeout(() => titleRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
  }, [editing]);

  function switchView(next: View) {
    setView(next);
    writeLocal("chitti:task-view", next);
  }

  function switchGroup(next: GroupBy) {
    setGroupBy(next);
    setOpenMenu(null);
    writeLocal("chitti:task-group", next);
  }

  async function patch(t: TaskRow, body: Record<string, unknown>, message?: string) {
    setTasks((prev) => prev?.map((x) => (x.id === t.id ? ({ ...x, ...body } as TaskRow) : x)) ?? prev);
    const res = await fetch(`/api/tasks/${t.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) toast("Could not save that change", "error");
    else if (message) toast(message);
    await load();
  }

  async function setStatus(t: TaskRow, status: Status) {
    await patch(t, { status }, status === "done" ? "Task completed" : `Moved to ${STATUS_META[status].label}`);
  }

  async function remove(t: TaskRow) {
    const who = t.assigneeName ? ` ${t.assigneeName.split(" ")[0]} gets a WhatsApp note that it was cancelled.` : "";
    if (!confirm(`Delete "${t.title}"?${who}`)) return;
    setEditing(null);
    const res = await fetch(`/api/tasks/${t.id}`, { method: "DELETE" });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      toast(data.error || "Could not delete that task.", "error");
      await load();
      return;
    }
    setTasks((prev) => prev?.filter((x) => x.id !== t.id) ?? prev);
    toast("Task deleted", "info");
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
        assigneeIds: editing.assigneeIds.map(Number),
        clientId: editing.clientId ? Number(editing.clientId) : null,
        projectId: editing.projectId ? Number(editing.projectId) : null,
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
      setResourceDraft({ title: "", url: "" });
      toast(editing.id ? "Task updated" : "Task created");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  function draftForGroup(key: string): Draft {
    const draft = emptyDraft();
    if (groupBy === "status") draft.status = key as Status;
    if (groupBy === "priority") draft.priority = key;
    if (groupBy === "assignee" && key !== "none") draft.assigneeIds = [key];
    if (groupBy === "due") {
      const d = new Date(`${today}T00:00:00Z`);
      if (key === "overdue") d.setUTCDate(d.getUTCDate() - 1);
      if (key === "today") d.setUTCDate(d.getUTCDate());
      if (key === "tomorrow") d.setUTCDate(d.getUTCDate() + 1);
      if (key === "week") d.setUTCDate(d.getUTCDate() + 4);
      if (key === "later") d.setUTCDate(d.getUTCDate() + 14);
      draft.dueDate = key === "none" ? "" : d.toISOString().slice(0, 10);
    }
    return draft;
  }

  async function moveTo(t: TaskRow, key: string) {
    setDropTarget(null);
    setDragId(null);
    if (groupBy === "status") return setStatus(t, key as Status);
    if (groupBy === "priority") return patch(t, { priority: key }, `Priority set to ${key}`);
    if (groupBy === "assignee") {
      const id = key === "none" ? null : Number(key);
      const name = members.find((m) => String(m.id) === key)?.name;
      return patch(t, { assigneeId: id }, name ? `Assigned to ${name.split(" ")[0]}` : "Unassigned");
    }
    const d = new Date(`${today}T00:00:00Z`);
    if (key === "overdue") d.setUTCDate(d.getUTCDate() - 1);
    if (key === "today") d.setUTCDate(d.getUTCDate());
    if (key === "tomorrow") d.setUTCDate(d.getUTCDate() + 1);
    if (key === "week") d.setUTCDate(d.getUTCDate() + 4);
    if (key === "later") d.setUTCDate(d.getUTCDate() + 14);
    return patch(t, { dueDate: key === "none" ? null : d.toISOString().slice(0, 10) }, "Due date updated");
  }

  const all = tasks ?? [];
  const q = search.trim().toLowerCase();
  const openCount = all.filter((t) => t.status !== "done").length;
  const overdueCount = all.filter((t) => t.status !== "done" && t.dueDate && t.dueDate < today).length;
  const doneCount = all.filter((t) => t.status === "done").length;

  const filtered = all.filter((t) => {
    if (assigneeFilter !== "all") {
      const onIt = t.assignees?.length ? t.assignees.some((a) => String(a.id) === assigneeFilter) : t.assigneeId === Number(assigneeFilter);
      if (assigneeFilter === "none" ? (t.assignees?.length ?? 0) !== 0 || t.assigneeId !== null : !onIt) return false;
    }
    if (projectFilter !== "all") {
      if (projectFilter === "none" ? t.projectId !== null : t.projectId !== Number(projectFilter)) return false;
    }
    if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
    if (overdueOnly && !(t.status !== "done" && t.dueDate && t.dueDate < today)) return false;
    if (q) {
      return (
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        (t.assigneeName ?? "").toLowerCase().includes(q) ||
        (t.assignees ?? []).some((a) => a.name.toLowerCase().includes(q)) ||
        (t.clientName ?? "").toLowerCase().includes(q) ||
        (t.projectName ?? "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (sort === "priority") {
      const rank = (p: string) => PRIORITY_ORDER.indexOf(p);
      return rank(a.priority) - rank(b.priority);
    }
    if (sort === "newest") return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate.localeCompare(b.dueDate);
  });

  type Group = { key: string; label: string; dot: string; tasks: TaskRow[]; addable: boolean };
  const groups: Group[] = (() => {
    if (groupBy === "status") {
      return STATUS_ORDER.map((s) => ({
        key: s,
        label: STATUS_META[s].label,
        dot: STATUS_META[s].dot,
        tasks: sorted.filter((t) => t.status === s),
        addable: s !== "done",
      }));
    }
    if (groupBy === "priority") {
      return PRIORITY_ORDER.map((p) => ({
        key: p,
        label: PRIORITY_META[p].label,
        dot: PRIORITY_META[p].dot,
        tasks: sorted.filter((t) => t.priority === p),
        addable: true,
      }));
    }
    if (groupBy === "assignee") {
      // A shared task stands in every assignee's column, so nobody misses it.
      const base = members.map((m) => {
        const list = sorted.filter((t) => (t.assignees?.length ? t.assignees.some((a) => a.id === m.id) : t.assigneeId === m.id));
        return { key: String(m.id), label: m.name, dot: "bg-brand-400", tasks: list, addable: true };
      });
      const none = sorted.filter((t) => !(t.assignees?.length ?? 0) && t.assigneeId === null);
      return [
        ...base,
        { key: "none", label: "Unassigned", dot: "bg-slate-300", tasks: none, addable: true },
      ];
    }
    return DUE_META.map((d) => ({
      key: d.key,
      label: d.label,
      dot: d.dot,
      tasks: sorted.filter((t) => dueBucket(t, today) === d.key),
      addable: true,
    }));
  })();

  const visibleGroups = view === "board" ? groups : groups.filter((g) => g.tasks.length > 0);
  const filtersActive =
    assigneeFilter !== "all" || projectFilter !== "all" || priorityFilter !== "all" || overdueOnly || q.length > 0;

  function clearFilters() {
    setAssigneeFilter("all");
    setProjectFilter("all");
    setPriorityFilter("all");
    setOverdueOnly(false);
    setSearch("");
  }

  // A new task starts inside whatever project the board is filtered to.
  const newDraft = (): Draft => ({
    ...emptyDraft(),
    projectId: projectFilter !== "all" && projectFilter !== "none" ? projectFilter : "",
  });

  const dueChip = (t: TaskRow) => {
    if (!t.dueDate) return null;
    const d = dayDiff(t.dueDate, today);
    const label =
      d === 0
        ? "Today"
        : d === 1
          ? "Tomorrow"
          : d === -1
            ? "Yesterday"
            : d < -1
              ? `${Math.abs(d)}d late`
              : new Date(`${t.dueDate}T00:00:00Z`).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "short",
                  timeZone: "UTC",
                });
    const late = d < 0 && t.status !== "done";
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium",
          late ? "bg-rose-50 text-rose-600" : d <= 1 && t.status !== "done" ? "bg-amber-50 text-amber-700" : "text-slate-500",
        )}
      >
        <CalendarDays className="size-3" />
        {label}
      </span>
    );
  };

  const fields = (t: TaskRow) => (
    <>
      {t.priority !== "low" && t.priority !== "medium" && (
        <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold", PRIORITY_STYLES[t.priority])}>
          <Flag className="size-3" /> {PRIORITY_META[t.priority]?.label ?? t.priority}
        </span>
      )}
      {t.clientName && (
        <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700">
          <Briefcase className="size-3" /> {t.clientName}
        </span>
      )}
      {t.projectName && (
        <span className="inline-flex max-w-[12rem] items-center gap-1 rounded bg-brand-50 px-1.5 py-0.5 text-[11px] font-medium text-brand-700">
          <FolderKanban className="size-3 shrink-0" /> <span className="truncate">{t.projectName}</span>
        </span>
      )}
      {t.repeatKind && t.repeatKind !== "none" && (
        <span
          className="inline-flex items-center gap-1 rounded bg-brand-50 px-1.5 py-0.5 text-[11px] font-medium text-brand-700"
          title={REPEAT_LABEL[t.repeatKind as keyof typeof REPEAT_LABEL] ?? t.repeatKind}
        >
          <Repeat className="size-3" /> {t.repeatKind}
        </span>
      )}
      {dueChip(t)}
      {t.assigneeName ? (
        <span
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600"
          title={assigneeTooltip(t)}
        >
          <Avatar name={t.assigneeName} size="sm" src={t.assigneeAvatar} />
          <span className="hidden sm:inline">{t.assigneeName.split(" ")[0]}</span>
          {(t.assignees?.length ?? 0) > 1 && (
            <span className="rounded-full bg-brand-50 px-1.5 text-[10px] font-semibold text-brand-700">+{(t.assignees?.length ?? 1) - 1}</span>
          )}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
          <UserRound className="size-3" /> Unassigned
        </span>
      )}
    </>
  );

  const openEdit = (t: TaskRow) => {
    setResourceDraft({ title: "", url: "" });
    setEditing({
      id: t.id,
      title: t.title,
      description: t.description,
      resources: t.resources ?? [],
      assigneeIds: t.assignees?.length ? t.assignees.map((a) => String(a.id)) : t.assigneeId ? [String(t.assigneeId)] : [],
      clientId: t.clientId ? String(t.clientId) : "",
      projectId: t.projectId ? String(t.projectId) : "",
      dueDate: t.dueDate ?? "",
      priority: t.priority,
      status: t.status,
      repeatKind: t.repeatKind ?? "none",
      notify: true,
    });
  };

  const rowActions = (t: TaskRow) => (
    <div className="flex shrink-0 items-center gap-0.5 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
      <button
        onClick={() => openEdit(t)}
        className="grid size-7 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        title="Edit"
      >
        <Pencil className="size-3.5" />
      </button>
      <button
        onClick={() => void remove(t)}
        className="grid size-7 place-items-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
        title="Delete"
      >
        <Trash2 className="size-3.5" />
      </button>
    </div>
  );

  const statusChip = (t: TaskRow) => (
    <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset", STATUS_META[t.status].chip)}>
      {STATUS_META[t.status].label}
    </span>
  );

  const listRow = (t: TaskRow) => {
    const done = t.status === "done";
    const late = !done && t.dueDate && t.dueDate < today;
    return (
      <div
        key={t.id}
        className={cn(
          "group grid grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-2 px-3 py-2.5 transition sm:py-1.5 xl:grid-cols-[16px_minmax(0,1fr)_84px_150px_100px_112px_92px_60px] xl:px-4",
          late ? "bg-rose-50/30 hover:bg-rose-50/60" : "hover:bg-slate-50",
        )}
      >
        <button
          type="button"
          onClick={() => void setStatus(t, done ? "todo" : "done")}
          className={cn(
            "grid size-4 shrink-0 place-items-center rounded border transition",
            done ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300 hover:border-brand-500",
          )}
          aria-label={done ? "Mark incomplete" : "Mark done"}
        >
          {done && <Check className="size-3" />}
        </button>

        <button onClick={() => setEditing(taskToDraft(t))} className="min-w-0 text-left">
          <span className={cn("block truncate text-[13px] text-slate-800", done && "text-slate-400 line-through")}>
            {t.title}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 xl:hidden">{fields(t)}</span>
        </button>

        <div className="hidden xl:flex xl:items-center">
          {t.priority !== "low" && t.priority !== "medium" ? (
            <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold", PRIORITY_STYLES[t.priority])}>
              <Flag className="size-3" /> {PRIORITY_META[t.priority]?.label ?? t.priority}
            </span>
          ) : (
            <span className="text-[11px] capitalize text-slate-400">{t.priority}</span>
          )}
        </div>

        <div className="hidden min-w-0 xl:flex xl:items-center">
          {t.projectName ? (
            <Link href={`/projects/${t.projectId}`} className="inline-flex min-w-0 items-center gap-1 rounded bg-brand-50 px-1.5 py-0.5 text-[11px] font-medium text-brand-700 hover:bg-brand-100">
              <FolderKanban className="size-3 shrink-0" />
              <span className="truncate">{t.projectName}</span>
            </Link>
          ) : t.clientName ? (
            <span className="inline-flex min-w-0 items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700">
              <Briefcase className="size-3 shrink-0" />
              <span className="truncate">{t.clientName}</span>
            </span>
          ) : (
            <span className="text-[11px] text-slate-300">—</span>
          )}
        </div>

        <div className="hidden xl:flex xl:items-center">{dueChip(t) ?? <span className="text-[11px] text-slate-300">—</span>}</div>

        <div className="hidden min-w-0 xl:flex xl:items-center">
          {t.assigneeName ? (
            <span
              className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-slate-600"
              title={assigneeTooltip(t)}
            >
              <Avatar name={t.assigneeName} size="sm" src={t.assigneeAvatar} />
              <span className="truncate">{t.assigneeName.split(" ")[0]}</span>
              {(t.assignees?.length ?? 0) > 1 && (
                <span className="shrink-0 rounded-full bg-brand-50 px-1.5 text-[10px] font-semibold text-brand-700">
                  +{(t.assignees?.length ?? 1) - 1}
                </span>
              )}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <UserRound className="size-3" /> Unassigned
            </span>
          )}
        </div>

        <div className="hidden xl:flex xl:items-center">{statusChip(t)}</div>

        <div className="ml-auto flex shrink-0 items-center gap-1 xl:ml-0 xl:gap-1.5">
          <span className="hidden sm:inline xl:hidden">{statusChip(t)}</span>
          {rowActions(t)}
        </div>
      </div>
    );
  };

  const boardCard = (t: TaskRow) => (
    <div
      key={t.id}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", String(t.id));
        setDragId(t.id);
      }}
      onDragEnd={() => setDragId(null)}
      onClick={() => openEdit(t)}
      className={cn(
        "group cursor-pointer rounded-lg border border-slate-200 bg-white p-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition hover:border-brand-300 hover:shadow-md",
        dragId === t.id && "opacity-50",
      )}
    >
      <p className={cn("break-words text-[13px] font-medium leading-snug text-slate-800", t.status === "done" && "text-slate-400 line-through")}>
        {t.title}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">{fields(t)}</div>
    </div>
  );

  /** Everyone on the task, for the hover text on a shared task. */
  function assigneeTooltip(t: TaskRow): string | undefined {
    const names = t.assignees?.map((a) => a.name) ?? (t.assigneeName ? [t.assigneeName] : []);
    return names.length > 1 ? `Shared by ${names.join(", ")}` : undefined;
  }

  function toggleAssignee(id: string) {
    setEditing((d) =>
      d ? { ...d, assigneeIds: d.assigneeIds.includes(id) ? d.assigneeIds.filter((x) => x !== id) : [...d.assigneeIds, id] } : d,
    );
  }

  /** Adds the Title + URL boxes to the draft's Resource list; Enter in the URL box does the same. */
  function addResource() {
    const title = resourceDraft.title.trim();
    let url = resourceDraft.url.trim();
    if (!title || !url) {
      setError("A resource needs both a title and a URL.");
      return;
    }
    // People paste "figma.com/…" as often as the full link — accept both, store the full one.
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      setError("That URL doesn't look right — check it.");
      return;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      setError("Resource links must be http:// or https:// links.");
      return;
    }
    setEditing((d) => (d ? { ...d, resources: [...d.resources, { title, url }] } : d));
    setResourceDraft({ title: "", url: "" });
    setError(null);
  }

  function removeResource(index: number) {
    setEditing((d) => (d ? { ...d, resources: d.resources.filter((_, i) => i !== index) } : d));
  }

  function assigneeLabel(ids: string[], full = false): string {
    if (!ids.length) return "Unassigned";
    const names = ids.map((id) => members.find((m) => String(m.id) === id)?.name ?? "Former teammate");
    if (names.length === 1 || full) return names.join(", ");
    return `${names[0].split(" ")[0]} +${names.length - 1}`;
  }

  function taskToDraft(t: TaskRow): Draft {
    return {
      id: t.id,
      title: t.title,
      description: t.description,
      resources: t.resources ?? [],
      assigneeIds: t.assignees?.length ? t.assignees.map((a) => String(a.id)) : t.assigneeId ? [String(t.assigneeId)] : [],
      clientId: t.clientId ? String(t.clientId) : "",
      projectId: t.projectId ? String(t.projectId) : "",
      dueDate: t.dueDate ?? "",
      priority: t.priority,
      status: t.status,
      repeatKind: t.repeatKind ?? "none",
      notify: false,
    };
  }

  // /tasks?task=12 opens that task straight away (the calendar links here).
  useEffect(() => {
    const wanted = deepLinkRef.current;
    if (wanted === null || !tasks) return;
    const found = tasks.find((t) => t.id === wanted);
    if (!found) return;
    deepLinkRef.current = null;
    setEditing(taskToDraft(found));
  }, [tasks]);

  // Projects in the picker sit under their client, so a long list stays scannable.
  const projectGroups = (() => {
    const groups: Array<{ key: string; label: string; items: { id: number; name: string }[] }> = [];
    const index = new Map<string, number>();
    for (const p of projects) {
      const key = p.clientId ? String(p.clientId) : "";
      let at = index.get(key);
      if (at === undefined) {
        at = groups.length;
        index.set(key, at);
        groups.push({
          key,
          label: p.clientId ? clients.find((c) => c.id === p.clientId)?.name ?? "Client" : "No client",
          items: [],
        });
      }
      groups[at].items.push({ id: p.id, name: p.name });
    }
    // "No client" belongs at the end, not between two client names.
    return groups.sort((a, b) => (a.key === "" ? 1 : b.key === "" ? -1 : a.label.localeCompare(b.label)));
  })();
  const selectedProject = editing ? projects.find((p) => String(p.id) === editing.projectId) : undefined;
  const projectLocksClient = Boolean(selectedProject?.clientId);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Tasks"
        description={`${openCount} open · ${overdueCount} overdue · ${doneCount} done`}
        actions={
          <button onClick={() => setEditing(newDraft())} className={btn.primary}>
            <Plus /> New task
          </button>
        }
      />

      <Card className="overflow-hidden">
        {/* View toolbar */}
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200/90 px-2 py-1.5">
          <div className="flex items-center rounded-md bg-slate-100/80 p-0.5">
            <button
              type="button"
              onClick={() => switchView("list")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[12px] font-medium transition",
                view === "list" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
              )}
            >
              <Rows3 className="size-3.5" /> List
            </button>
            <button
              type="button"
              onClick={() => switchView("board")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[12px] font-medium transition",
                view === "board" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
              )}
            >
              <Columns3 className="size-3.5" /> Board
            </button>
          </div>

          <span className="mx-1 h-4 w-px bg-slate-200" />

          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === "group" ? null : "group")}
              className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-100"
            >
              <Layers className="size-3.5" />
              <span className="hidden sm:inline">Group:</span> {groupBy}
              <ChevronDown className="size-3" />
            </button>
            {openMenu === "group" && (
              <Popover onClose={() => setOpenMenu(null)}>
                {(["status", "priority", "assignee", "due"] as GroupBy[]).map((g) => (
                  <MenuItem key={g} active={g === groupBy} onClick={() => switchGroup(g)}>
                    {g === "status" ? "Status" : g === "priority" ? "Priority" : g === "assignee" ? "Assignee" : "Due date"}
                  </MenuItem>
                ))}
              </Popover>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === "filter" ? null : "filter")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2 py-1 text-[12px] font-medium transition hover:bg-slate-100",
                filtersActive ? "text-brand-700" : "text-slate-600",
              )}
            >
              <ListFilter className="size-3.5" /> Filter
              {filtersActive && <span className="size-1.5 rounded-full bg-brand-500" />}
            </button>
            {openMenu === "filter" && (
              <Popover onClose={() => setOpenMenu(null)} className="w-64">
                <div className="space-y-2 p-1">
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">Assignee</label>
                  <select
                    value={assigneeFilter}
                    onChange={(e) => setAssigneeFilter(e.target.value)}
                    className={cn(inputCls, "h-8 py-1 text-xs")}
                  >
                    <option value="all">Everyone</option>
                    <option value="none">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <label className="block pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Project</label>
                  <select
                    value={projectFilter}
                    onChange={(e) => setProjectFilter(e.target.value)}
                    className={cn(inputCls, "h-8 py-1 text-xs")}
                  >
                    <option value="all">Any project</option>
                    <option value="none">No project</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <label className="block pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Priority</label>
                  <select
                    value={priorityFilter}
                    onChange={(e) => setPriorityFilter(e.target.value)}
                    className={cn(inputCls, "h-8 py-1 text-xs")}
                  >
                    <option value="all">Any</option>
                    {PRIORITY_ORDER.map((p) => (
                      <option key={p} value={p}>
                        {PRIORITY_META[p].label}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-2 pt-1 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={overdueOnly}
                      onChange={(e) => setOverdueOnly(e.target.checked)}
                      className="size-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    Only overdue
                  </label>
                  {filtersActive && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="w-full rounded-md bg-slate-100 px-2 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-200"
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              </Popover>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === "sort" ? null : "sort")}
              className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-100"
            >
              <ArrowUpDown className="size-3.5" />
              <span className="hidden sm:inline">{sort === "due" ? "Due date" : sort === "priority" ? "Priority" : "Updated"}</span>
              <span className="sm:hidden">{sort === "due" ? "Due" : sort === "priority" ? "Priority" : "Recent"}</span>
              <ChevronDown className="size-3" />
            </button>
            {openMenu === "sort" && (
              <Popover onClose={() => setOpenMenu(null)}>
                <MenuItem active={sort === "due"} onClick={() => { setSort("due"); setOpenMenu(null); }}>
                  Due date
                </MenuItem>
                <MenuItem active={sort === "priority"} onClick={() => { setSort("priority"); setOpenMenu(null); }}>
                  Priority
                </MenuItem>
                <MenuItem active={sort === "newest"} onClick={() => { setSort("newest"); setOpenMenu(null); }}>
                  Recently updated
                </MenuItem>
              </Popover>
            )}
          </div>

          <div className="relative order-last w-full sm:order-none sm:ml-auto sm:w-auto">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks…"
              aria-label="Search tasks"
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 pl-7 pr-2 text-[12px] text-slate-800 outline-none transition focus:border-brand-400 focus:bg-white sm:h-7 sm:w-52"
            />
          </div>
        </div>

        {/* Content */}
        {tasks === null ? (
          <div className="divide-y divide-slate-100">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-2 px-4 py-2.5">
                <div className="size-4 animate-pulse rounded bg-slate-100" />
                <div className="h-3 w-2/5 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : all.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<ListChecks className="size-6" />}
              title="No tasks yet"
              description="Create your first task, assign it to a teammate and Chitti will notify them on WhatsApp."
              action={
                <button onClick={() => setEditing(newDraft())} className={btn.primary}>
                  <Plus /> New task
                </button>
              }
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Search className="size-6" />}
              title="No tasks match"
              description="Change or clear the filters to see the rest of the board."
              action={
                <button onClick={clearFilters} className={btn.secondary}>
                  <X /> Clear filters
                </button>
              }
            />
          </div>
        ) : view === "board" ? (
          <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain p-3 scrollbar-thin">
            {visibleGroups.map((g) => (
              <div
                key={g.key}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTarget(g.key);
                }}
                onDragLeave={() => setDropTarget((cur) => (cur === g.key ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = Number(e.dataTransfer.getData("text/plain"));
                  const task = all.find((t) => t.id === id);
                  if (task) void moveTo(task, g.key);
                }}
                className={cn(
                  "flex w-[85vw] max-w-[300px] shrink-0 snap-start flex-col rounded-lg bg-slate-50/80 p-2 transition sm:w-[264px] sm:max-w-none",
                  dropTarget === g.key && "bg-brand-50 ring-2 ring-brand-200",
                )}
              >
                <div className="mb-2 flex items-center gap-1.5 px-1">
                  <span className={cn("size-2 rounded-full", g.dot)} />
                  <p className="text-[12px] font-semibold text-slate-700">{g.label}</p>
                  <span className="rounded bg-white px-1.5 text-[11px] font-medium text-slate-500">{g.tasks.length}</span>
                  {g.addable && (
                    <button
                      type="button"
                      onClick={() => setEditing(draftForGroup(g.key))}
                      className="ml-auto grid size-6 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                      title="Add task here"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  {g.tasks.map(boardCard)}
                  {g.tasks.length === 0 && (
                    <p className="rounded-md border border-dashed border-slate-200 px-2 py-3 text-center text-[11px] text-slate-400">
                      Drop tasks here
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div>
            <div className="hidden grid-cols-[16px_minmax(0,1fr)_84px_150px_100px_112px_92px_60px] items-center gap-2 border-b border-slate-200/80 bg-slate-50/80 px-4 py-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-400 xl:grid">
              <span />
              <span>Task</span>
              <span>Priority</span>
              <span>Project</span>
              <span>Due date</span>
              <span>Assignee</span>
              <span>Status</span>
              <span />
            </div>
            {visibleGroups.map((g) => {
              const collapsed = collapsedGroups.includes(g.key);
              return (
                <div key={g.key}>
                  <div className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50/60 px-3 py-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((prev) =>
                          prev.includes(g.key) ? prev.filter((k) => k !== g.key) : [...prev, g.key],
                        )
                      }
                      className="grid size-5 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                      aria-label={collapsed ? "Expand group" : "Collapse group"}
                    >
                      <ChevronDown className={cn("size-3.5 transition-transform", collapsed && "-rotate-90")} />
                    </button>
                    <span className={cn("size-2 rounded-sm", g.dot)} />
                    <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-600">{g.label}</p>
                    <span className="rounded bg-white px-1.5 text-[11px] font-medium text-slate-500">{g.tasks.length}</span>
                    {g.addable && (
                      <button
                        type="button"
                        onClick={() => setEditing(draftForGroup(g.key))}
                        className="ml-1 grid size-5 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                        title="Add task to this group"
                      >
                        <Plus className="size-3.5" />
                      </button>
                    )}
                  </div>

                  {!collapsed && (
                    <div className="divide-y divide-slate-100/80">
                      {g.tasks.map(listRow)}
                      {g.tasks.length === 0 && (
                        <button
                          type="button"
                          onClick={() => setEditing(draftForGroup(g.key))}
                          className="flex w-full items-center gap-1.5 px-4 py-2 text-left text-[12px] text-slate-400 transition hover:bg-slate-50 hover:text-slate-600"
                        >
                          <Plus className="size-3.5" /> Add task
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Slide-over task panel */}
      {editing && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]" onClick={() => setEditing(null)} />
          <aside className="relative z-10 flex h-full w-full max-w-[440px] flex-col border-l border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2 text-[12px] text-slate-500">
                <ListChecks className="size-3.5" />
                Tasks
                <span className="text-slate-300">/</span>
                <span className="font-medium text-slate-700">{editing.id ? `#${editing.id}` : "New task"}</span>
              </div>
              <div className="flex items-center gap-1">
                {editing.id && (
                  <button
                    type="button"
                    onClick={() => {
                      const t = all.find((x) => x.id === editing.id);
                      if (t) void remove(t);
                    }}
                    className="grid size-7 place-items-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Delete task"
                  >
                    <Trash2 className="size-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="grid size-7 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Close"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            <form onSubmit={save} className="flex flex-1 flex-col overflow-y-auto">
              <div className="space-y-4 p-4">
                <input
                  ref={titleRef}
                  required
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  placeholder="Task name"
                  className="w-full rounded-md border-0 bg-transparent px-0 text-lg font-semibold text-slate-900 outline-none placeholder:text-slate-300 focus:ring-0"
                />

                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                  <Field label="Status">
                    <select
                      value={editing.status}
                      onChange={(e) => setEditing({ ...editing, status: e.target.value as Status })}
                      className={cn(inputCls, "h-8 py-0 text-xs")}
                    >
                      {STATUS_ORDER.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_META[s].label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Priority">
                    <select
                      value={editing.priority}
                      onChange={(e) => setEditing({ ...editing, priority: e.target.value })}
                      className={cn(inputCls, "h-8 py-0 text-xs")}
                    >
                      {PRIORITY_ORDER.map((p) => (
                        <option key={p} value={p}>
                          {PRIORITY_META[p].label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Assignees">
                    <div className="relative" ref={assigneeMenuRef}>
                      <button
                        type="button"
                        onClick={() => setAssigneeOpen((v) => !v)}
                        className={cn(inputCls, "flex h-8 w-full items-center justify-between gap-2 px-2 text-left text-xs")}
                        aria-haspopup="listbox"
                        aria-expanded={assigneeOpen}
                      >
                        <span className={cn("truncate", !editing.assigneeIds.length && "text-slate-400")}>
                          {assigneeLabel(editing.assigneeIds)}
                        </span>
                        <ChevronDown className={cn("size-3.5 shrink-0 text-slate-400 transition-transform", assigneeOpen && "rotate-180")} />
                      </button>
                      {assigneeOpen && (
                        <ul role="listbox" className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-md border border-slate-200 bg-white p-1 shadow-lg">
                          {members.map((m) => {
                            const checked = editing.assigneeIds.includes(String(m.id));
                            return (
                              <li key={m.id}>
                                <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleAssignee(String(m.id))}
                                    className="size-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                                  />
                                  <span className="flex-1 truncate">{m.name}</span>
                                  {editing.assigneeIds[0] === String(m.id) && (
                                    <span className="text-[10px] font-semibold uppercase tracking-wide text-brand-600">Lead</span>
                                  )}
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                    <p className="mt-1 text-[10px] text-slate-400">Tick several to share the task. The first name is the lead.</p>
                  </Field>
                  <Field label="Due date">
                    <input
                      type="date"
                      value={editing.dueDate}
                      onChange={(e) => setEditing({ ...editing, dueDate: e.target.value })}
                      className={cn(inputCls, "h-8 py-0 text-xs")}
                    />
                  </Field>
                  <Field label="Project">
                    <select
                      value={editing.projectId}
                      onChange={(e) => {
                        const next = e.target.value;
                        const picked = projects.find((p) => String(p.id) === next);
                        const previous = projects.find((p) => String(p.id) === editing.projectId);
                        const clientCameFromProject = Boolean(
                          previous?.clientId && String(previous.clientId) === editing.clientId,
                        );
                        setEditing({
                          ...editing,
                          projectId: next,
                          // A project carries its client with it, so the two fields never disagree —
                          // and un-picking the project takes that auto-filled client back out.
                          clientId: picked?.clientId
                            ? String(picked.clientId)
                            : !next && clientCameFromProject
                              ? ""
                              : editing.clientId,
                        });
                      }}
                      className={cn(inputCls, "h-8 py-0 text-xs")}
                    >
                      <option value="">No project</option>
                      {/* A task filed under an archived project keeps it; the picker just says so. */}
                      {editing.projectId && !projects.some((p) => String(p.id) === editing.projectId) && (
                        <option value={editing.projectId}>Project #{editing.projectId} (archived)</option>
                      )}
                      {projectGroups.map((g) => (
                        <optgroup key={g.key || "none"} label={g.label}>
                          {g.items.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </Field>
                  <Field label="Client">
                    <select
                      value={editing.clientId}
                      disabled={projectLocksClient}
                      onChange={(e) => {
                        const next = e.target.value;
                        const current = projects.find((p) => String(p.id) === editing.projectId);
                        // Choosing a different client detaches the task from a project owned by the old one.
                        const keepProject = !current?.clientId || String(current.clientId) === next;
                        setEditing({ ...editing, clientId: next, projectId: keepProject ? editing.projectId : "" });
                      }}
                      className={cn(inputCls, "h-8 py-0 text-xs", projectLocksClient && "bg-slate-50 text-slate-500")}
                    >
                      <option value="">No client</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    {projectLocksClient && (
                      <span className="mt-1 block text-[10px] font-normal normal-case tracking-normal text-slate-400">
                        Comes from the selected project
                      </span>
                    )}
                  </Field>
                  <div className="col-span-2">
                    <Field label="Repeat">
                      <select
                        value={editing.repeatKind}
                        onChange={(e) => setEditing({ ...editing, repeatKind: e.target.value })}
                        className={cn(inputCls, "h-8 py-0 text-xs")}
                      >
                        {REPEAT_KINDS.map((k) => (
                          <option key={k} value={k}>
                            {REPEAT_LABEL[k]}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  {editing.assigneeIds.length > 0 && (
                    <label className="col-span-2 flex items-start gap-2 rounded-lg bg-emerald-50/70 px-2.5 py-2 text-[11px] leading-relaxed text-emerald-900 ring-1 ring-inset ring-emerald-100">
                      <input
                        type="checkbox"
                        checked={editing.notify}
                        onChange={(e) => setEditing({ ...editing, notify: e.target.checked })}
                        className="mt-0.5 size-3.5 rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>
                        Send {assigneeLabel(editing.assigneeIds, true).replace(/^Unassigned$/, "them")} the details on WhatsApp{" "}
                        {editing.id ? "when I save" : "with the assignment"}
                      </span>
                    </label>
                  )}
                </div>

                <div>
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Resource</p>
                  {editing.resources.length > 0 && (
                    <ul className="mb-2 space-y-1">
                      {editing.resources.map((r, i) => (
                        <li
                          key={`${r.url}-${i}`}
                          className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50/60 px-2.5 py-1.5"
                        >
                          <a
                            href={r.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={r.url}
                            className="min-w-0 flex-1 truncate text-[13px] font-medium text-brand-700 hover:underline"
                          >
                            {r.title}
                          </a>
                          <span className="hidden max-w-[40%] truncate text-[11px] text-slate-400 md:block">{r.url}</span>
                          <button
                            type="button"
                            onClick={() => removeResource(i)}
                            className="grid size-6 shrink-0 place-items-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Remove resource"
                            aria-label={`Remove resource ${r.title}`}
                          >
                            <X className="size-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex gap-2">
                    <input
                      value={resourceDraft.title}
                      onChange={(e) => setResourceDraft((d) => ({ ...d, title: e.target.value }))}
                      placeholder="Title"
                      maxLength={200}
                      aria-label="Resource title"
                      className={cn(inputCls, "h-8 min-w-0 flex-1 px-2.5 py-0 text-xs")}
                    />
                    <input
                      value={resourceDraft.url}
                      onChange={(e) => setResourceDraft((d) => ({ ...d, url: e.target.value }))}
                      placeholder="https://…"
                      maxLength={2000}
                      aria-label="Resource URL"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addResource();
                        }
                      }}
                      className={cn(inputCls, "h-8 min-w-0 flex-[2] px-2.5 py-0 text-xs")}
                    />
                    <button
                      type="button"
                      onClick={addResource}
                      className={cn(btn.secondary, "h-8 shrink-0 gap-1 px-2.5 py-0 text-xs [&_svg]:size-3.5")}
                    >
                      <Plus className="size-3.5" /> Add
                    </button>
                  </div>
                </div>

                <div>
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Description</p>
                  <textarea
                    rows={7}
                    value={editing.description}
                    onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    placeholder="Add context, links or acceptance notes…"
                    className="w-full rounded-md border border-slate-200 bg-slate-50/60 px-3 py-2 text-[13px] text-slate-800 outline-none transition focus:border-brand-400 focus:bg-white"
                  />
                </div>

                {(() => {
                  // What "done" means for this kind of work, from the task's own words.
                  const checks = definitionOfDone(editing.title, editing.description, 4);
                  if (!checks.length) return null;
                  const asNotes = checks.map((c) => `${c[0].toUpperCase()}${c.slice(1)}.`).join("\n");
                  return (
                    <div className="rounded-md border border-brand-100 bg-brand-50/40 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-700">Chitti&apos;s definition of done</p>
                        <button
                          type="button"
                          onClick={() =>
                            setEditing({
                              ...editing,
                              description: `${editing.description.replace(/\s+$/, "")}${editing.description.trim() ? "\n\n" : ""}Before you call it done:\n${asNotes}`,
                            })
                          }
                          className="text-[11px] font-semibold text-brand-700 hover:text-brand-800"
                        >
                          Add to description
                        </button>
                      </div>
                      <ul className="mt-1.5 space-y-1">
                        {checks.map((c) => (
                          <li key={c} className="flex items-start gap-2 text-[12px] leading-snug text-slate-600">
                            <Check className="mt-0.5 size-3 shrink-0 text-brand-500" />
                            {c[0].toUpperCase()}
                            {c.slice(1)}.
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}

                {error && <p className="rounded-md bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}
              </div>

              <div className="mt-auto flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-3">
                <button type="button" onClick={() => setEditing(null)} className={btn.ghost}>
                  Cancel
                </button>
                <button type="submit" disabled={saving} className={btn.primary}>
                  {saving ? <Loader2 className="animate-spin" /> : <Check />} {editing.id ? "Save" : "Create task"}
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}

    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</span>
      {children}
    </label>
  );
}

function Popover({
  children,
  onClose,
  className,
}: {
  children: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  return (
    <>
      <button type="button" className="fixed inset-0 z-10 cursor-default" onClick={onClose} aria-label="Close menu" />
      <div
        className={cn(
          "absolute left-0 top-full z-20 mt-1 min-w-40 max-w-[calc(100vw-1.5rem)] rounded-lg border border-slate-200 bg-white p-1 shadow-xl",
          className,
        )}
      >
        {children}
      </div>
    </>
  );
}

function MenuItem({
  children,
  active,
  onClick,
}: {
  children: ReactNode;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[12px] font-medium capitalize transition hover:bg-slate-100",
        active ? "text-brand-700" : "text-slate-600",
      )}
    >
      {children}
      {active && <Check className="size-3.5" />}
    </button>
  );
}
