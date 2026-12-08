"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  CircleDashed,
  FolderKanban,
  Loader2,
  Plus,
  Search,
  Target,
  Users,
  X,
} from "lucide-react";
import { Avatar, Card, EmptyState, PageHeader, Pill, btn, inputCls } from "./ui";
import { toast } from "./Toast";
import { useDialogDismiss } from "./useDialogDismiss";
import { PRIORITY_STYLES, cn } from "@/lib/utils";
import { formatDay } from "@/lib/time";

export type HealthLevel = "on_track" | "at_risk" | "off_track" | "done" | "not_started";

export type ProjectCardData = {
  id: number;
  name: string;
  description: string;
  clientId: number | null;
  clientName: string | null;
  leadId: number | null;
  leadName: string | null;
  leadAvatar?: string | null;
  status: string;
  priority: string;
  startDate: string | null;
  dueDate: string | null;
  budget: string;
  counts: { total: number; open: number; done: number; blocked: number; inProgress: number; overdue: number; dueSoon: number; progress: number };
  milestonesTotal: number;
  milestonesDone: number;
  nextMilestone: { id: number; title: string; dueDate: string | null } | null;
  lateMilestones: number;
  health: { level: HealthLevel; label: string; reason: string };
};

type ClientOpt = { id: number; name: string };
type MemberOpt = { id: number; name: string };

export const HEALTH_STYLES: Record<HealthLevel, string> = {
  on_track: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  at_risk: "bg-amber-50 text-amber-700 ring-amber-200",
  off_track: "bg-rose-50 text-rose-700 ring-rose-200",
  done: "bg-slate-100 text-slate-600 ring-slate-200",
  not_started: "bg-sky-50 text-sky-700 ring-sky-200",
};

export const STATUS_LABEL: Record<string, string> = {
  planned: "Planned",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  archived: "Archived",
};

const STATUS_PILL: Record<string, string> = {
  planned: "bg-sky-50 text-sky-700 ring-sky-200",
  active: "bg-brand-50 text-brand-700 ring-brand-200",
  on_hold: "bg-amber-50 text-amber-700 ring-amber-200",
  completed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  archived: "bg-slate-100 text-slate-500 ring-slate-200",
};

export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** `done` tasks are never "overdue" — their date is history, not a warning. */
export function DuePill({ dueDate, today, done = false }: { dueDate: string | null; today: string; done?: boolean }) {
  if (!dueDate) return null;
  const left = daysUntil(dueDate, today);
  const tone = done
    ? "bg-slate-100 text-slate-500 ring-slate-200"
    : left < 0
      ? "bg-rose-50 text-rose-700 ring-rose-200"
      : left <= 7
        ? "bg-amber-50 text-amber-700 ring-amber-200"
        : "bg-slate-100 text-slate-600 ring-slate-200";
  const when = done ? "Was due" : left < 0 ? `${Math.abs(left)}d overdue` : left === 0 ? "Due today" : `${left}d left`;
  return (
    <Pill className={tone}>
      <CalendarDays className="size-3" />
      {when}
      {done ? " " : " · "}
      {formatDay(dueDate)}
    </Pill>
  );
}

type Draft = {
  name: string;
  clientId: string;
  leadId: string;
  status: string;
  priority: string;
  startDate: string;
  dueDate: string;
  budget: string;
  description: string;
};

const emptyDraft = (clients: ClientOpt[]): Draft => ({
  name: "",
  clientId: clients[0] ? String(clients[0].id) : "",
  leadId: "",
  status: "active",
  priority: "medium",
  startDate: "",
  dueDate: "",
  budget: "",
  description: "",
});

