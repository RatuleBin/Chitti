"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  Loader2,
  MessageSquareText,
  Pencil,
  Phone,
  Search,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from "lucide-react";
import { AGENCY_DEPARTMENTS } from "@/lib/agency";
import PortalLinkButton from "./PortalLinkButton";
import { AskUpdateButton } from "./QuickActions";
import { Card, EmptyState, PageHeader, Pill, btn, inputCls } from "./ui";
import AvatarPicker from "./AvatarPicker";
import { CHAT_ICON, CHAT_LABEL, CHAT_PILL, type ChatNoteKind } from "./chat-notes";
import { toast } from "./Toast";
import { formatDay } from "@/lib/time";
import { UPDATE_STATUS_STYLES, cn } from "@/lib/utils";

export type MemberRow = {
  id: number;
  name: string;
  phone: string;
  /** Optional second WhatsApp number — notifications go to both numbers. */
  phone2: string;
  avatar?: string;
  role: string;
  department: string;
  experienceYears: number;
  keyStrengths: string;
  responsibilities: string;
  active: boolean;
  todayStatus: string | null;
  lastUpdateAt: string | null;
  missed7: number;
  updates7: number;
  openTasks: number;
  leaveUntil: string | null;
  onLeave: boolean;
  /** The most urgent thing Chitti still remembers from this person's team chat lines. */
  chat?: { kind: ChatNoteKind; text: string; taskTitle: string | null; createdAt: string } | null;
};

type Draft = {
  id?: number;
  name: string;
  phone: string;
  phone2: string;
  role: string;
  department: string;
  responsibilities: string;
  active: boolean;
};

const EMPTY: Draft = {
  name: "",
  phone: "",
  phone2: "",
  role: "",
  department: "Developer Team",
  responsibilities: "",
  active: true,
};

const DEPT_PILL: Record<string, string> = {
  Management: "bg-amber-50 text-amber-700 ring-amber-200",
  Manager: "bg-amber-50 text-amber-700 ring-amber-200",
  "Developer Team": "bg-indigo-50 text-indigo-700 ring-indigo-200",
  "Marketing Team": "bg-emerald-50 text-emerald-700 ring-emerald-200",
  "Design Team": "bg-pink-50 text-pink-700 ring-pink-200",
  "Research Team": "bg-sky-50 text-sky-700 ring-sky-200",
  "QA Tester Team": "bg-teal-50 text-teal-700 ring-teal-200",
};

