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
  Trash2,
  UserPlus,
  Users,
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
  active: boolean;
};

const EMPTY: Draft = {
  name: "",
  phone: "",
  role: "",
  department: "Developer Team",
  responsibilities: "",
  active: true,
};

const DEPT_PILL: Record<string, string> = {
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
  const [error, setError] = useState<string | null>(null);
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const departments = ["all", ...AGENCY_DEPARTMENTS];

  const filtered = members.filter((m) => {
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

  function openNew() {
    setError(null);
    setEditing({ ...EMPTY });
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
        description={`${companyName || "RansTech Digital"} · Managed by ${assistantName}`}
        actions={
          <button onClick={openNew} className={btn.primary}>
            <UserPlus /> Add Member
          </button>
        }
      />

      {/* Simple filter & search bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {departments.map((d) => {
            const count = d === "all" ? members.length : members.filter((m) => m.department === d).length;
            const active = deptFilter === d;
            return (
              <button
                key={d}
                onClick={() => setDeptFilter(d)}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-xs font-medium transition",
                  active
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900",
                )}
              >
                {d === "all" ? "All" : d} ({count})
              </button>
            );
          })}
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

      {/* Clean team cards */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="size-6" />}
          title="No team members found"
          description="Add a member so Chitti can send check-ins and updates on WhatsApp."
          action={
            <button onClick={openNew} className={btn.primary}>
              <UserPlus /> Add Member
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((m) => (
            <Card key={m.id} className={cn("flex flex-col justify-between p-5 transition hover:border-slate-300", !m.active && "opacity-60")}>
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={m.name} size="lg" />
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold text-slate-900">{m.name}</h3>
                      <p className="truncate text-xs text-slate-500">{m.role || "Team Member"}</p>
                    </div>
                  </div>
                  {m.todayStatus && (
                    <Pill className={UPDATE_STATUS_STYLES[m.todayStatus]}>{m.todayStatus}</Pill>
                  )}
                </div>

                <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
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

                {m.responsibilities && (
                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-500">
                    {m.responsibilities}
                  </p>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                  <Phone className="size-3.5" /> +{m.phone}
                </span>

                <div className="flex items-center gap-1">
                  <AskUpdateButton memberId={m.id} name={m.name} />
                  <Link
                    href={`/messages?member=${m.id}`}
                    title="Open WhatsApp chat"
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

      {/* Simple Add/Edit Member Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editing.id ? "Edit Member" : "Add Team Member"}
              </h2>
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
                  placeholder="e.g. Tanvir Rahman"
                  className={inputCls}
                />
              </div>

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
                    placeholder="e.g. Lead Developer"
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Notes / What they work on (optional)</label>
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
                  {busy && <Loader2 className="animate-spin" />} Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
