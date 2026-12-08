"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  CircleDashed,
  CircleDollarSign,
  Flag,
  Loader2,
  MessageSquareText,
  Pencil,
  Plus,
  Send,
  Target,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Avatar, Card, Pill, btn, inputCls } from "./ui";
import { toast } from "./Toast";
import { useDialogDismiss } from "./useDialogDismiss";
import { HEALTH_STYLES, STATUS_LABEL, DuePill, daysUntil, type HealthLevel } from "./ProjectsBoard";
import { PRIORITY_STYLES, TASK_STATUS_LABEL, TASK_STATUS_STYLES, cn } from "@/lib/utils";
import { formatDay } from "@/lib/time";

type TaskRow = {
  id: number;
  title: string;
  status: "todo" | "in_progress" | "blocked" | "done";
  priority: string;
  dueDate: string | null;
  assigneeId: number | null;
  assigneeName: string | null;
  assigneeAvatar?: string | null;
  milestoneId: number | null;
};

type MilestoneRow = { id: number; title: string; dueDate: string | null; status: "open" | "done"; notes: string };

export type ProjectDetailData = {
  id: number;
  name: string;
  description: string;
  clientId: number | null;
  clientName: string | null;
  clientPhone: string | null;
  leadId: number | null;
  leadName: string | null;
  status: string;
  priority: string;
  startDate: string | null;
  dueDate: string | null;
  budget: string;
  counts: { total: number; open: number; done: number; blocked: number; inProgress: number; overdue: number; dueSoon: number; progress: number };
  health: { level: HealthLevel; label: string; reason: string };
  tasks: TaskRow[];
  milestones: MilestoneRow[];
  team: Array<{ id: number; name: string; avatar?: string | null; open: number }>;
};

type MemberOpt = { id: number; name: string };
type ClientOpt = { id: number; name: string };

const HEALTH_TEXT: Record<HealthLevel, string> = {
  on_track: "text-emerald-600",
  at_risk: "text-amber-600",
  off_track: "text-rose-600",
  done: "text-slate-600",
  not_started: "text-sky-600",
};

const NEXT_STATUS: Record<TaskRow["status"], TaskRow["status"]> = {
  todo: "in_progress",
  in_progress: "done",
  blocked: "in_progress",
  done: "todo",
};

