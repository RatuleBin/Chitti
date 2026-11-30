"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Loader2,
  MessageSquareText,
  Pencil,
  Phone,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  UserRound,
  Users,
  Video,
  X,
} from "lucide-react";
import { AGENCY_DEPARTMENTS } from "@/lib/agency";
import { AskUpdateButton } from "./QuickActions";
import { Avatar, Card, EmptyState, PageHeader, Pill, btn, inputCls } from "./ui";
import { UPDATE_STATUS_STYLES, cn } from "@/lib/utils";

export type MemberRow = {
  id: number;
  name: string;
  phone: string;
  role: string;
  department: string;
  experienceYears: number;
  seniorityTier: string;
  aiSpecialty: string;
  aiStack: string;
  keyStrengths: string;
  responsibilities: string;
  isAi: boolean;
  active: boolean;
  todayStatus: string | null;
  lastUpdateAt: string | null;
  avgQuality: number | null;
  missed7: number;
  updates7: number;
  openTasks: number;
};

type Draft = {
  id?: number;
  name: string;
  phone: string;
  role: string;
  department: string;
  responsibilities: string;
  isAi: boolean;
  active: boolean;
};

const EMPTY: Draft = {
  name: "",
  phone: "",
  role: "",
  department: "Developer Team",
  responsibilities: "",
  isAi: false, // Manually added team members are Human by default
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
  assistantName,
  companyName,
}: {
  members: MemberRow[];
  assistantName: string;
  companyName?: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [seedBusy, setSeedBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<"all" | "ai" | "human">("all");
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const aiCount = members.filter((m) => m.isAi).length;
  const humanCount = members.filter((m) => !m.isAi).length;
  const departments = ["all", ...AGENCY_DEPARTMENTS];

  const filtered = members.filter((m) => {
    if (typeFilter === "ai" && !m.isAi) return false;
    if (typeFilter === "human" && m.isAi) return false;
    if (deptFilter !== "all" && m.department !== deptFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        m.name.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        m.department.toLowerCase().includes(q) ||
        m.phone.includes(q)
      );
    }
    return true;
  });

  function openNewHuman() {
    setError(null);
    setEditing({ ...EMPTY, isAi: false });
  }

  function openEdit(m: MemberRow) {
    setError(null);
    setEditing({
      id: m.id,
      name: m.name,
      phone: m.phone,
      role: m.role,
      department: m.department || "Developer Team",
      responsibilities: m.responsibilities,
      isAi: m.isAi,
      active: m.active,
    });
  }

  async function generateAiTeam() {
    setSeedBusy(true);
    try {
      await fetch("/api/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agencyPreset: true }),
      });
      router.refresh();
    } finally {
      setSeedBusy(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = { ...editing };
      if (editing.isAi) delete payload.phone;
      const res = await fetch(editing.id ? `/api/members/${editing.id}` : "/api/members", {
        method: editing.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not save member");
      setEditing(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function remove(m: MemberRow) {
    if (!confirm(`Remove ${m.name} from your team?`)) return;
    await fetch(`/api/members/${m.id}`, { method: "DELETE" });
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Team"
        description={`${companyName || "RansTech Digital"} · ${aiCount} AI High-Brain specialists & ${humanCount} Human member${humanCount === 1 ? "" : "s"}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {aiCount < 12 && (
              <button onClick={generateAiTeam} disabled={seedBusy} className={btn.secondary}>
                {seedBusy ? <Loader2 className="animate-spin" /> : <Sparkles className="text-violet-600" />}
                Generate AI Team
              </button>
            )}
            <button onClick={openNewHuman} className={btn.primary}>
              <UserPlus /> Add Human Member
            </button>
          </div>
        }
      />

      {/* Simple Type + Department Filter & Search */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex w-fit rounded-xl border border-slate-200 bg-white p-1">
            {[
              { key: "all" as const, label: `All (${members.length})` },
              { key: "ai" as const, label: `AI Brain (${aiCount})` },
              { key: "human" as const, label: `Human (${humanCount})` },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTypeFilter(t.key)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition",
                  typeFilter === t.key ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search team..."
              className={cn(inputCls, "py-2 pl-9")}
            />
          </div>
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
                    ? "bg-emerald-600 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900",
                )}
              >
                {d === "all" ? "All Teams" : d} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Clean Team Cards */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="size-6" />}
          title="No team members here"
          description={
            typeFilter === "human"
              ? "Click 'Add Human Member' to add a real teammate with their WhatsApp number."
              : "Generate your AI High-Brain team or add a human member."
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {aiCount === 0 && (
                <button onClick={generateAiTeam} disabled={seedBusy} className={btn.secondary}>
                  {seedBusy ? <Loader2 className="animate-spin" /> : <Sparkles className="text-violet-600" />}
                  Generate AI Team
                </button>
              )}
              <button onClick={openNewHuman} className={btn.primary}>
                <UserPlus /> Add Human Member
              </button>
            </div>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((m) => (
            <Card key={m.id} className={cn("flex flex-col justify-between p-5 transition hover:border-slate-300", !m.active && "opacity-60")}>
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={m.name} size="lg" />
                    <div className="min-w-0">
                      <Link href={`/team/${m.id}`} className="block truncate font-semibold text-slate-900 hover:text-emerald-600">
                        {m.name}
                      </Link>
                      <p className="truncate text-xs text-slate-500">{m.role || "Team Member"}</p>
                    </div>
                  </div>
                  {m.todayStatus && <Pill className={UPDATE_STATUS_STYLES[m.todayStatus]}>{m.todayStatus}</Pill>}
                </div>

                <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                  {m.isAi ? (
                    <Pill className="bg-violet-50 text-violet-700 ring-violet-200">
                      <Sparkles className="size-3" /> AI High-Brain
                    </Pill>
                  ) : (
                    <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">
                      <UserRound className="size-3" /> Human
                    </Pill>
                  )}

                  <Pill className={DEPT_PILL[m.department] ?? "bg-slate-100 text-slate-600 ring-slate-200"}>
                    {m.department}
                  </Pill>

                  {m.openTasks > 0 && (
                    <Pill className="bg-sky-50 text-sky-700 ring-sky-200">
                      {m.openTasks} task{m.openTasks === 1 ? "" : "s"}
                    </Pill>
                  )}
                  {!m.active && <Pill>Paused</Pill>}
                </div>

                {m.isAi && m.aiSpecialty ? (
                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-500">{m.aiSpecialty}</p>
                ) : m.responsibilities ? (
                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-500">{m.responsibilities}</p>
                ) : null}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5">
                {m.isAi ? (
                  <div className="flex items-center gap-1.5">
                    <Link
                      href={`/messages?member=${m.id}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      <MessageSquareText className="size-3.5" /> Work Together
                    </Link>
                    <Link
                      href={`/call?member=${m.id}`}
                      title={`Start live video call with ${m.name}`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100"
                    >
                      <Video className="size-3.5" /> Video Call
                    </Link>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                    <Phone className="size-3.5 text-slate-400" /> +{m.phone}
                  </span>
                )}

                <div className="flex items-center gap-1">
                  {!m.isAi && (
                    <>
                      <AskUpdateButton memberId={m.id} name={m.name} />
                      <Link
                        href={`/messages?member=${m.id}`}
                        title={`Open WhatsApp chat with ${m.name}`}
                        className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <MessageSquareText className="size-4" />
                      </Link>
                    </>
                  )}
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

      {/* Simple Add Human Member / Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {editing.id ? "Edit Team Member" : "Add Human Team Member"}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {editing.isAi
                    ? "AI High-Brain specialist — replies and works autonomously."
                    : `Human member — ${assistantName} checks in with them on real WhatsApp.`}
                </p>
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
                <label className="mb-1 block text-xs font-medium text-slate-700">Full Name</label>
                <input
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g. Hasan Mahmud"
                  className={inputCls}
                />
              </div>

              {!editing.isAi && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">WhatsApp Number</label>
                  <input
                    required
                    value={editing.phone}
                    onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                    placeholder="e.g. +8801711000000"
                    className={inputCls}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Team</label>
                  <select
                    value={editing.department}
                    onChange={(e) => setEditing({ ...editing, department: e.target.value })}
                    className={inputCls}
                  >
                    {AGENCY_DEPARTMENTS.map((d) => (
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
                  {busy && <Loader2 className="animate-spin" />} {editing.id ? "Save" : "Add Human Member"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
