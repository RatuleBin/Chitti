"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ChevronRight, Loader2, Pencil, Phone, Sparkles, Trash2, UserPlus, Users, X } from "lucide-react";
import { AskUpdateButton } from "./QuickActions";
import { Avatar, Card, PageHeader, Pill, Stars, btn, inputCls } from "./ui";
import { UPDATE_STATUS_STYLES, cn, timeAgo } from "@/lib/utils";

export type MemberRow = {
  id: number;
  name: string;
  phone: string;
  role: string;
  responsibilities: string;
  active: boolean;
  todayStatus: string | null;
  lastUpdateAt: string | null;
  avgQuality: number | null;
  missed7: number;
  updates7: number;
  openTasks: number;
};

type Draft = { id?: number; name: string; phone: string; role: string; responsibilities: string; active: boolean };
const EMPTY: Draft = { name: "", phone: "", role: "", responsibilities: "", active: true };

export default function TeamManager({ members, assistantName }: { members: MemberRow[]; assistantName: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

  function openNew() {
    setError(null);
    setEditing({ ...EMPTY });
  }

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(editing.id ? `/api/members/${editing.id}` : "/api/members", {
        method: editing.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      setEditing(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function remove(m: MemberRow) {
    if (!window.confirm(`Remove ${m.name} from the team? Their update history will be deleted too.`)) return;
    await fetch(`/api/members/${m.id}`, { method: "DELETE" });
    router.refresh();
  }

  async function toggle(m: MemberRow) {
    await fetch(`/api/members/${m.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !m.active }),
    });
    router.refresh();
  }

  async function addDemo() {
    setDemoBusy(true);
    try {
      await fetch("/api/members", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ demo: true }) });
      router.refresh();
    } finally {
      setDemoBusy(false);
    }
  }

  const hasDemo = members.some((m) => m.role.includes("(demo)"));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Team Coordination"
        title="Team"
        description={`The people ${assistantName} manages. Everyone active gets a daily check-in on WhatsApp, or you can request an update in one click anytime.`}
        actions={
          <button onClick={openNew} className={btn.primary}>
            <UserPlus /> Add member
          </button>
        }
      />

      {hasDemo && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Demo members use placeholder numbers, so nothing reaches real people. Try them in <b>Talk to {assistantName}</b>, then replace them
          with your real team.
        </div>
      )}

      {members.length === 0 ? (
        <Card className="p-10 text-center">
          <Users className="mx-auto size-10 text-slate-300" />
          <p className="mt-3 font-semibold text-slate-800">No team members yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            Add each person with their WhatsApp number (including country code). {assistantName} will message them every workday for
            their update, follow up, and report to you.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button onClick={openNew} className={btn.primary}>
              <UserPlus /> Add your first member
            </button>
            <button onClick={addDemo} disabled={demoBusy} className={btn.secondary}>
              {demoBusy ? <Loader2 className="animate-spin" /> : <Sparkles />} Try with a demo team
            </button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {members.map((m) => (
            <Card key={m.id} className={cn("flex flex-col p-5", !m.active && "opacity-60")}>
              <div className="flex items-start gap-3">
                <Avatar name={m.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Link href={`/team/${m.id}`} className="truncate font-semibold text-slate-900 hover:underline">
                      {m.name}
                    </Link>
                    {!m.active && <Pill>Paused</Pill>}
                  </div>
                  <p className="truncate text-sm text-slate-500">{m.role || "Team member"}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                    <Phone className="size-3" /> +{m.phone}
                  </p>
                </div>
                <Pill className={UPDATE_STATUS_STYLES[m.todayStatus ?? "Waiting"] ?? UPDATE_STATUS_STYLES.Waiting}>
                  {m.todayStatus ?? "No update today"}
                </Pill>
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 p-2">
                  <dt className="text-[11px] text-slate-400">Updates · 7d</dt>
                  <dd className="font-semibold text-slate-800">{m.updates7}</dd>
                </div>
                <div className="rounded-xl bg-slate-50 p-2">
                  <dt className="text-[11px] text-slate-400">Missed · 7d</dt>
                  <dd className={cn("font-semibold", m.missed7 ? "text-rose-600" : "text-slate-800")}>{m.missed7}</dd>
                </div>
                <div className="rounded-xl bg-slate-50 p-2">
                  <dt className="text-[11px] text-slate-400">Open tasks</dt>
                  <dd className="font-semibold text-slate-800">{m.openTasks}</dd>
                </div>
              </dl>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                <span className="flex items-center gap-1.5">
                  Quality <Stars value={m.avgQuality} />
                </span>
                <span>{m.lastUpdateAt ? `Last update ${timeAgo(m.lastUpdateAt)}` : "No updates yet"}</span>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-3">
                <Link href={`/team/${m.id}`} className={btn.ghost}>
                  Profile <ChevronRight />
                </Link>
                {m.active && <AskUpdateButton memberId={m.id} name={m.name} />}
                <button
                  onClick={() => {
                    setError(null);
                    setEditing({ id: m.id, name: m.name, phone: m.phone, role: m.role, responsibilities: m.responsibilities, active: m.active });
                  }}
                  className={btn.ghost}
                >
                  <Pencil /> Edit
                </button>
                <button onClick={() => toggle(m)} className={btn.ghost}>
                  {m.active ? "Pause" : "Resume"}
                </button>
                <button onClick={() => remove(m)} className={cn(btn.ghost, "ml-auto text-rose-600 hover:bg-rose-50")} title="Remove">
                  <Trash2 />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 backdrop-blur-sm sm:items-center"
          onClick={() => !saving && setEditing(null)}
        >
          <form onSubmit={save} className="w-full max-w-lg animate-fade-in rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <h2 className="font-semibold text-slate-900">{editing.id ? "Edit team member" : "Add team member"}</h2>
              <button type="button" onClick={() => setEditing(null)} className={cn(btn.ghost, "px-2")} aria-label="Close">
                <X />
              </button>
            </div>
            <div className="space-y-4 p-6">
              <label className="block">
                <span className="text-sm font-medium text-slate-700">Name</span>
                <input
                  className={cn(inputCls, "mt-1.5")}
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g. Rafi Ahmed"
                  autoFocus
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-700">WhatsApp number</span>
                <span className="block text-xs text-slate-400">Digits with country code, e.g. 8801712345678 — local numbers like 01712345678 are converted for you</span>
                <input
                  className={cn(inputCls, "mt-1.5")}
                  value={editing.phone}
                  onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                  placeholder="8801712345678"
                  inputMode="tel"
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-700">Role</span>
                <input
                  className={cn(inputCls, "mt-1.5")}
                  value={editing.role}
                  onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                  placeholder="e.g. Frontend Developer"
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-700">Responsibilities</span>
                <span className="block text-xs text-slate-400">What they own — helps {assistantName} check their work properly</span>
                <textarea
                  rows={3}
                  className={cn(inputCls, "mt-1.5")}
                  value={editing.responsibilities}
                  onChange={(e) => setEditing({ ...editing, responsibilities: e.target.value })}
                  placeholder="e.g. Customer dashboard, checkout flow, bug fixes"
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={editing.active}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                  className="size-4 accent-emerald-600"
                />
                Active — receives daily check-ins
              </label>
              {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4">
              <button type="button" onClick={() => setEditing(null)} className={btn.secondary} disabled={saving}>
                Cancel
              </button>
              <button type="submit" disabled={saving} className={btn.primary}>
                {saving && <Loader2 className="animate-spin" />} Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
