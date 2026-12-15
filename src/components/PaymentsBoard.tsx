"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Banknote, Check, Clock, Plus, Search, Trash2, UserRound, Users } from "lucide-react";
import { toast } from "./Toast";
import { Avatar, Card, EmptyState, Pill, btn, inputCls } from "./ui";
import { cn } from "@/lib/utils";
import { totalsBySymbol } from "@/lib/money";

export type PaymentItem = {
  id: number;
  /** Null after the teammate behind it was removed — the money stays, waiting to be given on. */
  memberId: number | null;
  memberName: string | null;
  memberAvatar?: string | null;
  taskId: number | null;
  taskTitle: string | null;
  amount: string;
  note: string;
  status: string;
  paidAt: string | null;
  createdAt: string;
};

export type PaymentMember = { id: number; name: string; avatar?: string };
export type PaymentTask = {
  id: number;
  title: string;
  assigneeId: number | null;
};

/** Per-currency totals: two currencies are never added into one meaningless number. */
const totalLine = (rows: PaymentItem[]) => {
  const { totals } = totalsBySymbol(rows.map((r) => r.amount));
  return totals.length === 0 ? "—" : totals.map((t) => `${t.symbol}${t.amount.toLocaleString("en-US")}`).join(" + ");
};

const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** Where the money for the team is recorded: each row is tied to a teammate and, if it helps, a task. */
export default function PaymentsBoard({
  initial,
  members,
  tasks,
  today,
}: {
  initial: PaymentItem[];
  members: PaymentMember[];
  tasks: PaymentTask[];
  today: string;
}) {
  const [rows, setRows] = useState<PaymentItem[]>(initial);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<number | "all" | "former">("all");
  const [query, setQuery] = useState("");
  const noTeam = members.length === 0;
  const [form, setForm] = useState({
    memberId: members[0]?.id ?? 0,
    amount: "",
    taskId: 0,
    status: "paid",
    paidAt: today,
    note: "",
  });

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === "former" ? r.memberId !== null : filter !== "all" && r.memberId !== filter) return false;
      if (!needle) return true;
      return [r.memberName, r.amount, r.taskTitle, r.note]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [rows, filter, query]);

  const paidTotal = totalLine(rows.filter((r) => r.status === "paid"));
  const pendingTotal = totalLine(rows.filter((r) => r.status === "pending"));
  const memberTasks = tasks.filter((t) => t.assigneeId === form.memberId);
  const memberTotals = useMemo(
    () =>
      members.map((m) => {
        const own = rows.filter((r) => r.memberId === m.id);
        return {
          id: m.id,
          name: m.name,
          avatar: m.avatar,
          paid: totalLine(own.filter((r) => r.status === "paid")),
          pending: totalLine(own.filter((r) => r.status === "pending")),
        };
      }),
    [members, rows],
  );

  async function submit() {
    if (!form.memberId) {
      return toast(noTeam ? "Add a teammate first — payments belong to a person." : "Pick the teammate first.", "error");
    }
    if (!form.amount.trim()) return toast("Enter the amount.", "error");
    setBusy(true);
    const res = await fetch("/api/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        memberId: form.memberId,
        amount: form.amount.trim(),
        taskId: form.taskId || null,
        status: form.status,
        paidAt: form.status === "paid" ? form.paidAt : null,
        note: form.note.trim(),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      payment?: PaymentItem;
      error?: string;
      delivered?: boolean;
    };
    setBusy(false);
    if (!res.ok || !data.payment)
      return toast(data.error || "Could not save the payment.", "error");
    const member = members.find((m) => m.id === form.memberId);
    const task = tasks.find((t) => t.id === form.taskId);
    setRows((prev) => [
      {
        ...data.payment!,
        memberName: member?.name ?? null,
        taskTitle: task?.title ?? null,
        createdAt: new Date(data.payment!.createdAt).toISOString(),
      },
      ...prev,
    ]);
    setAdding(false);
    setForm({ ...form, amount: "", note: "", taskId: 0 });
    if (data.delivered === false) toast(data.error || "Saved, but the receipt was not sent — WhatsApp is not connected.", "error");
    else toast(form.status === "paid" ? "Payment saved and receipt sent" : "Payment saved");
  }

  async function setStatus(row: PaymentItem, status: "paid" | "pending") {
    const res = await fetch(`/api/payments/${row.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        paidAt: status === "paid" ? (row.paidAt ?? today) : null,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      payment?: PaymentItem;
      error?: string;
      delivered?: boolean;
    };
    if (!res.ok || !data.payment)
      return toast(data.error || "Could not update it.", "error");
    setRows((prev) =>
      prev.map((r) =>
        r.id === row.id
          ? { ...r, status: data.payment!.status, paidAt: data.payment!.paidAt }
          : r,
      ),
    );
    if (status === "paid" && data.delivered === false)
      toast(data.error || "Marked paid, but the receipt was not sent — WhatsApp is not connected.", "error");
    else toast(status === "paid" ? "Marked as paid and receipt sent" : "Moved back to pending");
  }

  /** Hand a removed teammate's payment to someone still on the team. */
  async function reassign(row: PaymentItem, memberId: number) {
    const res = await fetch(`/api/payments/${row.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId }),
    });
    const data = (await res.json().catch(() => ({}))) as { payment?: PaymentItem; error?: string };
    if (!res.ok || !data.payment) return toast(data.error || "Could not give that payment to a teammate.", "error");
    const member = members.find((m) => m.id === memberId);
    setRows((prev) =>
      prev.map((r) =>
        r.id === row.id
          ? { ...r, memberId, memberName: member?.name ?? r.memberName, memberAvatar: member?.avatar ?? r.memberAvatar }
          : r,
      ),
    );
    toast(`Payment given to ${member?.name ?? "teammate"}`);
  }

  async function remove(row: PaymentItem) {
    const res = await fetch(`/api/payments/${row.id}`, { method: "DELETE" });
    if (!res.ok) return toast("Could not delete it.", "error");
    setRows((prev) => prev.filter((r) => r.id !== row.id));
    toast("Deleted", "info");
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Paid out
          </p>
          <p className="mt-1 text-2xl font-semibold text-emerald-600">{paidTotal}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Still owed
          </p>
          <p className="mt-1 text-2xl font-semibold text-amber-600">{pendingTotal}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Entries
          </p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">
            {rows.length}
          </p>
        </Card>
      </div>

      {rows.length > 0 && (
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Per person</h2>
            <p className="text-[11px] text-slate-400">Paid / still owed</p>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {rows.some((r) => r.memberId === null) && (
              <button
                type="button"
                onClick={() => setFilter(filter === "former" ? "all" : "former")}
                className={cn(
                  "flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition",
                  filter === "former" ? "border-brand-200 bg-brand-50/70" : "border-slate-200 hover:border-slate-300",
                )}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500 ring-1 ring-slate-200">
                  <UserRound className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-slate-800">Former teammates</span>
                  <span className="block text-[11px] text-slate-500">
                    {rows.filter((r) => r.memberId === null).length}{" "}
                    {rows.filter((r) => r.memberId === null).length === 1 ? "payment" : "payments"} · give to a teammate
                  </span>
                </span>
              </button>
            )}
            {memberTotals.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setFilter(filter === m.id ? "all" : m.id)}
                className={cn(
                  "flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition",
                  filter === m.id ? "border-brand-200 bg-brand-50/70" : "border-slate-200 hover:border-slate-300",
                )}
              >
                <Avatar name={m.name} size="sm" src={m.avatar} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-slate-800">{m.name}</span>
                  <span className="block text-[11px] text-slate-500">
                    <span className="text-emerald-600">{m.paid || "—"}</span>
                    <span className="text-slate-300"> / </span>
                    <span className={m.pending ? "text-amber-600" : ""}>{m.pending || "—"}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-40 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search payments"
            className={cn(inputCls, "pl-9")}
          />
        </div>
        <select
          value={filter}
          onChange={(event) =>
            setFilter(
              event.target.value === "all" || event.target.value === "former"
                ? event.target.value
                : Number(event.target.value),
            )
          }
          className={cn(inputCls, "max-w-44")}
        >
          <option value="all">Everyone</option>
          {rows.some((r) => r.memberId === null) && <option value="former">Former teammates</option>}
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <button
          onClick={() => (noTeam ? toast("Add a teammate first — payments belong to a person.", "info") : setAdding(!adding))}
          className={btn.primary}
        >
          <Plus className="size-4" /> {adding ? "Close" : "Record payment"}
        </button>
      </div>

      {adding && noTeam && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="text-sm font-semibold text-slate-900">No teammates yet</p>
            <p className="mt-0.5 text-xs text-slate-500">
              A payment is always tied to a person. Add your first teammate and come back — it takes a minute.
            </p>
          </div>
          <Link href="/team" className={btn.primary}>
            <Users className="size-4" /> Add a teammate
          </Link>
        </Card>
      )}

      {adding && !noTeam && (
        <Card className="space-y-3 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Teammate</span>
              <select
                value={form.memberId}
                onChange={(event) =>
                  setForm({
                    ...form,
                    memberId: Number(event.target.value),
                    taskId: 0,
                  })
                }
                className={inputCls}
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Amount</span>
              <input
                value={form.amount}
                onChange={(event) =>
                  setForm({ ...form, amount: event.target.value })
                }
                placeholder="12,000 or $250"
                className={inputCls}
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">
                For which task (optional)
              </span>
              <select
                value={form.taskId}
                onChange={(event) =>
                  setForm({ ...form, taskId: Number(event.target.value) })
                }
                className={inputCls}
              >
                <option value={0}>Not tied to a task</option>
                {memberTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Status</span>
              <select
                value={form.status}
                onChange={(event) =>
                  setForm({ ...form, status: event.target.value })
                }
                className={inputCls}
              >
                <option value="paid">Paid</option>
                <option value="pending">Pending</option>
              </select>
            </label>
            {form.status === "paid" && (
              <label className="space-y-1 text-sm">
                <span className="font-medium text-slate-700">Paid on</span>
                <input
                  type="date"
                  value={form.paidAt}
                  onChange={(event) =>
                    setForm({ ...form, paidAt: event.target.value })
                  }
                  className={inputCls}
                />
              </label>
            )}
            <label className="space-y-1 text-sm sm:col-span-2">
              <span className="font-medium text-slate-700">
                Note (optional)
              </span>
              <input
                value={form.note}
                onChange={(event) =>
                  setForm({ ...form, note: event.target.value })
                }
                placeholder="Advance for the campaign shoot"
                className={inputCls}
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setAdding(false)} className={btn.secondary}>
              Cancel
            </button>
            <button
              onClick={() => void submit()}
              disabled={busy}
              className={btn.primary}
            >
              <Banknote className="size-4" /> {busy ? "Saving" : "Save payment"}
            </button>
          </div>
        </Card>
      )}

      {visible.length === 0 ? (
        <EmptyState
          icon={<Banknote />}
          title={
            rows.length === 0
              ? "No payments recorded yet"
              : "Nothing matches that search"
          }
          description={
            rows.length === 0
              ? "Record what each teammate is paid, tie it to the task, and it shows up in their own portal straight away."
              : "Try a different name or amount."
          }
        />
      ) : (
        <div className="space-y-2">
          {visible.map((row) => (
            <Card
              key={row.id}
              className="flex flex-wrap items-center gap-3 p-3"
            >
              <Avatar name={row.memberName ?? "Teammate"} size="sm" src={row.memberAvatar} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-slate-900">
                    {row.memberName ?? "Former teammate"}
                  </p>
                  <Pill
                    className={
                      row.status === "paid"
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-700"
                    }
                  >
                    {row.status === "paid" ? "Paid" : "Pending"}
                  </Pill>
                  <span className="text-sm font-semibold text-slate-700">
                    {row.amount}
                  </span>
                </div>
                <p className="truncate text-xs text-slate-500">
                  {row.taskTitle ?? "Not tied to a task"}
                  {row.note ? ` · ${row.note}` : ""}
                </p>
                <p className="text-xs text-slate-400">
                  {row.paidAt
                    ? `Paid ${dayLabel(`${row.paidAt}T00:00:00`)}`
                    : `Logged ${dayLabel(row.createdAt)}`}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {row.memberId === null && members.length > 0 && (
                  <select
                    value=""
                    onChange={(event) => {
                      const to = Number(event.target.value);
                      if (to) void reassign(row, to);
                    }}
                    className={cn(inputCls, "h-8 w-36 px-2 text-xs")}
                    title="Give this payment to a teammate"
                    aria-label="Give this payment to a teammate"
                  >
                    <option value="">Give to…</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  onClick={() =>
                    void setStatus(
                      row,
                      row.status === "paid" ? "pending" : "paid",
                    )
                  }
                  className={cn(btn.secondary, "h-8 px-2 text-xs")}
                  title={
                    row.status === "paid" ? "Mark as pending" : "Mark as paid"
                  }
                >
                  {row.status === "paid" ? (
                    <Clock className="size-3.5" />
                  ) : (
                    <Check className="size-3.5" />
                  )}
                  {row.status === "paid" ? "Unpay" : "Mark paid"}
                </button>
                <button
                  onClick={() => void remove(row)}
                  className="grid size-8 place-items-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  title="Delete"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
