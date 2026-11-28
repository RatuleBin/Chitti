"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  Award,
  BookOpen,
  ChevronDown,
  ChevronUp,
  HeartHandshake,
  Loader2,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { cn, initials } from "@/lib/utils";
import type { MemberPulse, TeamPulseReport } from "@/lib/intelligence";

type KudosItem = {
  id: number;
  memberId: number;
  memberName: string;
  fromName: string;
  reason: string;
  sharedInTeam: boolean;
  createdAt: string;
};

type MemoryItem = {
  id: number;
  category: string;
  content: string;
  createdAt: string;
};

type SimpleMember = {
  id: number;
  name: string;
  role: string;
};

const STATUS_BADGE: Record<MemberPulse["health"], { label: string; style: string }> = {
  thriving: {
    label: "Thriving",
    style: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20",
  },
  steady: {
    label: "Steady",
    style: "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/20",
  },
  stretched: {
    label: "Stretched",
    style: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20",
  },
  at_risk: {
    label: "Needs support",
    style: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20",
  },
};

export default function PulseDashboard({ assistantName }: { assistantName: string }) {
  const [pulse, setPulse] = useState<TeamPulseReport | null>(null);
  const [kudosList, setKudosList] = useState<KudosItem[]>([]);
  const [memoriesList, setMemoriesList] = useState<MemoryItem[]>([]);
  const [members, setMembers] = useState<SimpleMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedMember, setExpandedMember] = useState<number | null>(null);

  // Kudos form
  const [selectedMemberId, setSelectedMemberId] = useState<string>("");
  const [kudosReason, setKudosReason] = useState("");
  const [shareKudos, setShareKudos] = useState(true);
  const [sendingKudos, setSendingKudos] = useState(false);

  // Memory form
  const [memCategory, setMemCategory] = useState("rule");
  const [memContent, setMemContent] = useState("");
  const [savingMem, setSavingMem] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/pulse", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          pulse: TeamPulseReport;
          kudos: KudosItem[];
          memories: MemoryItem[];
          members: SimpleMember[];
        };
        if (!alive) return;
        setPulse(data.pulse);
        setKudosList(data.kudos ?? []);
        setMemoriesList(data.memories ?? []);
        setMembers(data.members ?? []);
        if (data.members?.[0]) {
          setSelectedMemberId(String(data.members[0].id));
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function refreshPulse() {
    const res = await fetch("/api/pulse", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as {
      pulse: TeamPulseReport;
      kudos: KudosItem[];
      memories: MemoryItem[];
    };
    setPulse(data.pulse);
    setKudosList(data.kudos ?? []);
    setMemoriesList(data.memories ?? []);
  }

  async function handleSendKudos(e: React.FormEvent) {
    e.preventDefault();
    const memberId = Number(selectedMemberId);
    if (!memberId || !kudosReason.trim() || sendingKudos) return;
    setSendingKudos(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/kudos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId,
          reason: kudosReason.trim(),
          shareWithTeam: shareKudos,
        }),
      });
      const data = (await res.json()) as { kudos?: KudosItem; error?: string };
      if (!res.ok || !data.kudos) {
        setError(data.error ?? "Could not send appreciation.");
      } else {
        setKudosReason("");
        setNotice(
          `Sent a polished human appreciation message to ${data.kudos.memberName}${
            shareKudos ? " and shared it with the team." : "."
          }`,
        );
        await refreshPulse();
      }
    } finally {
      setSendingKudos(false);
    }
  }

  async function handleSaveMemory(e: React.FormEvent) {
    e.preventDefault();
    if (!memContent.trim() || savingMem) return;
    setSavingMem(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: memCategory, content: memContent.trim() }),
      });
      const data = (await res.json()) as { memory?: MemoryItem; error?: string };
      if (!res.ok || !data.memory) {
        setError(data.error ?? "Could not save rule.");
      } else {
        setMemoriesList((prev) => [data.memory!, ...prev]);
        setMemContent("");
        setNotice(`${assistantName} will remember this rule across all future chats.`);
      }
    } finally {
      setSavingMem(false);
    }
  }

  async function deleteMemory(id: number) {
    const res = await fetch(`/api/memories?id=${id}`, { method: "DELETE" });
    if (res.ok) {
      setMemoriesList((prev) => prev.filter((m) => m.id !== id));
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200/80 bg-white p-16 text-sm text-slate-500">
        <Loader2 className="mr-2 size-4 animate-spin text-emerald-600" />
        Analyzing workload, momentum, and 1-on-1 talking points...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Team Pulse, Appreciations and Brain Memory
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Spot overload early, prepare thoughtful 1-on-1 check-ins, recognize wins, and teach {assistantName} standing rules.
          </p>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {pulse && (() => {
        const rated = pulse.members.filter((m) => m.responseRate14d !== null);
        const avgResp = rated.length
          ? Math.round(rated.reduce((acc, m) => acc + (m.responseRate14d ?? 0), 0) / rated.length)
          : 100;
        const atRiskCount = pulse.members.filter((m) => m.health === "at_risk" || m.health === "stretched").length;
        const totalOpenTasks = pulse.members.reduce((acc, m) => acc + m.openTasks, 0);
        const totalOverdueTasks = pulse.members.reduce((acc, m) => acc + m.overdueTasks, 0);
        return (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs sm:col-span-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                  Overall Team Health
                </span>
                <Activity className="size-4 text-emerald-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-3">
                <span className="text-3xl font-bold text-slate-900">{pulse.overallScore}</span>
                <span className="text-xs font-medium text-slate-500">out of 100</span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{pulse.overallSummary}</p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                  Check-in Response
                </span>
                <HeartHandshake className="size-4 text-sky-600" />
              </div>
              <div className="mt-2 text-3xl font-bold text-slate-900">{avgResp}%</div>
              <p className="mt-2 text-xs text-slate-500">14 day check-in completion rate</p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                  Needs Attention
                </span>
                <ShieldAlert className="size-4 text-amber-600" />
              </div>
              <div className="mt-2 text-3xl font-bold text-slate-900">{atRiskCount}</div>
              <p className="mt-2 text-xs text-slate-500">
                {totalOpenTasks} open tasks ({totalOverdueTasks} overdue)
              </p>
            </div>
          </div>
        );
      })()}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Member Workload & 1-on-1 Coach */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">
              Workload Radar and 1-on-1 Coaching Prep
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Click any teammate to open tailored human talking points for your next 1-on-1 conversation.
            </p>

            {!pulse || pulse.members.length === 0 ? (
              <p className="mt-6 text-sm text-slate-500">Add team members first to see workload radar.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {pulse.members.map((mp) => {
                  const badge = STATUS_BADGE[mp.health];
                  const isOpen = expandedMember === mp.id;
                  return (
                    <div
                      key={mp.id}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/40 transition hover:border-slate-300"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedMember(isOpen ? null : mp.id)}
                        className="flex w-full items-center justify-between gap-3 p-4 text-left"
                      >
                        <div className="flex items-center gap-3">
                          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                            {initials(mp.name)}
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900">{mp.name}</span>
                              {mp.role && (
                                <span className="text-xs text-slate-500">{mp.role}</span>
                              )}
                              <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", badge.style)}>
                                {badge.label}
                              </span>
                              {mp.onLeave && (
                                <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">
                                  On leave
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-slate-600">{mp.coachingNote}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 text-right">
                          <div className="hidden sm:block">
                            <div className="text-xs font-semibold text-slate-800">
                              {mp.openTasks} open / {mp.doneTasks14d} done (14d)
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {mp.responseRate14d ?? 100}% updates · {mp.kudosCount} kudos
                            </div>
                          </div>
                          {isOpen ? (
                            <ChevronUp className="size-4 text-slate-400" />
                          ) : (
                            <ChevronDown className="size-4 text-slate-400" />
                          )}
                        </div>
                      </button>

                      {isOpen && (
                        <div className="border-t border-slate-200/70 bg-white px-4 py-3.5 text-xs">
                          <div className="grid grid-cols-2 gap-2 pb-3 sm:grid-cols-4">
                            <div className="rounded-lg bg-slate-50 p-2">
                              <span className="text-slate-500">Overdue tasks</span>
                              <p className="mt-0.5 font-semibold text-slate-900">{mp.overdueTasks}</p>
                            </div>
                            <div className="rounded-lg bg-slate-50 p-2">
                              <span className="text-slate-500">Blocked days (14d)</span>
                              <p className="mt-0.5 font-semibold text-slate-900">{mp.blockedDays14d}</p>
                            </div>
                            <div className="rounded-lg bg-slate-50 p-2">
                              <span className="text-slate-500">Update clarity</span>
                              <p className="mt-0.5 font-semibold text-slate-900">
                                {mp.avgQuality ? `${mp.avgQuality} / 5` : "No ratings yet"}
                              </p>
                            </div>
                            <div className="rounded-lg bg-slate-50 p-2">
                              <span className="text-slate-500">Updates (7d)</span>
                              <p className="mt-0.5 font-semibold text-slate-900">{mp.updates7d}</p>
                            </div>
                          </div>

                          <p className="font-semibold tracking-wide text-slate-700 uppercase">
                            Suggested 1-on-1 Talking Points
                          </p>
                          <ul className="mt-2 space-y-1.5 text-slate-700">
                            {mp.oneOnOneAgenda.map((point, idx) => (
                              <li key={idx} className="rounded-lg bg-emerald-50/50 px-3 py-2 leading-relaxed">
                                {point}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Send Kudos + Persistent Brain Memory */}
        <div className="space-y-6 lg:col-span-5">
          {/* Kudos Card */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                <Award className="size-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Send Team Appreciation</h2>
                <p className="text-xs text-slate-500">
                  {assistantName} polishes your note and delivers warm human recognition
                </p>
              </div>
            </div>

            <form onSubmit={handleSendKudos} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Teammate</label>
                <select
                  value={selectedMemberId}
                  onChange={(e) => setSelectedMemberId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.role ? `(${m.role})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  What did they do well? (rough shorthand is fine)
                </label>
                <input
                  type="text"
                  value={kudosReason}
                  onChange={(e) => setKudosReason(e.target.value)}
                  placeholder="e.g. fixing checkout bug super fast before client demo"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={shareKudos}
                  onChange={(e) => setShareKudos(e.target.checked)}
                  className="size-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Also share a quick shoutout with the rest of the team</span>
              </label>

              <button
                type="submit"
                disabled={sendingKudos || !kudosReason.trim() || !selectedMemberId}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {sendingKudos ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                Send Warm Appreciation
              </button>
            </form>

            {kudosList.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  Recent Appreciations
                </p>
                <div className="mt-2 space-y-2">
                  {kudosList.slice(0, 4).map((k) => (
                    <div key={k.id} className="rounded-xl bg-amber-50/50 px-3 py-2 text-xs text-slate-700">
                      <span className="font-semibold text-slate-900">{k.memberName}</span> recognized by{" "}
                      <span className="font-medium">{k.fromName}</span> for {k.reason}.
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Brain Memory / Standing Rules Card */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                <BookOpen className="size-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">{assistantName} Standing Memory</h2>
                <p className="text-xs text-slate-500">
                  SOPs, preferences, and team facts remembered in every conversation
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveMemory} className="mt-4 space-y-3">
              <div className="flex gap-2">
                <select
                  value={memCategory}
                  onChange={(e) => setMemCategory(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="rule">Rule</option>
                  <option value="project">Project</option>
                  <option value="preference">Preference</option>
                  <option value="policy">Policy</option>
                </select>
                <input
                  type="text"
                  value={memContent}
                  onChange={(e) => setMemContent(e.target.value)}
                  placeholder="e.g. Client demos happen every Thursday at 4pm"
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingMem || !memContent.trim()}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {savingMem ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                  Save
                </button>
              </div>
            </form>

            {memoriesList.length === 0 ? (
              <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
                <Sparkles className="mr-1 inline size-3.5 text-emerald-600" />
                Tip: You can also tell {assistantName} in chat{" "}
                <span className="font-medium text-slate-700">
                  &ldquo;remember that staging deploys freeze on Fridays&rdquo;
                </span>{" "}
                and it will appear here automatically.
              </div>
            ) : (
              <div className="mt-4 space-y-2">
                {memoriesList.map((mem) => (
                  <div
                    key={mem.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="mr-2 rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-slate-600 uppercase ring-1 ring-slate-200">
                        {mem.category}
                      </span>
                      <span className="text-slate-800">{mem.content}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteMemory(mem.id)}
                      className="shrink-0 text-slate-400 hover:text-rose-600"
                      title="Forget rule"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
