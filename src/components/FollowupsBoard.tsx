"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  AlarmClock,
  Briefcase,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  Send,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import { Card, EmptyState, PageHeader, Pill, btn, inputCls } from "./ui";
import { toast } from "./Toast";
import { cn } from "@/lib/utils";
import { formatDay } from "@/lib/time";

export type FollowupRow = {
  id: number;
  targetType: "owner" | "member" | "client" | "contact";
  memberId: number | null;
  clientId: number | null;
  phone: string;
  name: string;
  note: string;
  dueDate: string;
  dueTime: string;
  status: string;
  sentAt: string | null;
  memberName: string | null;
  clientName: string | null;
};

type Target = "owner" | "member" | "client";

const TARGETS: { key: Target; label: string; icon: typeof UserRound; hint: string }[] = [
  { key: "owner", label: "Me", icon: UserRound, hint: "A reminder to my own WhatsApp" },
  { key: "member", label: "Teammate", icon: Users, hint: "Chitti follows up with them on WhatsApp" },
  { key: "client", label: "Client", icon: Briefcase, hint: "A polite client check-in on WhatsApp" },
];

export default function FollowupsBoard({
  initialFollowups,
  members,
  clients,
  today,
}: {
  initialFollowups: FollowupRow[];
  members: { id: number; name: string }[];
  clients: { id: number; name: string; company: string }[];
  today: string;
}) {
  const [rows, setRows] = useState<FollowupRow[]>(initialFollowups);
  const [target, setTarget] = useState<Target>("owner");
  const [note, setNote] = useState("");
  const [dueDate, setDueDate] = useState(today);
  const [dueTime, setDueTime] = useState("10:00");
  const [memberId, setMemberId] = useState<string>(members[0] ? String(members[0].id) : "");
  const [clientId, setClientId] = useState<string>(clients[0] ? String(clients[0].id) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    const res = await fetch("/api/followups", { cache: "no-store" });
    if (res.ok) setRows(((await res.json()) as { followups: FollowupRow[] }).followups);
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/followups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType: target,
          memberId: target === "member" ? Number(memberId) : undefined,
          clientId: target === "client" ? Number(clientId) : undefined,
          note: note.trim(),
          dueDate,
          dueTime,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not schedule it");
      setNote("");
      toast("Follow-up scheduled");
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not schedule it");
    } finally {
      setBusy(false);
    }
  }

  async function sendNow(row: FollowupRow) {
    if (!confirm(`Send “${row.note}” on WhatsApp right now?`)) return;
    const res = await fetch("/api/followups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "send", id: row.id }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; followup?: FollowupRow };
    // A send that never left the building is not a success, so it stays on the board to retry.
    if (data.followup) setRows((prev) => prev.map((r) => (r.id === row.id ? data.followup! : r)));
    if (!res.ok) {
      toast(data.error || "Nothing was delivered — check the WhatsApp connection.", "error");
      return;
    }
    toast("Sent on WhatsApp", "success");
  }

  async function remove(row: FollowupRow) {
    if (!confirm(`Cancel the follow-up “${row.note}”?`)) return;
    const res = await fetch(`/api/followups?id=${row.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast("Could not cancel that follow-up", "error");
      return;
    }
    setRows((prev) => prev.filter((r) => r.id !== row.id));
    toast("Follow-up cancelled", "info");
  }

  const { pending, failed, sent } = useMemo(
    () => ({
      pending: rows.filter((r) => r.status === "pending"),
      failed: rows.filter((r) => r.status === "failed"),
      sent: rows.filter((r) => r.status === "sent"),
    }),
    [rows],
  );

  const targetLabel = (r: FollowupRow) => {
    if (r.targetType === "member") return r.memberName || r.name || "Teammate";
    if (r.targetType === "client") return r.clientName || r.name || "Client";
    if (r.targetType === "contact") return r.name || `+${r.phone}`;
    return "You";
  };

  const targetIcon = (r: FollowupRow) =>
    r.targetType === "member" ? Users : r.targetType === "client" ? Briefcase : UserRound;

  const isLate = (r: FollowupRow) => r.status === "pending" && r.dueDate < today;

  const shiftDays = (days: number) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    setDueDate(d.toISOString().slice(0, 10));
  };

  const quickDates = [
    { label: "Today", days: 0 },
    { label: "Tomorrow", days: 1 },
    { label: "In 3 days", days: 3 },
    { label: "Next week", days: 7 },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Follow-ups"
        description="Things Chitti should chase for you later — a nudge to yourself, a teammate, or a client"
      />

      <Card className="p-4 sm:p-5">
        <form onSubmit={add} className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {TARGETS.map((t) => {
              const Icon = t.icon;
              const active = target === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTarget(t.key)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition",
                    active
                      ? "bg-slate-900 text-white"
                      : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900",
                  )}
                >
                  <Icon className="size-3.5" /> {t.label}
                </button>
              );
            })}
            <span className="self-center pl-1 text-xs text-slate-400">
              {TARGETS.find((t) => t.key === target)?.hint}
            </span>
          </div>

          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              target === "owner"
                ? "Remind me to send the invoice to Black Star…"
                : target === "member"
                  ? "Ask how the pricing page is going…"
                  : "Check in on the launch timeline…"
            }
            className={inputCls}
          />

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400">When:</span>
            {quickDates.map((q) => {
              const day = (() => {
                const d = new Date(`${today}T00:00:00Z`);
                d.setUTCDate(d.getUTCDate() + q.days);
                return d.toISOString().slice(0, 10);
              })();
              return (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => shiftDays(q.days)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-xs font-medium transition",
                    dueDate === day
                      ? "bg-brand-600 text-white"
                      : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900",
                  )}
                >
                  {q.label}
                </button>
              );
            })}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-4">
            {target === "member" && (
              <select value={memberId} onChange={(e) => setMemberId(e.target.value)} className={inputCls}>
                {members.length === 0 && <option value="">No teammates yet</option>}
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
            {target === "client" && (
              <select value={clientId} onChange={(e) => setClientId(e.target.value)} className={inputCls}>
                {clients.length === 0 && <option value="">No clients yet</option>}
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className={inputCls}
              aria-label="Date"
            />
            <input
              type="time"
              value={dueTime}
              onChange={(e) => setDueTime(e.target.value)}
              className={inputCls}
              aria-label="Time"
            />
            <button
              type="submit"
              disabled={busy || !note.trim() || (target === "member" && !members.length) || (target === "client" && !clients.length)}
              className={btn.primary}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Plus />} Schedule
            </button>
          </div>

          {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}
        </form>
      </Card>

      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Upcoming</h2>
          <Pill>{pending.length}</Pill>
        </div>
        {pending.length === 0 ? (
          <EmptyState
            icon={<AlarmClock className="size-6" />}
            title="Nothing scheduled"
            description="Add a follow-up above and Chitti will send it on WhatsApp at the date and time you pick."
          />
        ) : (
          <Card className="divide-y divide-slate-100 overflow-hidden">
            {pending.map((r) => {
              const Icon = targetIcon(r);
              return (
                <div key={r.id} className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
                  <div
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-xl ring-1 ring-inset",
                      isLate(r) ? "bg-rose-50 text-rose-600 ring-rose-200" : "bg-slate-100 text-slate-500 ring-slate-200/70",
                    )}
                  >
                    <Icon className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900">{r.note}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Pill className="bg-slate-100 text-slate-600 ring-slate-200">{targetLabel(r)}</Pill>
                      <Pill className={isLate(r) ? "bg-rose-50 text-rose-700 ring-rose-200" : undefined}>
                        <Clock className="size-3" /> {r.dueDate === today ? "Today" : formatDay(r.dueDate)} · {r.dueTime}
                      </Pill>
                      {isLate(r) && <span className="text-[11px] font-medium text-rose-600">waiting to send</span>}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      onClick={() => void sendNow(r)}
                      title="Send now"
                      className="grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-emerald-50 hover:text-emerald-600"
                    >
                      <Send className="size-4" />
                    </button>
                    <button
                      onClick={() => void remove(r)}
                      title="Cancel"
                      className="grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </Card>
        )}
      </section>

      {failed.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Needs another try</h2>
            <Pill className="bg-rose-50 text-rose-700 ring-rose-200">{failed.length}</Pill>
          </div>
          <p className="-mt-1 text-xs text-slate-500">
            These were due but nothing was delivered, usually because WhatsApp was not connected. Send one again, or
            cancel it.
          </p>
          <Card className="divide-y divide-slate-100 overflow-hidden">
            {failed.map((r) => {
              const Icon = targetIcon(r);
              return (
                <div key={r.id} className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
                  <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-200">
                    <Icon className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900">{r.note}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Pill className="bg-slate-100 text-slate-600 ring-slate-200">{targetLabel(r)}</Pill>
                      <Pill className="bg-rose-50 text-rose-700 ring-rose-200">
                        <Clock className="size-3" /> Was due {formatDay(r.dueDate)} · {r.dueTime}
                      </Pill>
                      <span className="text-[11px] font-medium text-rose-600">not delivered</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      onClick={() => void sendNow(r)}
                      title="Try again"
                      className="grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-emerald-50 hover:text-emerald-600"
                    >
                      <Send className="size-4" />
                    </button>
                    <button
                      onClick={() => void remove(r)}
                      title="Cancel"
                      className="grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </Card>
        </section>
      )}

      {sent.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Already sent</h2>
            <Pill>{sent.length}</Pill>
          </div>
          <Card className="divide-y divide-slate-100 overflow-hidden">
            {sent.slice(0, 20).map((r) => (
              <div key={r.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                <p className="min-w-0 flex-1 truncate text-sm text-slate-600">{r.note}</p>
                <span className="shrink-0 text-xs text-slate-400">
                  {targetLabel(r)} · {formatDay(r.dueDate)}
                </span>
                <Send className="size-3.5 shrink-0 text-slate-300" />
              </div>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}
