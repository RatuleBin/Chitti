"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Award,
  Bot,
  BrainCircuit,
  CheckCircle2,
  ChevronRight,
  Code2,
  Cpu,
  Crown,
  FlaskConical,
  LayoutGrid,
  ListPlus,
  Loader2,
  Megaphone,
  MessageSquareText,
  Network,
  Palette,
  Pencil,
  Phone,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
  Zap,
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
  experienceYears: number;
  seniorityTier: string;
  aiSpecialty: string;
  aiStack: string;
  keyStrengths: string;
  responsibilities: string;
  active: boolean;
};

const EMPTY: Draft = {
  name: "",
  phone: "",
  role: "",
  department: "Developer Team",
  experienceYears: 15,
  seniorityTier: "Principal Architect",
  aiSpecialty: "Multi-Agent AI Systems & Full-Stack Architecture",
  aiStack: "Next.js, TypeScript, OpenRouter, PostgreSQL, Docker",
  keyStrengths: "Sub-100ms Latency · Zero-Downtime Delivery",
  responsibilities: "",
  active: true,
};

const DEPT_META: Record<
  string,
  { badgeCls: string; barCls: string; softBg: string; icon: typeof Code2 }
> = {
  Management: {
    badgeCls: "bg-amber-50 text-amber-800 ring-amber-200",
    barCls: "from-amber-500 to-orange-500",
    softBg: "bg-amber-50/50 border-amber-200/70",
    icon: Crown,
  },
  "Developer Team": {
    badgeCls: "bg-indigo-50 text-indigo-700 ring-indigo-200",
    barCls: "from-indigo-500 to-sky-500",
    softBg: "bg-indigo-50/45 border-indigo-200/70",
    icon: Code2,
  },
  "Marketing Team": {
    badgeCls: "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200",
    barCls: "from-fuchsia-500 to-pink-500",
    softBg: "bg-fuchsia-50/45 border-fuchsia-200/70",
    icon: Megaphone,
  },
  "Design Team": {
    badgeCls: "bg-violet-50 text-violet-700 ring-violet-200",
    barCls: "from-violet-500 to-purple-500",
    softBg: "bg-violet-50/45 border-violet-200/70",
    icon: Palette,
  },
  "Research Team": {
    badgeCls: "bg-cyan-50 text-cyan-800 ring-cyan-200",
    barCls: "from-cyan-500 to-teal-500",
    softBg: "bg-cyan-50/45 border-cyan-200/70",
    icon: FlaskConical,
  },
  "QA Tester Team": {
    badgeCls: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    barCls: "from-emerald-500 to-teal-500",
    softBg: "bg-emerald-50/45 border-emerald-200/70",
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
  const [viewMode, setViewMode] = useState<"cards" | "org">("cards");
  const [search, setSearch] = useState("");

  // Quick Task Assignment Modal state
  const [assignMember, setAssignMember] = useState<MemberRow | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskPriority, setTaskPriority] = useState<"medium" | "high" | "urgent">("high");
  const [taskDue, setTaskDue] = useState("");
  const [taskBusy, setTaskBusy] = useState(false);

  // Quick Direct Message Modal state
  const [msgMember, setMsgMember] = useState<MemberRow | null>(null);
  const [msgText, setMsgText] = useState("");
  const [msgBusy, setMsgBusy] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4200);
  };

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
      notify(editing.id ? "Member profile updated." : "New specialist added to the agency.");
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
      notify("Loaded full Bangladeshi 15-year AI agency leadership & specialist roster.");
      router.refresh();
    } finally {
      setDemoBusy(false);
    }
  }

  async function submitQuickTask(e: FormEvent) {
    e.preventDefault();
    if (!assignMember || !taskTitle.trim() || taskBusy) return;
    setTaskBusy(true);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: taskTitle.trim(),
          description: "",
          assigneeId: assignMember.id,
          priority: taskPriority,
          dueDate: taskDue || null,
          status: "todo",
          notify: true,
        }),
      });
      if (res.ok) {
        notify(`Assigned "${taskTitle.trim()}" to ${assignMember.name}.`);
        setAssignMember(null);
        setTaskTitle("");
        setTaskDue("");
        router.refresh();
      }
    } finally {
      setTaskBusy(false);
    }
  }

  async function submitQuickMessage(e: FormEvent) {
    e.preventDefault();
    if (!msgMember || !msgText.trim() || msgBusy) return;
    setMsgBusy(true);
    try {
      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          as: "owner",
          text: `Message ${msgMember.name}: ${msgText.trim()}`,
        }),
      });
      if (res.ok) {
        notify(`${assistantName} polished and delivered your note to ${msgMember.name}.`);
        setMsgMember(null);
        setMsgText("");
        router.refresh();
      }
    } finally {
      setMsgBusy(false);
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
      m.aiSpecialty.toLowerCase().includes(q) ||
      m.aiStack.toLowerCase().includes(q) ||
      m.seniorityTier.toLowerCase().includes(q)
    );
  });

  const deptOrder = [...AGENCY_DEPARTMENTS, "General"];
  const groupedDepts = deptOrder.filter((dept) => filtered.some((m) => m.department === dept));
  const extraDepts = Array.from(new Set(filtered.map((m) => m.department))).filter((d) => !groupedDepts.includes(d));
  const allVisibleDepts = [...groupedDepts, ...extraDepts];

  const managerRow = members.find((m) => m.department === "Management");
  const totalExpYears = members.reduce((sum, m) => sum + (m.experienceYears || 15), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Elite Bangladeshi AI Agency"
        title="Agency Leadership & AI Specialist Teams"
        description={`Founded by ${assistantName} and managed by ${managerRow?.name ?? "your Managing Director"}. Every Bangladeshi department lead and architect brings 15+ years of deep AI and production mastery.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200/90 bg-white p-1 shadow-2xs">
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
                  viewMode === "cards" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900",
                )}
              >
                <LayoutGrid className="size-3.5" /> Team Cards
              </button>
              <button
                type="button"
                onClick={() => setViewMode("org")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
                  viewMode === "org" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900",
                )}
              >
                <Network className="size-3.5" /> Org Chart
              </button>
            </div>
            <button onClick={seedAgencyRoster} disabled={demoBusy} className={btn.secondary} title="Refresh or restore the 12-member Bangladeshi AI roster">
              {demoBusy ? <Loader2 className="animate-spin" /> : <Sparkles className="text-emerald-600" />} Sync BD AI Roster
            </button>
            <button onClick={() => openNew()} className={btn.primary}>
              <UserPlus /> Add specialist
            </button>
          </div>
        }
      />

      {toast && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900 shadow-xs">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
          <span>{toast}</span>
        </div>
      )}

      {/* Agency Founder & Executive Command Banner */}
      <div className="relative overflow-hidden rounded-3xl border border-slate-800/80 bg-linear-to-br from-slate-950 via-slate-900 to-emerald-950 p-6 text-white shadow-xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full bg-emerald-500/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 left-1/3 size-56 rounded-full bg-teal-400/10 blur-3xl"
        />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="relative grid size-15 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-emerald-400 via-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/25 ring-1 ring-white/25">
              <Bot className="size-7.5" />
              <span className="absolute -right-1 -bottom-1 grid size-5.5 place-items-center rounded-full bg-amber-400 text-slate-950 ring-2 ring-slate-950">
                <Crown className="size-3" />
              </span>
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-semibold tracking-tight text-white">{assistantName}</h2>
                <Pill className="bg-amber-400/20 text-amber-200 ring-amber-400/35">Agency Founder</Pill>
                <Pill className="bg-emerald-500/20 text-emerald-200 ring-emerald-400/30">Super Brain Autonomous Chief</Pill>
              </div>
              <p className="max-w-2xl text-xs leading-relaxed text-slate-300 sm:text-sm">
                Founder of <b className="text-white">{companyName || "RansTech Digital"}</b> (Dhaka, Bangladesh). Leads Managing Director{" "}
                <b className="text-emerald-300">{managerRow?.name ?? "Tanvir Rahman"}</b> and 5 elite AI departments across Engineering, Growth Marketing, Product & 3D Design, Frontier AI Research, and Autonomous Security QA.
              </p>
            </div>
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-2.5 text-center sm:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5">
              <div className="text-lg font-semibold text-white">{members.length}</div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Principals</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5">
              <div className="text-lg font-semibold text-emerald-300">{totalExpYears}+ yrs</div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Combined Exp</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5">
              <div className="text-lg font-semibold text-amber-300">6</div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">AI Divisions</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5">
              <div className="text-lg font-semibold text-sky-300">Dhaka</div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">BD HQ · 24/7</div>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Visual Org Chart View */}
      {viewMode === "org" && members.length > 0 && (
        <Card className="space-y-6 p-6">
          <div className="text-center">
            <div className="inline-flex items-center gap-2.5 rounded-2xl border border-emerald-300/70 bg-linear-to-r from-slate-950 to-emerald-950 px-5 py-3 text-white shadow-md">
              <Crown className="size-4.5 text-amber-300" />
              <div className="text-left">
                <div className="text-sm font-semibold">{assistantName} · Agency Founder</div>
                <div className="text-[11px] text-emerald-200">Autonomous Executive Chief · {companyName || "RansTech Digital"}</div>
              </div>
            </div>

            {managerRow && (
              <>
                <div className="mx-auto h-6 w-0.5 bg-slate-300" />
                <div className="inline-flex items-center gap-3 rounded-2xl border border-amber-300/80 bg-amber-50/70 px-5 py-3 text-left shadow-xs">
                  <Avatar name={managerRow.name} size="sm" />
                  <div>
                    <div className="flex items-center gap-2">
                      <Link href={`/team/${managerRow.id}`} className="text-sm font-semibold text-slate-900 hover:underline">
                        {managerRow.name}
                      </Link>
                      <Pill className="bg-amber-100 text-amber-900 ring-amber-300">{managerRow.seniorityTier}</Pill>
                    </div>
                    <div className="text-xs text-slate-600">{managerRow.role} · {managerRow.experienceYears} yrs AI exp</div>
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            {AGENCY_DEPARTMENTS.filter((d) => d !== "Management").map((dept) => {
              const list = members.filter((m) => m.department === dept);
              const meta = DEPT_META[dept];
              const DeptIcon = meta.icon;
              return (
                <div key={dept} className={cn("rounded-2xl border p-4", meta.softBg)}>
                  <div className="mb-3 flex items-center gap-2">
                    <div className={cn("grid size-7 place-items-center rounded-lg ring-1 ring-inset", meta.badgeCls)}>
                      <DeptIcon className="size-3.5" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-900">{dept}</div>
                      <div className="text-[10px] text-slate-500">{list.length} principals</div>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {list.map((m) => (
                      <Link
                        key={m.id}
                        href={`/team/${m.id}`}
                        className="block rounded-xl border border-white/90 bg-white p-2.5 shadow-2xs transition hover:border-emerald-300 hover:shadow-xs"
                      >
                        <div className="flex items-center gap-2">
                          <Avatar name={m.name} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-slate-900">{m.name}</div>
                            <div className="truncate text-[11px] text-slate-500">{m.role}</div>
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {m.experienceYears}y exp
                          </span>
                          <span className="truncate rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                            {m.seniorityTier}
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Filter Bar + Search */}
      {viewMode === "cards" && members.length > 0 && (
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
          <div className="relative lg:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, AI stack, or specialty..."
              className="h-9 w-full rounded-xl border border-slate-200/80 bg-slate-50/70 pr-3 pl-8.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:bg-white"
            />
          </div>
        </div>
      )}

      {members.length === 0 ? (
        <Card className="p-10 text-center">
          <Users className="mx-auto size-10 text-slate-300" />
          <p className="mt-3 font-semibold text-slate-800">No agency specialists yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            Onboard {assistantName}&apos;s full Bangladeshi 15-year AI agency leadership and specialist teams in one click.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button onClick={seedAgencyRoster} disabled={demoBusy} className={btn.primary}>
              {demoBusy ? <Loader2 className="animate-spin" /> : <Sparkles />} Build Bangladeshi AI Agency
            </button>
            <button onClick={() => openNew()} className={btn.secondary}>
              <UserPlus /> Add single specialist
            </button>
          </div>
        </Card>
      ) : viewMode === "cards" ? (
        <div className="space-y-8">
          {allVisibleDepts.map((dept) => {
            const deptMembers = filtered.filter((m) => m.department === dept);
            if (!deptMembers.length) return null;
            const meta = DEPT_META[dept] ?? {
              badgeCls: "bg-slate-100 text-slate-700 ring-slate-200",
              barCls: "from-slate-500 to-slate-700",
              softBg: "bg-slate-50 border-slate-200",
              icon: Users,
            };
            const DeptIcon = meta.icon;

            return (
              <section key={dept} className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className={cn("grid size-9 place-items-center rounded-xl ring-1 ring-inset", meta.badgeCls)}>
                      <DeptIcon className="size-4.5" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">{dept}</h3>
                      <p className="text-xs text-slate-400">
                        {deptMembers.length} Bangladeshi AI principal{deptMembers.length === 1 ? "" : "s"} · 15+ years mastery
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openNew(dept)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900"
                  >
                    <UserPlus className="size-3.5 text-emerald-600" /> Add to {dept}
                  </button>
                </div>

                <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {deptMembers.map((m) => {
                    const stackList = m.aiStack
                      ? m.aiStack
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean)
                      : [];
                    return (
                      <Card
                        key={m.id}
                        className={cn(
                          "group relative flex flex-col overflow-hidden p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300/90 hover:shadow-md",
                          !m.active && "opacity-60",
                        )}
                      >
                        <div className={cn("absolute inset-x-0 top-0 h-1.5 bg-linear-to-r", meta.barCls)} />

                        {/* Identity Header */}
                        <div className="flex items-start gap-3.5">
                          <Avatar name={m.name} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                href={`/team/${m.id}`}
                                className="truncate text-base font-semibold text-slate-900 hover:text-emerald-700"
                              >
                                {m.name}
                              </Link>
                              {!m.active && <Pill>Paused</Pill>}
                            </div>
                            <p className="line-clamp-1 text-xs font-semibold text-slate-600">{m.role || "Principal AI Specialist"}</p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <Pill className="bg-slate-900 text-white ring-slate-900">
                                {m.seniorityTier || "Distinguished Principal"}
                              </Pill>
                              <Pill className="bg-amber-50 text-amber-800 ring-amber-200">
                                <Award className="size-3" /> {m.experienceYears || 15} yrs exp
                              </Pill>
                            </div>
                          </div>
                          <Pill className={UPDATE_STATUS_STYLES[m.todayStatus ?? "Waiting"] ?? UPDATE_STATUS_STYLES.Waiting}>
                            {m.todayStatus ?? "On Duty"}
                          </Pill>
                        </div>

                        {/* AI Specialty Callout */}
                        {m.aiSpecialty && (
                          <div className="mt-3.5 flex items-start gap-2 rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-3 py-2.5 text-xs text-emerald-950">
                            <BrainCircuit className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                            <span className="line-clamp-2 font-medium leading-relaxed">{m.aiSpecialty}</span>
                          </div>
                        )}

                        {/* Key Strengths */}
                        {m.keyStrengths && (
                          <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                            <Zap className="size-3.5 shrink-0 text-amber-500" />
                            <span className="truncate">{m.keyStrengths}</span>
                          </div>
                        )}

                        {/* AI Tooling & Stack Chips */}
                        {stackList.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1">
                            <Cpu className="mr-0.5 size-3.5 text-slate-400" />
                            {stackList.slice(0, 5).map((tool) => (
                              <span
                                key={tool}
                                className="rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                              >
                                {tool}
                              </span>
                            ))}
                          </div>
                        )}

                        {m.responsibilities && (
                          <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-500">{m.responsibilities}</p>
                        )}

                        {/* Metrics Strip */}
                        <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2">
                            <dt className="text-[10px] uppercase tracking-wide text-slate-400">Updates · 7d</dt>
                            <dd className="mt-0.5 text-sm font-semibold text-slate-800">{m.updates7}</dd>
                          </div>
                          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2">
                            <dt className="text-[10px] uppercase tracking-wide text-slate-400">Missed · 7d</dt>
                            <dd className={cn("mt-0.5 text-sm font-semibold", m.missed7 ? "text-rose-600" : "text-slate-800")}>
                              {m.missed7}
                            </dd>
                          </div>
                          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2">
                            <dt className="text-[10px] uppercase tracking-wide text-slate-400">Open tasks</dt>
                            <dd className="mt-0.5 text-sm font-semibold text-indigo-700">{m.openTasks}</dd>
                          </div>
                        </dl>

                        <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Phone className="size-3" /> +{m.phone}
                          </span>
                          <span className="flex items-center gap-1">
                            <Stars value={m.avgQuality} />
                            {m.lastUpdateAt ? `· ${timeAgo(m.lastUpdateAt)}` : ""}
                          </span>
                        </div>

                        {/* Quick Executive Action Footer */}
                        <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => {
                              setAssignMember(m);
                              setTaskTitle("");
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                          >
                            <ListPlus className="size-3.5 text-emerald-600" /> Assign task
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMsgMember(m);
                              setMsgText("");
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                          >
                            <MessageSquareText className="size-3.5 text-sky-600" /> Message
                          </button>
                          {m.active && <AskUpdateButton memberId={m.id} name={m.name} />}

                          <div className="ml-auto flex items-center gap-0.5">
                            <Link href={`/team/${m.id}`} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Full profile">
                              <ChevronRight className="size-4" />
                            </Link>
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
                                  seniorityTier: m.seniorityTier || "Distinguished Principal",
                                  aiSpecialty: m.aiSpecialty || "",
                                  aiStack: m.aiStack || "",
                                  keyStrengths: m.keyStrengths || "",
                                  responsibilities: m.responsibilities,
                                  active: m.active,
                                });
                              }}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              title="Edit specialist"
                            >
                              <Pencil className="size-3.5" />
                            </button>
                            <button
                              onClick={() => toggle(m)}
                              className="rounded-lg px-1.5 py-1 text-[11px] font-medium text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            >
                              {m.active ? "Pause" : "Resume"}
                            </button>
                            <button
                              onClick={() => remove(m)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Remove"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : null}

      {/* Quick Assign Task Modal */}
      {assignMember && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => !taskBusy && setAssignMember(null)}
        >
          <form
            onSubmit={submitQuickTask}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md animate-fade-in rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="font-semibold text-slate-900">Assign task to {assignMember.name}</h3>
                <p className="text-xs text-slate-400">{assignMember.department} · {assignMember.role}</p>
              </div>
              <button type="button" onClick={() => setAssignMember(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="size-4.5" />
              </button>
            </div>
            <div className="space-y-3.5 p-5">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">What needs to be delivered?</span>
                <input
                  autoFocus
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="e.g. Build AI product recommendation widget for Black Star Beauty"
                  className={cn(inputCls, "mt-1.5")}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Priority</span>
                  <select
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as "medium" | "high" | "urgent")}
                    className={cn(inputCls, "mt-1.5")}
                  >
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Due date (optional)</span>
                  <input type="date" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} className={cn(inputCls, "mt-1.5")} />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
              <button type="button" onClick={() => setAssignMember(null)} className={btn.secondary}>
                Cancel
              </button>
              <button type="submit" disabled={!taskTitle.trim() || taskBusy} className={btn.primary}>
                {taskBusy ? <Loader2 className="animate-spin" /> : <ListPlus />} Assign & Notify
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Message Teammate Modal */}
      {msgMember && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => !msgBusy && setMsgMember(null)}
        >
          <form
            onSubmit={submitQuickMessage}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md animate-fade-in rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="font-semibold text-slate-900">Message {msgMember.name}</h3>
                <p className="text-xs text-slate-400">
                  {assistantName} polishes your rough note into warm human prose before sending
                </p>
              </div>
              <button type="button" onClick={() => setMsgMember(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="size-4.5" />
              </button>
            </div>
            <div className="p-5">
              <textarea
                autoFocus
                rows={3}
                value={msgText}
                onChange={(e) => setMsgText(e.target.value)}
                placeholder={`Write a quick note for ${msgMember.name} (rough shorthand is fine)...`}
                className={inputCls}
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
              <button type="button" onClick={() => setMsgMember(null)} className={btn.secondary}>
                Cancel
              </button>
              <button type="submit" disabled={!msgText.trim() || msgBusy} className={btn.primary}>
                {msgBusy ? <Loader2 className="animate-spin" /> : <Send />} Polish & Send
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full Add/Edit Specialist Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 backdrop-blur-sm sm:items-center"
          onClick={() => !saving && setEditing(null)}
        >
          <form
            onSubmit={save}
            className="max-h-[92dvh] w-full max-w-xl animate-fade-in overflow-y-auto rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <h2 className="font-semibold text-slate-900">{editing.id ? "Edit AI specialist" : "Add AI specialist"}</h2>
              <button type="button" onClick={() => setEditing(null)} className={cn(btn.ghost, "px-2")} aria-label="Close">
                <X />
              </button>
            </div>
            <div className="space-y-4 p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">Name</span>
                  <input
                    className={cn(inputCls, "mt-1.5")}
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    placeholder="e.g. Tariq Mahmud"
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
                  <span className="text-sm font-medium text-slate-700">Executive Role</span>
                  <input
                    className={cn(inputCls, "mt-1.5")}
                    value={editing.role}
                    onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                    placeholder="e.g. Chief AI Systems & Full-Stack Architect"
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
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">Seniority tier</span>
                  <input
                    className={cn(inputCls, "mt-1.5")}
                    value={editing.seniorityTier}
                    onChange={(e) => setEditing({ ...editing, seniorityTier: e.target.value })}
                    placeholder="e.g. Distinguished Fellow"
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">WhatsApp number</span>
                  <input
                    className={cn(inputCls, "mt-1.5")}
                    value={editing.phone}
                    onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                    placeholder="8801712345678"
                    inputMode="tel"
                  />
                </label>
              </div>
              <label className="block">
                <span className="text-sm font-medium text-slate-700">AI specialization</span>
                <input
                  className={cn(inputCls, "mt-1.5")}
                  value={editing.aiSpecialty}
                  onChange={(e) => setEditing({ ...editing, aiSpecialty: e.target.value })}
                  placeholder="e.g. Multi-Agent LLM Orchestration, Hybrid RAG & Distributed Cloud"
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-700">AI & Tech Stack (comma-separated)</span>
                <input
                  className={cn(inputCls, "mt-1.5")}
                  value={editing.aiStack}
                  onChange={(e) => setEditing({ ...editing, aiStack: e.target.value })}
                  placeholder="e.g. Next.js, TypeScript, OpenRouter, pgvector, Docker"
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-700">Signature Impact & Strengths</span>
                <input
                  className={cn(inputCls, "mt-1.5")}
                  value={editing.keyStrengths}
                  onChange={(e) => setEditing({ ...editing, keyStrengths: e.target.value })}
                  placeholder="e.g. Sub-100ms API Architecture · Zero-Downtime Infrastructure"
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-700">Core Responsibilities</span>
                <textarea
                  rows={2}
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
                {saving && <Loader2 className="animate-spin" />} Save specialist
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