export default function ProjectWorkspace({
  initialProject,
  members,
  clients,
  today,
}: {
  initialProject: ProjectDetailData;
  members: MemberOpt[];
  clients: ClientOpt[];
  today: string;
}) {
  const router = useRouter();
  const [project, setProject] = useState(initialProject);
  const [editing, setEditing] = useState<null | {
    name: string;
    clientId: string;
    leadId: string;
    status: string;
    priority: string;
    startDate: string;
    dueDate: string;
    budget: string;
    description: string;
  }>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // inline task composer
  const [taskTitle, setTaskTitle] = useState("");
  const [taskAssignee, setTaskAssignee] = useState("");
  const [taskDue, setTaskDue] = useState("");
  const [taskPriority, setTaskPriority] = useState("medium");
  const [addingTask, setAddingTask] = useState(false);

  // milestone composer
  const [msTitle, setMsTitle] = useState("");
  const [msDue, setMsDue] = useState("");
  const [addingMs, setAddingMs] = useState(false);

  useDialogDismiss(editing !== null, () => setEditing(null));

  function openEdit() {
    setEditing({
      name: project.name,
      clientId: project.clientId ? String(project.clientId) : "",
      leadId: project.leadId ? String(project.leadId) : "",
      status: project.status,
      priority: project.priority,
      startDate: project.startDate ?? "",
      dueDate: project.dueDate ?? "",
      budget: project.budget,
      description: project.description,
    });
  }

  async function refresh() {
    const res = await fetch(`/api/projects/${project.id}`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { project: ProjectDetailData };
      setProject(data.project);
    }
  }

  async function patchProject(body: Record<string, unknown>, message: string) {
    const res = await fetch(`/api/projects/${project.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      toast(data.error || "Could not save that", "error");
      return false;
    }
    await refresh();
    toast(message, "success");
    return true;
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...editing, clientId: editing.clientId || null, leadId: editing.leadId || null }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; project?: ProjectDetailData };
      if (!res.ok || !data.project) throw new Error(data.error || "Could not save the project");
      setProject(data.project);
      setEditing(null);
      toast("Project saved", "success");
      router.refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save the project");
    } finally {
      setBusy(false);
    }
  }

  async function removeProject() {
    if (!confirm(`Delete “${project.name}”? Its tasks stay, but the milestones go away.`)) return;
    const res = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast("Could not delete that project", "error");
      return;
    }
    toast("Project deleted", "info");
    router.push("/projects");
    router.refresh();
  }

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setAddingTask(true);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: taskTitle.trim(),
          projectId: project.id,
          assigneeId: taskAssignee || null,
          dueDate: taskDue || "",
          priority: taskPriority,
          notify: Boolean(taskAssignee), // the assignee gets the brief on WhatsApp, same as the task board
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not add that task");
      setTaskTitle("");
      setTaskDue("");
      await refresh();
      toast("Task added", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not add that task", "error");
    } finally {
      setAddingTask(false);
    }
  }

  async function moveTask(task: TaskRow, status: TaskRow["status"]) {
    const res = await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      toast(data.error || "Could not move that task", "error");
      return;
    }
    await refresh();
  }

  async function removeTask(task: TaskRow) {
    if (!confirm(`Delete “${task.title}”?`)) return;
    const res = await fetch(`/api/tasks/${task.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast("Could not delete that task", "error");
      return;
    }
    await refresh();
    toast("Task deleted", "info");
  }

  async function addMilestone(e: React.FormEvent) {
    e.preventDefault();
    if (!msTitle.trim()) return;
    setAddingMs(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/milestones`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: msTitle.trim(), dueDate: msDue || null }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not add that milestone");
      setMsTitle("");
      setMsDue("");
      await refresh();
      toast("Milestone added", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not add that milestone", "error");
    } finally {
      setAddingMs(false);
    }
  }

  async function toggleMilestone(m: MilestoneRow) {
    const res = await fetch(`/api/milestones/${m.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: m.status === "done" ? "open" : "done" }),
    });
    if (!res.ok) {
      toast("Could not update that milestone", "error");
      return;
    }
    await refresh();
  }

  async function removeMilestone(m: MilestoneRow) {
    if (!confirm(`Remove the milestone “${m.title}”?`)) return;
    const res = await fetch(`/api/milestones/${m.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast("Could not remove that milestone", "error");
      return;
    }
    await refresh();
    toast("Milestone removed", "info");
  }

  async function messageClient() {
    if (!project.clientId) return;
    if (!confirm(`Ask Chitti to send ${project.clientName} a progress update on WhatsApp?`)) return;
    const res = await fetch("/api/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "send_update", clientId: project.clientId, note: `${project.name}: ${project.counts.done} of ${project.counts.total} tasks done.` }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; delivered?: boolean };
    if (!res.ok) {
      toast(data.error || "Could not send that update", "error");
      return;
    }
    if (data.delivered === false) {
      toast(data.error || "Drafted, but WhatsApp is not connected so nothing was sent.", "error");
      return;
    }
    toast("Update sent to the client", "success");
  }

  const openTasks = project.tasks.filter((t) => t.status !== "done");
  const doneTasks = project.tasks.filter((t) => t.status === "done");
  const milestoneOverdue = (m: MilestoneRow) => m.status === "open" && m.dueDate && m.dueDate < today;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/projects" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800">
          <ArrowLeft className="size-3.5" /> Projects
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {project.clientId && (
            <button onClick={() => void messageClient()} className={btn.secondary}>
              <MessageSquareText /> Client update
            </button>
          )}
          <button onClick={openEdit} className={btn.secondary}>
            <Pencil /> Edit
          </button>
          <button onClick={() => void removeProject()} className={btn.danger}>
            <Trash2 /> Delete
          </button>
        </div>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{project.name}</h1>
              <Pill className={HEALTH_STYLES[project.health.level]}>{project.health.label}</Pill>
              <Pill className={PRIORITY_STYLES[project.priority] ?? PRIORITY_STYLES.medium}>
                <Flag className="size-3" /> {project.priority}
              </Pill>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {project.clientName ? (
                <Link href={`/clients?client=${project.clientId}`} className="font-medium text-slate-700 hover:text-brand-700">
                  {project.clientName}
                </Link>
              ) : (
                "Internal project"
              )}
              {project.leadName ? ` · led by ${project.leadName}` : ""}
              {project.budget ? ` · ${project.budget}` : ""}
            </p>
            {project.description && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">{project.description}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <select
                value={project.status}
                onChange={(e) => void patchProject({ status: e.target.value }, `Moved to ${STATUS_LABEL[e.target.value] ?? e.target.value}`)}
                className={cn(inputCls, "h-8 w-auto py-0 text-xs")}
                aria-label="Project status"
              >
                {Object.entries(STATUS_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {project.startDate && (
                <Pill className="bg-slate-100 text-slate-600 ring-slate-200">
                  <CalendarDays className="size-3" /> Start {formatDay(project.startDate)}
                </Pill>
              )}
              <DuePill dueDate={project.dueDate} today={today} />
              {project.counts.overdue > 0 && (
                <Pill className="bg-rose-50 text-rose-700 ring-rose-200">
                  <AlertTriangle className="size-3" /> {project.counts.overdue} overdue
                </Pill>
              )}
              {project.counts.blocked > 0 && (
                <Pill className="bg-amber-50 text-amber-700 ring-amber-200">{project.counts.blocked} blocked</Pill>
              )}
            </div>
          </div>

          <div className="w-full max-w-[15rem]">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Progress</span>
              <span className="text-2xl font-semibold tracking-tight text-slate-900">{project.counts.progress}%</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={cn(
                  "h-full rounded-full",
                  project.health.level === "off_track" ? "bg-rose-500" : project.health.level === "at_risk" ? "bg-amber-500" : "bg-brand-500",
                )}
                style={{ width: `${Math.max(project.counts.progress, 2)}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              {project.counts.done} of {project.counts.total} tasks · {project.counts.open} open
            </p>
            <p className={cn("mt-1 text-[11px] font-medium", HEALTH_TEXT[project.health.level])}>{project.health.reason}</p>
          </div>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {/* Milestones */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <Target className="size-4 text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900">Milestones</h2>
                <span className="text-[11px] text-slate-400">
                  {project.milestones.filter((m) => m.status === "done").length}/{project.milestones.length} done
                </span>
              </div>
            </div>

            {project.milestones.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500">No checkpoints yet. Add the first one below.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {project.milestones.map((m) => (
                  <li key={m.id} className="group flex items-center gap-3 px-4 py-2.5">
                    <button
                      onClick={() => void toggleMilestone(m)}
                      aria-label={m.status === "done" ? "Reopen milestone" : "Complete milestone"}
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border transition",
                        m.status === "done"
                          ? "border-emerald-500 bg-emerald-500 text-white"
                          : "border-slate-300 text-transparent hover:border-emerald-400 hover:text-emerald-400",
                      )}
                    >
                      <Check className="size-3" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className={cn("truncate text-sm", m.status === "done" ? "text-slate-400 line-through" : "font-medium text-slate-800")}>
                        {m.title}
                      </p>
                      {m.dueDate && (
                        <p className={cn("text-[11px]", milestoneOverdue(m) ? "font-medium text-rose-600" : "text-slate-500")}>
                          {formatDay(m.dueDate)}
                          {milestoneOverdue(m) ? " · behind" : ""}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => void removeMilestone(m)}
                      className="grid size-7 place-items-center rounded-lg text-slate-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                      aria-label="Remove milestone"
                    >
                      <X className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={addMilestone} className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5">
              <input
                value={msTitle}
                onChange={(e) => setMsTitle(e.target.value)}
                placeholder="Add a milestone (design sign-off, launch…)"
                className={cn(inputCls, "h-8 min-w-0 flex-1 py-1 text-xs")}
                aria-label="Milestone title"
              />
              <input
                type="date"
                value={msDue}
                onChange={(e) => setMsDue(e.target.value)}
                className={cn(inputCls, "h-8 w-auto py-1 text-xs")}
                aria-label="Milestone date"
              />
              <button type="submit" disabled={addingMs || !msTitle.trim()} className={cn(btn.secondary, "h-8 py-1")}>
                {addingMs ? <Loader2 className="animate-spin" /> : <Plus />} Add
              </button>
            </form>
          </Card>

          {/* Tasks */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900">Tasks</h2>
                <span className="text-[11px] text-slate-400">
                  {project.counts.open} open · {project.counts.done} done
                </span>
              </div>
              <Link href={`/tasks`} className="text-[11px] font-medium text-brand-600 hover:text-brand-700">
                Board
              </Link>
            </div>

            {openTasks.length === 0 && doneTasks.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500">No tasks yet — add the first one below.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {[...openTasks, ...doneTasks].map((t) => (
                  <li key={t.id} className="group flex items-center gap-3 px-4 py-2.5">
                    <button
                      onClick={() => void moveTask(t, t.status === "done" ? "todo" : "done")}
                      aria-label={t.status === "done" ? "Reopen task" : "Complete task"}
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border transition",
                        t.status === "done"
                          ? "border-emerald-500 bg-emerald-500 text-white"
                          : "border-slate-300 text-transparent hover:border-emerald-400 hover:text-emerald-400",
                      )}
                    >
                      <Check className="size-3" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className={cn("truncate text-sm", t.status === "done" ? "text-slate-400 line-through" : "text-slate-800")}>{t.title}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <Pill className={TASK_STATUS_STYLES[t.status]}>{TASK_STATUS_LABEL[t.status]}</Pill>
                        <Pill className={PRIORITY_STYLES[t.priority] ?? PRIORITY_STYLES.medium}>{t.priority}</Pill>
                        {t.dueDate && <DuePill dueDate={t.dueDate} today={today} done={t.status === "done"} />}
                        {t.assigneeName && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                            <Avatar name={t.assigneeName} size="sm" src={t.assigneeAvatar} /> {t.assigneeName}
                          </span>
                        )}
                      </div>
                    </div>
                    <select
                      value={t.status}
                      onChange={(e) => void moveTask(t, e.target.value as TaskRow["status"])}
                      className="hidden h-7 w-auto rounded-md border border-slate-200 bg-white px-1.5 text-[11px] text-slate-600 sm:block"
                      aria-label="Task status"
                    >
                      {(["todo", "in_progress", "blocked", "done"] as const).map((s) => (
                        <option key={s} value={s}>
                          {TASK_STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => void removeTask(t)}
                      className="grid size-7 place-items-center rounded-lg text-slate-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                      aria-label="Delete task"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={addTask} className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5">
              <input
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Add a task…"
                className={cn(inputCls, "h-8 min-w-0 flex-1 py-1 text-xs")}
                aria-label="Task title"
              />
              <select
                value={taskAssignee}
                onChange={(e) => setTaskAssignee(e.target.value)}
                className={cn(inputCls, "h-8 w-auto py-1 text-xs")}
                aria-label="Assignee"
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.id} value={String(m.id)}>
                    {m.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={taskDue}
                onChange={(e) => setTaskDue(e.target.value)}
                className={cn(inputCls, "h-8 w-auto py-1 text-xs")}
                aria-label="Task due date"
              />
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value)}
                className={cn(inputCls, "h-8 w-auto py-1 text-xs")}
                aria-label="Task priority"
              >
                {["low", "medium", "high", "urgent"].map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <button type="submit" disabled={addingTask || !taskTitle.trim()} className={cn(btn.primary, "h-8 py-1")}>
                {addingTask ? <Loader2 className="animate-spin" /> : <Plus />} Add
              </button>
            </form>
          </Card>
        </div>

        {/* Side column */}
        <div className="space-y-5">
          <Card className="p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Users className="size-4 text-slate-400" /> Who is on it
            </h2>
            {project.team.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No tasks assigned yet.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {project.team.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <Avatar name={m.name} size="sm" src={m.avatar} />
                      <span className="truncate text-sm text-slate-700">{m.name}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-500">{m.open} open</span>
                  </li>
                ))}
              </ul>
            )}
            {project.leadName && (
              <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">Owner: {project.leadName}</p>
            )}
          </Card>

          <Card className="p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CircleDashed className="size-4 text-slate-400" /> Details
            </h2>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Client</dt>
                <dd className="truncate font-medium text-slate-800">{project.clientName ?? "Internal"}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Budget</dt>
                <dd className="truncate font-medium text-slate-800">{project.budget || "Not set"}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Start</dt>
                <dd className="font-medium text-slate-800">{project.startDate ? formatDay(project.startDate) : "—"}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Deadline</dt>
                <dd className={cn("font-medium", project.dueDate && daysUntil(project.dueDate, today) < 0 ? "text-rose-600" : "text-slate-800")}>
                  {project.dueDate ? `${formatDay(project.dueDate)} (${daysUntil(project.dueDate, today)}d)` : "—"}
                </dd>
              </div>
            </dl>
            {project.clientPhone && (
              <p className="mt-3 flex items-center gap-1.5 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                <CircleDollarSign className="size-3.5" /> {project.clientPhone}
              </p>
            )}
          </Card>

          <Card className="bg-brand-50/40 p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Send className="size-4 text-brand-500" /> Next step
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              {project.counts.total === 0
                ? "Add tasks so Chitti can track progress and tell the client where things stand."
                : project.health.level === "off_track"
                  ? "Something is overdue. Clear or reschedule it first, then the health goes back to green."
                  : project.health.level === "at_risk"
                    ? "The deadline is close compared to the work left. Trim scope or move the date."
                    : "Nothing is on fire. Keep ticking tasks off and the health stays green."}
            </p>
          </Card>
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs" onClick={() => setEditing(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit project"
            onClick={(event) => event.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Edit project</h2>
              <button type="button" onClick={() => setEditing(null)} className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={saveEdit} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Project name</label>
                <input required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={inputCls} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Client</label>
                  <select value={editing.clientId} onChange={(e) => setEditing({ ...editing, clientId: e.target.value })} className={inputCls}>
                    <option value="">Internal / none</option>
                    {clients.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Owner</label>
                  <select value={editing.leadId} onChange={(e) => setEditing({ ...editing, leadId: e.target.value })} className={inputCls}>
                    <option value="">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.id} value={String(m.id)}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Start</label>
                  <input type="date" value={editing.startDate} onChange={(e) => setEditing({ ...editing, startDate: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Due</label>
                  <input type="date" value={editing.dueDate} onChange={(e) => setEditing({ ...editing, dueDate: e.target.value })} className={inputCls} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Status</label>
                  <select value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })} className={inputCls}>
                    {Object.entries(STATUS_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Priority</label>
                  <select value={editing.priority} onChange={(e) => setEditing({ ...editing, priority: e.target.value })} className={inputCls}>
                    {["low", "medium", "high", "urgent"].map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Budget</label>
                  <input value={editing.budget} onChange={(e) => setEditing({ ...editing, budget: e.target.value })} placeholder="$4,000" className={inputCls} />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">What is it?</label>
                <textarea
                  rows={3}
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  className={inputCls}
                />
              </div>
              {formError && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{formError}</p>}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button type="button" onClick={() => setEditing(null)} className={btn.secondary}>
                  Cancel
                </button>
                <button type="submit" disabled={busy} className={btn.primary}>
                  {busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