export default function ProjectsBoard({
  initialProjects,
  clients,
  members,
  today,
  initialClientFilter = "",
}: {
  initialProjects: ProjectCardData[];
  clients: ClientOpt[];
  members: MemberOpt[];
  today: string;
  initialClientFilter?: string;
}) {
  const [projects, setProjects] = useState<ProjectCardData[]>(initialProjects);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("open");
  const [clientFilter, setClientFilter] = useState(initialClientFilter);
  const [sort, setSort] = useState<"attention" | "due" | "name">("attention");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useDialogDismiss(draft !== null, () => setDraft(null));

  const stats = useMemo(() => {
    const open = projects.filter((p) => p.status === "active" || p.status === "planned");
    return {
      active: projects.filter((p) => p.status === "active").length,
      atRisk: projects.filter((p) => p.health.level === "at_risk" || p.health.level === "off_track").length,
      openTasks: open.reduce((n, p) => n + p.counts.open, 0),
      overdue: projects.reduce((n, p) => n + p.counts.overdue, 0),
      delivered: projects.filter((p) => p.status === "completed").length,
    };
  }, [projects]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = projects.filter((p) => {
      if (status === "open" && p.status !== "active" && p.status !== "planned") return false;
      if (status === "risk" && p.health.level !== "at_risk" && p.health.level !== "off_track") return false;
      if (status !== "all" && status !== "open" && status !== "risk" && p.status !== status) return false;
      if (clientFilter && String(p.clientId ?? "") !== clientFilter) return false;
      if (!needle) return true;
      return (
        p.name.toLowerCase().includes(needle) ||
        (p.clientName ?? "").toLowerCase().includes(needle) ||
        (p.leadName ?? "").toLowerCase().includes(needle)
      );
    });
    const riskRank: Record<HealthLevel, number> = { off_track: 0, at_risk: 1, on_track: 2, not_started: 3, done: 4 };
    return rows.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "due") {
        if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.dueDate) return -1;
        if (b.dueDate) return 1;
        return a.name.localeCompare(b.name);
      }
      const diff = riskRank[a.health.level] - riskRank[b.health.level];
      if (diff !== 0) return diff;
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      return a.name.localeCompare(b.name);
    });
  }, [projects, query, status, clientFilter, sort]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft || !draft.name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...draft,
          clientId: draft.clientId || null,
          leadId: draft.leadId || null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; project?: ProjectCardData };
      if (!res.ok || !data.project) throw new Error(data.error || "Could not create that project");
      setProjects((prev) => [data.project as ProjectCardData, ...prev]);
      setDraft(null);
      toast("Project created", "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create that project");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Projects"
        description="Every client engagement in one place — milestones, tasks, health and who owns it."
        actions={
          <button onClick={() => setDraft(emptyDraft(clients))} className={btn.primary}>
            <Plus /> New project
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Active", value: stats.active, hint: `${projects.length} total`, icon: FolderKanban, tone: "bg-brand-50 text-brand-600" },
          { label: "Needs attention", value: stats.atRisk, hint: "At risk or off track", icon: AlertTriangle, tone: "bg-amber-50 text-amber-600" },
          { label: "Open tasks", value: stats.openTasks, hint: `${stats.overdue} overdue`, icon: Target, tone: "bg-sky-50 text-sky-600" },
          { label: "Delivered", value: stats.delivered, hint: "Completed projects", icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-600" },
        ].map((tile) => (
          <Card key={tile.label} className="p-4">
            <div className="flex items-start justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{tile.label}</p>
              <span className={cn("grid size-7 place-items-center rounded-lg", tile.tone)}>
                <tile.icon className="size-3.5" />
              </span>
            </div>
            <p className="mt-2 text-2xl font-semibold leading-none tracking-tight text-slate-900">{tile.value}</p>
            <p className="mt-1 text-[11px] text-slate-500">{tile.hint}</p>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects, clients, owners…"
            className={cn(inputCls, "pl-9")}
            aria-label="Search projects"
          />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={cn(inputCls, "h-9 w-auto py-1 text-xs")} aria-label="Filter by status">
          <option value="open">Active & planned</option>
          <option value="risk">Needs attention</option>
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="planned">Planned</option>
          <option value="on_hold">On hold</option>
          <option value="completed">Completed</option>
          <option value="archived">Archived</option>
        </select>
        <select
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
          className={cn(inputCls, "h-9 w-auto py-1 text-xs")}
          aria-label="Filter by client"
        >
          <option value="">All clients</option>
          {clients.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className={cn(inputCls, "h-9 w-auto py-1 text-xs")} aria-label="Sort projects">
          <option value="attention">Needs attention first</option>
          <option value="due">Due soonest</option>
          <option value="name">Name A–Z</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="size-6" />}
          title={projects.length === 0 ? "No projects yet" : "Nothing matches that"}
          description={
            projects.length === 0
              ? "A project holds the client, the milestones and the tasks. Start with your first engagement and Chitti will track its health from the work inside it."
              : "Try a different status, client or search."
          }
          action={
            projects.length === 0 ? (
              <button onClick={() => setDraft(emptyDraft(clients))} className={btn.primary}>
                <Plus /> New project
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((p) => (
            <Card key={p.id} className="flex flex-col p-5 transition hover:border-slate-300">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={`/projects/${p.id}`} className="block truncate font-semibold text-slate-900 hover:text-brand-700">
                    {p.name}
                  </Link>
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    {p.clientName ?? "Internal project"}
                    {p.budget ? ` · ${p.budget}` : ""}
                  </p>
                </div>
                <Pill className={HEALTH_STYLES[p.health.level]} title={p.health.reason}>
                  {p.health.label}
                </Pill>
              </div>

              <div className="mt-3">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                  <span>
                    {p.counts.done}/{p.counts.total} tasks
                    {p.milestonesTotal > 0 ? ` · ${p.milestonesDone}/${p.milestonesTotal} milestones` : ""}
                  </span>
                  <span className="font-semibold text-slate-700">{p.counts.progress}%</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      p.health.level === "off_track" ? "bg-rose-500" : p.health.level === "at_risk" ? "bg-amber-500" : "bg-brand-500",
                    )}
                    style={{ width: `${Math.max(p.counts.progress, 2)}%` }}
                  />
                </div>
              </div>

              <p className="mt-2.5 flex items-start gap-1.5 text-xs text-slate-500">
                <CircleDashed className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                <span className="line-clamp-1">
                  {p.nextMilestone
                    ? `Next: ${p.nextMilestone.title}${p.nextMilestone.dueDate ? ` · ${formatDay(p.nextMilestone.dueDate)}` : ""}`
                    : "No milestone planned yet"}
                </span>
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <Pill className={STATUS_PILL[p.status] ?? STATUS_PILL.active}>{STATUS_LABEL[p.status] ?? p.status}</Pill>
                <Pill className={PRIORITY_STYLES[p.priority] ?? PRIORITY_STYLES.medium}>{p.priority}</Pill>
                <DuePill dueDate={p.dueDate} today={today} />
                {p.counts.overdue > 0 && (
                  <Pill className="bg-rose-50 text-rose-700 ring-rose-200">
                    <AlertTriangle className="size-3" /> {p.counts.overdue} overdue
                  </Pill>
                )}
                {p.counts.blocked > 0 && (
                  <Pill className="bg-amber-50 text-amber-700 ring-amber-200">{p.counts.blocked} blocked</Pill>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  {p.leadName ? (
                    <>
                      <Avatar name={p.leadName} size="sm" src={p.leadAvatar} />
                      <span className="truncate">{p.leadName}</span>
                    </>
                  ) : (
                    <>
                      <Users className="size-3.5 text-slate-400" />
                      <span>No owner yet</span>
                    </>
                  )}
                </div>
                <Link href={`/projects/${p.id}`} className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:text-brand-700">
                  Open <ArrowRight className="size-3" />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      {draft && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs" onClick={() => setDraft(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="New project"
            onClick={(event) => event.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">New project</h2>
                <p className="text-xs text-slate-500">Link a client, set the dates, then stack tasks under it.</p>
              </div>
              <button type="button" onClick={() => setDraft(null)} className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={save} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Project name</label>
                <input
                  required
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Website rebuild & launch"
                  className={inputCls}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Client</label>
                  <select value={draft.clientId} onChange={(e) => setDraft({ ...draft, clientId: e.target.value })} className={inputCls}>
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
                  <select value={draft.leadId} onChange={(e) => setDraft({ ...draft, leadId: e.target.value })} className={inputCls}>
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
                  <input type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Due</label>
                  <input type="date" value={draft.dueDate} onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })} className={inputCls} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Status</label>
                  <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })} className={inputCls}>
                    {Object.entries(STATUS_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Priority</label>
                  <select value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })} className={inputCls}>
                    {["low", "medium", "high", "urgent"].map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Budget</label>
                  <input
                    value={draft.budget}
                    onChange={(e) => setDraft({ ...draft, budget: e.target.value })}
                    placeholder="$4,000"
                    className={inputCls}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">What is it?</label>
                <textarea
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  rows={3}
                  placeholder="Scope, deliverables, anything the team should keep in mind."
                  className={inputCls}
                />
              </div>

              {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button type="button" onClick={() => setDraft(null)} className={btn.secondary}>
                  Cancel
                </button>
                <button type="submit" disabled={busy || !draft.name.trim()} className={btn.primary}>
                  {busy ? <Loader2 className="animate-spin" /> : <Plus />} Create project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