export default function TeamManager({
  members,
  openTaskTotal,
  assistantName,
  companyName,
}: {
  members: MemberRow[];
  /** Open tasks on the board, each counted once however many people share it. */
  openTaskTotal?: number;
  assistantName: string;
  companyName?: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  // Teams anyone actually belongs to come first in the house order, then any others in use, so
  // nobody is left without a filter and the form never offers a list that lacks a member's team.
  const inUse = [...new Set(members.map((m) => m.department).filter((d) => d && !(AGENCY_DEPARTMENTS as readonly string[]).includes(d)))].sort();
  const departments = ["all", ...AGENCY_DEPARTMENTS, ...inUse];
  const maxLoad = Math.max(1, ...members.map((m) => m.openTasks));

  const filtered = members.filter((m) => {
    if (deptFilter !== "all" && m.department !== deptFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        m.name.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        m.department.toLowerCase().includes(q) ||
        m.phone.includes(q) ||
        m.phone2.includes(q)
      );
    }
    return true;
  });

  function openNew() {
    setError(null);
    setEditing({ ...EMPTY });
  }

  // /team?edit=27 — the member page's Edit button lands here with that member already open.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const wanted = Number(params.get("edit"));
    if (!Number.isInteger(wanted) || wanted <= 0) return;
    const target = members.find((m) => m.id === wanted);
    if (target) openEdit(target);
    window.history.replaceState(null, "", "/team");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openEdit(m: MemberRow) {
    setError(null);
    setEditing({
      id: m.id,
      name: m.name,
      phone: m.phone,
      phone2: m.phone2 || "",
      role: m.role,
      department: m.department || "Developer Team",
      responsibilities: m.responsibilities,
      active: m.active,
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(editing.id ? `/api/members/${editing.id}` : "/api/members", {
        method: editing.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not save member");
      setEditing(null);
      toast(editing.id ? "Team member updated" : "Team member added");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function remove(m: MemberRow) {
    if (!confirm(`Remove ${m.name} from your team?\n\nOnly the teammate is removed — their tasks, projects and payments stay, ready to give to someone else.`)) return;
    const res = await fetch(`/api/members/${m.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast("Could not remove that member", "error");
      return;
    }
    toast(`${m.name} removed`, "info");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Team"
        description={`${companyName || "Your team"} · ${members.length} team member${members.length === 1 ? "" : "s"}`}
        actions={
          <button onClick={openNew} className={btn.primary}>
            <UserPlus /> Add team member
          </button>
        }
      />

      {members.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "Team size", value: members.filter((m) => m.active).length, hint: `${members.length - members.filter((m) => m.active).length} paused` },
            { label: "Open tasks", value: openTaskTotal ?? members.reduce((n, m) => n + m.openTasks, 0), hint: "On the board, shared ones counted once" },
            { label: "Reported today", value: members.filter((m) => m.todayStatus).length, hint: "With an update in" },
            { label: "Needs a nudge", value: members.filter((m) => m.missed7 > 0).length, hint: "Missed check-ins this week" },
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{kpi.label}</p>
              <p className="mt-1 text-xl font-semibold leading-none text-slate-900">{kpi.value}</p>
              <p className="mt-1 text-[10px] text-slate-500">{kpi.hint}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search team..."
              aria-label="Search team"
              className={cn(inputCls, "py-2 pl-9")}
            />
          </div>
          <p className="text-xs text-slate-500">
            {assistantName} sends their daily check-in on WhatsApp and keeps their tasks here.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {departments.map((d) => {
            const count = d === "all" ? members.length : members.filter((m) => m.department === d).length;
            const active = deptFilter === d;
            return (
              <button
                key={d}
                onClick={() => setDeptFilter(d)}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-medium transition",
                  active
                    ? "bg-brand-600 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900",
                )}
              >
                {d === "all" ? "All teams" : d} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="size-6" />}
          title={members.length ? "No one matches that filter" : "No team members yet"}
          description={
            members.length
              ? "Try another department or clear the search."
              : "Add each real teammate with their name, role and WhatsApp number."
          }
          action={
            <button onClick={openNew} className={btn.primary}>
              <UserPlus /> Add team member
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((m) => (
            <Card key={m.id} className={cn("flex flex-col justify-between p-5 transition hover:border-slate-300", !m.active && "opacity-60")}>
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <AvatarPicker name={m.name} src={m.avatar} saveUrl={`/api/members/${m.id}`} />
                    <div className="min-w-0">
                      <Link href={`/team/${m.id}`} className="block truncate font-semibold text-slate-900 hover:text-brand-600">
                        {m.name}
                      </Link>
                      <p className="truncate text-xs text-slate-500">{m.role || "Team Member"}</p>
                    </div>
                  </div>
                  {m.todayStatus && <Pill className={UPDATE_STATUS_STYLES[m.todayStatus]}>{m.todayStatus}</Pill>}
                </div>

                <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                  <Pill className={DEPT_PILL[m.department] ?? "bg-slate-100 text-slate-600 ring-slate-200"}>{m.department}</Pill>
                  {m.openTasks > 0 && (
                    <Pill className="bg-sky-50 text-sky-700 ring-sky-200">
                      {m.openTasks} task{m.openTasks === 1 ? "" : "s"}
                    </Pill>
                  )}
                  {!m.active && <Pill>Paused</Pill>}
                  {m.onLeave && (
                    <Pill className="bg-violet-50 text-violet-700 ring-violet-200">
                      {m.leaveUntil ? `On leave until ${formatDay(m.leaveUntil)}` : "On leave"}
                    </Pill>
                  )}
                  {m.missed7 > 0 && !m.onLeave && (
                    <Pill className="bg-amber-50 text-amber-700 ring-amber-200">{m.missed7} missed</Pill>
                  )}
                  {m.chat && (() => {
                    const Icon = CHAT_ICON[m.chat.kind];
                    return (
                      <Link
                        href="/chat"
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 transition hover:opacity-80",
                          CHAT_PILL[m.chat.kind],
                        )}
                        title="What Chitti remembered from the team chat. Opens the chat."
                      >
                        <Icon className="size-3" />
                        {CHAT_LABEL[m.chat.kind]}
                      </Link>
                    );
                  })()}
                </div>
                {m.chat && (
                  <Link href="/chat" className="mt-2 block truncate text-[12px] text-slate-500 hover:text-slate-700">
                    In the chat: <span className="text-slate-700">“{m.chat.text}”</span>
                  </Link>
                )}

                <div className="mt-3">
                  <div className="mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-slate-400">
                    <span>Workload</span>
                    <span className={cn(m.openTasks > 5 ? "text-amber-600" : "text-slate-500")}>
                      {m.openTasks} open{m.openTasks > 5 ? " · heavy" : ""}
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={cn("h-full rounded-full", m.openTasks > 5 ? "bg-amber-500" : "bg-brand-500")}
                      style={{ width: `${Math.min(100, Math.max(4, (m.openTasks / Math.max(1, maxLoad)) * 100))}%` }}
                    />
                  </div>
                </div>

                {m.responsibilities ? (
                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-500">{m.responsibilities}</p>
                ) : null}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5">
                <div className="flex items-center gap-1.5">
                  {m.phone || m.phone2 ? (
                    <span className="flex flex-col gap-0.5 text-xs text-slate-500">
                      {m.phone && (
                        <span className="inline-flex items-center gap-1.5">
                          <Phone className="size-3.5 text-slate-400" /> +{m.phone}
                        </span>
                      )}
                      {m.phone2 && (
                        <span className="inline-flex items-center gap-1.5">
                          <Phone className="size-3.5 text-slate-300" /> +{m.phone2}
                          <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">2nd</span>
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">No WhatsApp number</span>
                  )}
                  <Link
                    href={`/call?member=${m.id}`}
                    title={`Start a call with ${m.name}`}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100"
                  >
                    <Video className="size-3.5" /> Call
                  </Link>
                </div>

                <div className="flex items-center gap-1">
                  <PortalLinkButton memberId={m.id} memberName={m.name} phone={m.phone} compact />
                  {/* Check-ins are paused for someone on leave — so is the nudge. */}
                  {!m.onLeave && <AskUpdateButton memberId={m.id} name={m.name} compact />}
                  <Link
                    href={`/messages?member=${m.id}`}
                    title={`Open WhatsApp chat with ${m.name}`}
                    className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <MessageSquareText className="size-4" />
                  </Link>
                  <button
                    onClick={() => openEdit(m)}
                    title="Edit"
                    className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <Pencil className="size-4" />
                  </button>
                  <button
                    onClick={() => remove(m)}
                    title="Remove"
                    className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {editing && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => setEditing(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editing.id ? "Edit team member" : "Add team member"}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">{editing.id ? "Edit team member" : "Add team member"}</h2>
                <p className="mt-0.5 text-xs text-slate-500">{assistantName} checks in with them on real WhatsApp.</p>
              </div>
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
                <label className="mb-1 block text-xs font-medium text-slate-700">Full name</label>
                <input
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g. Hasan Mahmud"
                  className={inputCls}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">WhatsApp number</label>
                <input
                  required
                  value={editing.phone}
                  onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                  placeholder="e.g. +8801711000000"
                  className={inputCls}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Second WhatsApp number <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  value={editing.phone2}
                  onChange={(e) => setEditing({ ...editing, phone2: e.target.value })}
                  placeholder="e.g. +8801811000000"
                  className={inputCls}
                />
                <p className="mt-1 text-[11px] text-slate-400">Check-ins, reminders and task notices go to both numbers.</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Team</label>
                  <select
                    value={editing.department}
                    onChange={(e) => setEditing({ ...editing, department: e.target.value })}
                    className={inputCls}
                  >
                    {[...AGENCY_DEPARTMENTS, ...inUse].map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Role</label>
                  <input
                    value={editing.role}
                    onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                    placeholder="e.g. Senior Developer"
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">What they work on (optional)</label>
                <textarea
                  rows={2}
                  value={editing.responsibilities}
                  onChange={(e) => setEditing({ ...editing, responsibilities: e.target.value })}
                  placeholder="Main responsibilities..."
                  className={inputCls}
                />
              </div>

              {editing.id && (
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={editing.active}
                    onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                    className="size-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  Active (include in daily check-ins)
                </label>
              )}

              {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditing(null)} className={btn.ghost}>
                  Cancel
                </button>
                <button type="submit" disabled={busy} className={btn.primary}>
                  {busy && <Loader2 className="animate-spin" />} {editing.id ? "Save" : "Add to team"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
