"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Award,
  Bot,
  BrainCircuit,
  ChevronRight,
  Code2,
  Crown,
  FlaskConical,
  Loader2,
  Megaphone,
  Palette,
  Pencil,
  Phone,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AGENCY_DEPARTMENTS } from "@/lib/agency";
import { AskUpdateButton } from "./QuickActions";
import { Avatar, Card, PageHeader, Pill, Stars, btn, inputCls } from "./ui";
import { UPDATE_STATUS_STYLES, cn, timeAgo } from "@/lib/utils";

export type MemberRow = {
  id: number;
  name: string;
  phone: string;
  role: string;
  department: string;
  experienceYears: number;
  aiSpecialty: string;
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
  experienceYears: number;
  aiSpecialty: string;
  responsibilities: string;
  active: boolean;
};

const EMPTY: Draft = {
  name: "",
  phone: "",
  role: "",
  department: "Developer Team",
  experienceYears: 15,
  aiSpecialty: "AI Engineering & Automation",
  responsibilities: "",
  active: true,
};

const DEPT_META: Record<
  string,
  { badgeCls: string; barCls: string; icon: typeof Code2 }
> = {
  Management: {
    badgeCls: "bg-amber-50 text-amber-800 ring-amber-200",
    barCls: "from-amber-500 to-orange-500",
    icon: Crown,
  },
  "Developer Team": {
    badgeCls: "bg-indigo-50 text-indigo-700 ring-indigo-200",
    barCls: "from-indigo-500 to-sky-500",
    icon: Code2,
  },
  "Marketing Team": {
    badgeCls: "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200",
    barCls: "from-fuchsia-500 to-pink-500",
    icon: Megaphone,
  },
  "Design Team": {
    badgeCls: "bg-violet-50 text-violet-700 ring-violet-200",
    barCls: "from-violet-500 to-purple-500",
    icon: Palette,
  },
  "Research Team": {
    badgeCls: "bg-cyan-50 text-cyan-800 ring-cyan-200",
    barCls: "from-cyan-500 to-teal-500",
    icon: FlaskConical,
  },
  "QA Tester Team": {
    badgeCls: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    barCls: "from-emerald-500 to-teal-500",
    icon: ShieldCheck,
  },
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [deptFilter, setDeptFilter] = useState<string>("All");
  const [search, setSearch] = useState("");

  function openNew(defaultDept = "Developer Team") {
    setError(null);
    setEditing({ ...EMPTY, department: defaultDept });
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
    if (!window.confirm(`Remove ${m.name} from the agency? Their update history will be deleted too.`)) return;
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

  async function seedAgencyRoster() {
    setDemoBusy(true);
    try {
      await fetch("/api/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agencyPreset: true, replaceDemo: true }),
      });
      router.refresh();
    } finally {
      setDemoBusy(false);
    }
  }

  const filtered = members.filter((m) => {
    if (deptFilter !== "All" && m.department !== deptFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      m.role.toLowerCase().includes(q) ||
      m.department.toLowerCase().includes(q) ||
      m.aiSpecialty.toLowerCase().includes(q)
    );
  });

  const deptOrder = [...AGENCY_DEPARTMENTS, "General"];
  const groupedDepts = deptOrder.filter((dept) => filtered.some((m) => m.department === dept));
  const extraDepts = Array.from(new Set(filtered.map((m) => m.department))).filter((d) => !groupedDepts.includes(d));
  const allVisibleDepts = [...groupedDepts, ...extraDepts];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="AI-Native Agency Organization"
        title="Agency Team & Departments"
        description={`Founded and led by ${assistantName}. Every manager and specialist across Engineering, Marketing, Design, Research, and QA brings 15+ years of AI-native craft.`}
        actions={
          <div className="flex flex-wrap gap-2">
            {members.length < 11 && (
              <button onClick={seedAgencyRoster} disabled={demoBusy} className={btn.secondary}>
                {demoBusy ? <Loader2 className="animate-spin" /> : <Sparkles className="text-emerald-600" />} Load Full AI Agency
              </button>
            )}
            <button onClick={() => openNew()} className={btn.primary}>
              <UserPlus /> Add member
            </button>
          </div>
        }
      />

      {/* Agency Founder Leadership Card */}
      <div className="relative overflow-hidden rounded-3xl border border-slate-800/80 bg-linear-to-r from-slate-950 via-slate-900 to-emerald-950 p-5 text-white shadow-lg sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 size-56 rounded-full bg-emerald-500/15 blur-3xl"
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="relative grid size-14 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-emerald-400 via-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/25 ring-1 ring-white/25">
              <Bot className="size-7" />
              <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-amber-400 text-slate-950 ring-2 ring-slate-950">
                <Crown className="size-3" />
              </span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-white">{assistantName}</h2>
                <Pill className="bg-amber-400/20 text-amber-200 ring-amber-400/35">Agency Founder</Pill>
                <Pill className="bg-emerald-500/20 text-emerald-200 ring-emerald-400/30">Super Brain AI</Pill>
              </div>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-300 sm:text-sm">
                Founder of <b className="text-white">{companyName || "RansTech Digital"}</b>. Orchestrates your General Manager and 5 specialized 15-year AI departments — Developer, Marketing, Design, Research, and QA Tester teams — alongside every client account 24/7.
              </p>
            </div>
          </div>

          <div className="grid shrink-0 grid-cols-3 gap-2.5 text-center sm:gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5">
              <div className="text-lg font-semibold text-white">{members.length}</div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Specialists</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5">
              <div className="text-lg font-semibold text-emerald-300">15 yrs</div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Avg Exp</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5">
              <div className="text-lg font-semibold text-amber-300">100%</div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">AI Native</div>
            </div>
          </div>
        </div>
      </div>

      {/* Department Filter Bar + Search */}
      {members.length > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white/85 p-3 shadow-2xs backdrop-blur-xs lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {["All", ...AGENCY_DEPARTMENTS].map((dept) => {
              const count = dept === "All" ? members.length : members.filter((m) => m.department === dept).length;
              return (
                <button
                  key={dept}
                  type="button"
                  onClick={() => setDeptFilter(dept)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition",
                    deptFilter === dept
                      ? "bg-slate-900 text-white shadow-2xs"
                      : "bg-slate-100/90 text-slate-600 hover:bg-slate-200/70",
                  )}
                >
                  <span>{dept}</span>
                  <span className={cn("rounded-full px-1.5 text-[10px]", deptFilter === dept ? "bg-white/20" : "bg-white text-slate-500")}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="relative lg:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, role, or AI skill..."
              className="h-9 w-full rounded-xl border border-slate-200/80 bg-slate-50/70 pr-3 pl-8.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:bg-white"
            />
          </div>
        </div>
      )}

      {members.length === 0 ? (
        <Card className="p-10 text-center">
          <Users className="mx-auto size-10 text-slate-300" />
          <p className="mt-3 font-semibold text-slate-800">No agency members yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            Load {assistantName}&apos;s full 15-year AI-talented agency roster (Manager + Developer, Marketing, Design, Research & QA teams) in one click, or add members individually.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button onClick={seedAgencyRoster} disabled={demoBusy} className={btn.primary}>
              {demoBusy ? <Loader2 className="animate-spin" /> : <Sparkles />} Build AI Agency Team
            </button>
            <button onClick={() => openNew()} className={btn.secondary}>
              <UserPlus /> Add single member
            </button>
          </div>
        </Card>
      ) : (
        <div className="space-y-8">
          {allVisibleDepts.map((dept) => {
            const deptMembers = filtered.filter((m) => m.department === dept);
            if (!deptMembers.length) return null;
            const meta = DEPT_META[dept] ?? {
              badgeCls: "bg-slate-100 text-slate-700 ring-slate-200",
              barCls: "from-slate-500 to-slate-700",
              icon: Users,
            };
            const DeptIcon = meta.icon;

            return (
              <section key={dept} className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className={cn("grid size-8 place-items-center rounded-xl ring-1 ring-inset", meta.badgeCls)}>
                      <DeptIcon className="size-4" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">{dept}</h3>
                      <p className="text-xs text-slate-400">
                        {deptMembers.length} AI specialist{deptMembers.length === 1 ? "" : "s"} · 15+ years experience
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openNew(dept)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                  >
                    <UserPlus className="size-3.5 text-emerald-600" /> Add to {dept}
                  </button>
                </div>

                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {deptMembers.map((m) => (
                    <Card key={m.id} className={cn("relative flex flex-col overflow-hidden p-5", !m.active && "opacity-60")}>
                      <div className={cn("absolute inset-x-0 top-0 h-1 bg-linear-to-r", meta.barCls)} />
                      <div className="flex items-start gap-3">
                        <Avatar name={m.name} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link href={`/team/${m.id}`} className="truncate text-base font-semibold text-slate-900 hover:text-emerald-700">
                              {m.name}
                            </Link>
                            <Pill className="bg-amber-50 text-amber-800 ring-amber-200">
                              <Award className="size-3" /> {m.experienceYears || 15} yrs exp
                            </Pill>
                            {!m.active && <Pill>Paused</Pill>}
                          </div>
                          <p className="truncate text-sm font-medium text-slate-600">{m.role || "AI Specialist"}</p>
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                            <Phone className="size-3" /> +{m.phone}
                          </p>
                        </div>
                        <Pill className={UPDATE_STATUS_STYLES[m.todayStatus ?? "Waiting"] ?? UPDATE_STATUS_STYLES.Waiting}>
                          {m.todayStatus ?? "Ready"}
                        </Pill>
                      </div>

                      {m.aiSpecialty && (
                        <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200/60 bg-emerald-50/45 px-3 py-2 text-xs text-emerald-900">
                          <BrainCircuit className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
                          <span className="line-clamp-2 font-medium">{m.aiSpecialty}</span>
                        </div>
                      )}

                      {m.responsibilities && (
                        <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-500">{m.responsibilities}</p>
                      )}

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
                        <span>{m.lastUpdateAt ? `Updated ${timeAgo(m.lastUpdateAt)}` : "Standing by"}</span>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-3">
                        <Link href={`/team/${m.id}`} className={btn.ghost}>
                          Profile <ChevronRight />
                        </Link>
                        {m.active && <AskUpdateButton memberId={m.id} name={m.name} />}
                        <button
                          onClick={() => {
                            setError(null);
                            setEditing({
                              id: m.id,
                              name: m.name,
                              phone: m.phone,
                              role: m.role,
                              department: m.department || "Developer Team",
                              experienceYears: m.experienceYears ?? 15,
                              aiSpecialty: m.aiSpecialty || "",
                              responsibilities: m.responsibilities,
                              active: m.active,
                            });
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
              </section>
            );
          })}
        </div>
      )}

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 backdrop-blur-sm sm:items-center"
          onClick={() => !saving && setEditing(null)}
        >
          <form onSubmit={save} className="max-h-[92dvh] w-full max-w-lg animate-fade-in overflow-y-auto rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <h2 className="font-semibold text-slate-900">{editing.id ? "Edit agency member" : "Add agency member"}</h2>
              <button type="button" onClick={() => setEditing(null)} className={cn(btn.ghost, "px-2")} aria-label="Close">
                <X />
              </button>
            </div>
            <div className="space-y-4 p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">Easy name</span>
                  <input
                    className={cn(inputCls, "mt-1.5")}
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    placeholder="e.g. Sam"
                    autoFocus
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">Department</span>
                  <select
                    className={cn(inputCls, "mt-1.5")}
                    value={editing.department}
                    onChange={(e) => setEditing({ ...editing, department: e.target.value })}
                  >
                    {AGENCY_DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                    <option value="General">General</option>
                  </select>
                </label>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="block sm:col-span-2">
                  <span className="text-sm font-medium text-slate-700">Role</span>
                  <input
                    className={cn(inputCls, "mt-1.5")}
                    value={editing.role}
                    onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                    placeholder="e.g. Principal AI Full-Stack Architect"
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">Experience (yrs)</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    className={cn(inputCls, "mt-1.5")}
                    value={editing.experienceYears}
                    onChange={(e) => setEditing({ ...editing, experienceYears: Number(e.target.value) || 15 })}
                  />
                </label>
              </div>
              <label className="block">
                <span className="text-sm font-medium text-slate-700">AI talent & specialty</span>
                <input
                  className={cn(inputCls, "mt-1.5")}
                  value={editing.aiSpecialty}
                  onChange={(e) => setEditing({ ...editing, aiSpecialty: e.target.value })}
                  placeholder="e.g. LLM Agents, RAG Pipelines & Scalable Cloud Systems"
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-700">WhatsApp number</span>
                <span className="block text-xs text-slate-400">Digits with country code, e.g. 8801712345678</span>
                <input
                  className={cn(inputCls, "mt-1.5")}
                  value={editing.phone}
                  onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                  placeholder="8801712345678"
                  inputMode="tel"
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-700">Responsibilities</span>
                <textarea
                  rows={3}
                  className={cn(inputCls, "mt-1.5")}
                  value={editing.responsibilities}
                  onChange={(e) => setEditing({ ...editing, responsibilities: e.target.value })}
                  placeholder="What they own across client & agency projects"
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={editing.active}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                  className="size-4 accent-emerald-600"
                />
                Active — receives daily check-ins from Founder {assistantName}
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
