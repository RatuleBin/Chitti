"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  FolderKanban,
  ListChecks,
  Loader2,
  Mail,
  MessageSquareText,
  Pencil,
  Phone,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { Avatar, Card, EmptyState, PageHeader, Pill, btn, inputCls } from "./ui";
import { formatDay, parseDateish } from "@/lib/time";
import { toast } from "./Toast";
import { useDialogDismiss } from "./useDialogDismiss";
import { PRIORITY_STYLES, TASK_STATUS_LABEL, TASK_STATUS_STYLES, cn } from "@/lib/utils";
import type { ClientWithTasks } from "@/lib/clients";

type TeamOption = { id: number; name: string; role: string };

type ClientDraft = {
  id?: number;
  name: string;
  company: string;
  phone: string;
  email: string;
  project: string;
  status: string;
  retainerAmount: string;
  nextMilestone: string;
  invoiceStatus: string;
  invoiceAmount: string;
  invoiceDueDate: string;
  notes: string;
  autoReply: boolean;
  active: boolean;
};

const EMPTY_DRAFT: ClientDraft = {
  name: "",
  company: "",
  phone: "",
  email: "",
  project: "",
  status: "active",
  retainerAmount: "",
  nextMilestone: "",
  invoiceStatus: "none",
  invoiceAmount: "",
  invoiceDueDate: "",
  notes: "",
  autoReply: true,
  active: true,
};

const CLIENTS_STATUS_FILTERS = ["all", "lead", "onboarding", "active", "retainer", "paused", "completed"] as const;

const STATUS_BADGE: Record<string, string> = {
  lead: "bg-amber-50 text-amber-700 ring-amber-200",
  onboarding: "bg-violet-50 text-violet-700 ring-violet-200",
  active: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  retainer: "bg-sky-50 text-sky-700 ring-sky-200",
  completed: "bg-slate-100 text-slate-700 ring-slate-200",
  paused: "bg-slate-50 text-slate-400 ring-slate-200",
};

export default function ClientsHub({
  initialClients,
  members,
  assistantName,
  initialQuery = "",
  today,
  projectCounts = {},
}: {
  initialClients: ClientWithTasks[];
  members: TeamOption[];
  assistantName: string;
  ownerName: string;
  initialQuery?: string;
  today: string;
  projectCounts?: Record<string, { total: number; active: number }>;
}) {
  const router = useRouter();
  const [clients, setClients] = useState<ClientWithTasks[]>(initialClients);
  const [search, setSearch] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [riskOnly, setRiskOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"risk" | "name" | "newest">("risk");
  const [deliverableFor, setDeliverableFor] = useState<ClientWithTasks | null>(null);
  const [deliverable, setDeliverable] = useState({ title: "", assigneeId: "", dueDate: "", priority: "high" });
  const [editing, setEditing] = useState<ClientDraft | null>(null);
  const [messaging, setMessaging] = useState<{ client: ClientWithTasks; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useDialogDismiss(editing !== null, () => setEditing(null));
  useDialogDismiss(deliverableFor !== null, () => setDeliverableFor(null));
  useDialogDismiss(messaging !== null, () => setMessaging(null));

  function notify(msg: string) {
    toast(msg);
  }

  function notifyError(msg: string) {
    toast(msg, "error");
  }

  async function reload() {
    const res = await fetch("/api/clients", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { clients: ClientWithTasks[] };
      setClients(data.clients);
    }
    router.refresh();
  }

  const isAtRisk = (c: ClientWithTasks) =>
    c.invoiceStatus === "overdue" ||
    (c.invoiceStatus === "pending" && Boolean(c.invoiceDueDate) && (c.invoiceDueDate ?? "") < today);

  const filtered = clients
    .filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (riskOnly && !isAtRisk(c)) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q) ||
        c.project.toLowerCase().includes(q) ||
        c.phone.includes(q)
      );
    })
    .sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "newest") return b.id - a.id;
      const risk = Number(isAtRisk(b)) - Number(isAtRisk(a));
      if (risk !== 0) return risk;
      return b.openTasks.length - a.openTasks.length;
    });

  const statusCounts = CLIENTS_STATUS_FILTERS.map((s) => ({
    key: s,
    count: s === "all" ? clients.length : clients.filter((c) => c.status === s).length,
  }));
  const activeCount = clients.filter((c) => c.active && (c.status === "active" || c.status === "retainer")).length;
  const pipelineCount = clients.filter((c) => c.status === "lead" || c.status === "onboarding").length;
  const deliverables = clients.reduce((n, c) => n + c.openTasks.length, 0);
  const atRiskCount = clients.filter(isAtRisk).length;

  function openNew() {
    setEditing({ ...EMPTY_DRAFT });
  }

  function openEdit(c: ClientWithTasks) {
    setEditing({
      id: c.id,
      name: c.name,
      company: c.company,
      phone: c.phone,
      email: c.email,
      project: c.project,
      status: c.status,
      retainerAmount: c.retainerAmount,
      nextMilestone: c.nextMilestone,
      invoiceStatus: c.invoiceStatus,
      invoiceAmount: c.invoiceAmount,
      invoiceDueDate: parseDateish(c.invoiceDueDate) ?? "",
      notes: c.notes,
      autoReply: c.autoReply,
      active: c.active,
    });
  }

  async function saveClient(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      const res = await fetch(editing.id ? `/api/clients/${editing.id}` : "/api/clients", {
        method: editing.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not save client");
      setEditing(null);
      notify("Client saved");
      await reload();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function removeClient(c: ClientWithTasks) {
    if (!confirm(`Remove client ${c.name}?`)) return;
    const res = await fetch(`/api/clients/${c.id}`, { method: "DELETE" });
    if (!res.ok) {
      notifyError("Could not remove that client");
      return;
    }
    notify("Client removed");
    await reload();
  }

  async function runClientAction(client: ClientWithTasks, action: string, payload: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, clientId: client.id, ...payload }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; text?: string; clients?: ClientWithTasks[] };
      if (!res.ok) throw new Error(data.error || "Action failed");
      if (data.clients) setClients(data.clients);
      notify(`Sent to ${client.name}`);
      router.refresh();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  async function addDeliverable(e: FormEvent) {
    e.preventDefault();
    if (!deliverableFor || !deliverable.title.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_deliverable",
          clientId: deliverableFor.id,
          title: deliverable.title.trim(),
          assigneeId: deliverable.assigneeId ? Number(deliverable.assigneeId) : null,
          dueDate: deliverable.dueDate || null,
          priority: deliverable.priority,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; clients?: ClientWithTasks[] };
      if (!res.ok) throw new Error(data.error || "Could not add deliverable");
      if (data.clients) setClients(data.clients);
      setDeliverableFor(null);
      setDeliverable({ title: "", assigneeId: "", dueDate: "", priority: "high" });
      notify("Deliverable added");
      router.refresh();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Could not add deliverable");
    } finally {
      setBusy(false);
    }
  }

  async function sendClientMessage(e: FormEvent) {
    e.preventDefault();
    if (!messaging || !messaging.text.trim()) return;
    setBusy(true);
    try {
    const res = await fetch("/api/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "message", clientId: messaging.client.id, text: messaging.text }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; text?: string; message?: string };
      if (!res.ok) throw new Error(data.error || "Failed to send");
      setMessaging(null);
      notify(data.message || "Sent on WhatsApp");
      await reload();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Send failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Clients"
        description={`Keep track of your clients and message them through ${assistantName}`}
        actions={
          <button onClick={openNew} className={btn.primary}>
            <Plus /> Add Client
          </button>
        }
      />

      {clients.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "Active", value: activeCount, hint: "On retainer or active" },
              { label: "Pipeline", value: pipelineCount, hint: "Leads & onboarding" },
              { label: "Deliverables", value: deliverables, hint: "Open client tasks" },
              { label: "Invoices to chase", value: atRiskCount, hint: atRiskCount ? "Overdue or past due" : "Nothing overdue" },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className={cn(
                  "rounded-xl border px-3.5 py-2.5",
                  kpi.label === "Invoices to chase" && kpi.value > 0
                    ? "border-rose-200 bg-rose-50/60"
                    : "border-slate-200/80 bg-white",
                )}
              >
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{kpi.label}</p>
                <p
                  className={cn(
                    "mt-1 text-xl font-semibold leading-none",
                    kpi.label === "Invoices to chase" && kpi.value > 0 ? "text-rose-600" : "text-slate-900",
                  )}
                >
                  {kpi.value}
                </p>
                <p className="mt-1 text-[10px] text-slate-500">{kpi.hint}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {statusCounts.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setStatusFilter(s.key)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium capitalize transition",
                    statusFilter === s.key
                      ? "bg-slate-900 text-white"
                      : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900",
                    s.count === 0 && "opacity-40",
                  )}
                >
                  {s.key === "all" ? "All" : s.key}
                  <span className={cn("text-[10px]", statusFilter === s.key ? "text-white/70" : "text-slate-400")}>
                    {s.count}
                  </span>
                </button>
              ))}
              {atRiskCount > 0 && (
                <button
                  type="button"
                  onClick={() => setRiskOnly((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition",
                    riskOnly ? "bg-rose-600 text-white" : "bg-rose-50 text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100",
                  )}
                >
                  <AlertTriangle className="size-3" /> Needs chasing ({atRiskCount})
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-56 sm:flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search clients…"
                  aria-label="Search clients"
                  className={cn(inputCls, "h-8 py-1 pl-8 text-xs")}
                />
              </div>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "risk" | "name" | "newest")}
                className={cn(inputCls, "h-8 w-36 py-1 text-xs")}
                aria-label="Sort clients"
              >
                <option value="risk">Needs attention</option>
                <option value="name">Name A–Z</option>
                <option value="newest">Newest</option>
              </select>
            </div>
          </div>
        </>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="size-6" />}
          title="No clients found"
          description="Add your clients here to track projects and send quick WhatsApp updates."
          action={
            <button onClick={openNew} className={btn.primary}>
              <Plus /> Add Client
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((c) => (
            <Card key={c.id} className="flex flex-col justify-between p-5 transition hover:border-slate-300">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={c.name} size="lg" />
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold text-slate-900">{c.name}</h3>
                      <p className="truncate text-xs text-slate-500">{c.company || "Client"}</p>
                    </div>
                  </div>
                  <Pill className={STATUS_BADGE[c.status] ?? STATUS_BADGE.active}>{c.status}</Pill>
                </div>

                {c.project && <p className="mt-3 text-sm font-medium text-slate-700">{c.project}</p>}

                {c.nextMilestone && (
                  <p className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-500">
                    <CalendarDays className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                    <span className="line-clamp-2">Next: {c.nextMilestone}</span>
                  </p>
                )}

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {c.invoiceStatus !== "none" && (
                    <Pill
                      className={
                        c.invoiceStatus === "overdue"
                          ? "bg-rose-50 text-rose-700 ring-rose-200"
                          : c.invoiceStatus === "pending"
                            ? "bg-amber-50 text-amber-700 ring-amber-200"
                            : c.invoiceStatus === "paid"
                              ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                              : "bg-slate-100 text-slate-600 ring-slate-200"
                      }
                    >
                      <CircleDollarSign className="size-3" />
                      {c.invoiceStatus}
                      {c.invoiceAmount ? ` · ${c.invoiceAmount}` : ""}
                      {c.invoiceDueDate ? ` · ${formatDay(c.invoiceDueDate)}` : ""}
                    </Pill>
                  )}
                  {projectCounts[String(c.id)] && (
                    <Link
                      href={`/projects?client=${c.id}`}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700 ring-1 ring-inset ring-brand-200 transition hover:bg-brand-100"
                    >
                      <FolderKanban className="size-3" />
                      {projectCounts[String(c.id)].total} project{projectCounts[String(c.id)].total === 1 ? "" : "s"}
                    </Link>
                  )}
                  {c.openTasks.length > 0 && (
                    <Pill className="bg-sky-50 text-sky-700 ring-sky-200">
                      <ListChecks className="size-3" /> {c.openTasks.length} open
                    </Pill>
                  )}
                  {c.completedTasksCount > 0 && (
                    <Pill className="bg-slate-100 text-slate-600 ring-slate-200">
                      <CheckCircle2 className="size-3" /> {c.completedTasksCount} done
                    </Pill>
                  )}
                </div>

                {(() => {
                  const total = c.openTasks.length + c.completedTasksCount;
                  if (total === 0) return null;
                  const pct = Math.round((c.completedTasksCount / total) * 100);
                  return (
                    <div className="mt-3">
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                        <span>Project progress</span>
                        <span>
                          {c.completedTasksCount} of {total} · {pct}%
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={cn("h-full rounded-full transition-all", pct === 100 ? "bg-emerald-500" : "bg-sky-500")}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })()}

                {c.openTasks.length > 0 && (
                  <ul className="mt-2.5 space-y-1 rounded-xl bg-slate-50/80 px-2.5 py-2">
                    {c.openTasks.slice(0, 3).map((task) => (
                      <li key={task.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="line-clamp-1 text-slate-700">{task.title}</span>
                        <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset", TASK_STATUS_STYLES[task.status])}>
                          {TASK_STATUS_LABEL[task.status] ?? task.status}
                        </span>
                      </li>
                    ))}
                    {c.openTasks.length > 3 && (
                      <li className="text-[11px] text-slate-400">+{c.openTasks.length - 3} more</li>
                    )}
                  </ul>
                )}

                {c.phone && (
                  <div className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-500">
                    <Phone className="size-3.5 text-slate-400" /> +{c.phone}
                  </div>
                )}
                {c.email && (
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                    <Mail className="size-3.5 shrink-0 text-slate-400" />
                    <span className="truncate">{c.email}</span>
                  </div>
                )}
                {c.notes && <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-500">{c.notes}</p>}
              </div>

              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">{c.retainerAmount || "Active project"}</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        setDeliverableFor(c);
                        setDeliverable({ title: "", assigneeId: members[0] ? String(members[0].id) : "", dueDate: "", priority: "high" });
                      }}
                      title="Add a deliverable for this client"
                      className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <Plus className="size-4" />
                    </button>
                    <button
                      onClick={() => openEdit(c)}
                      title="Edit"
                      className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <Pencil className="size-4" />
                    </button>
                    <button
                      onClick={() => removeClient(c)}
                      title="Delete"
                      className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => void runClientAction(c, "send_update")}
                    disabled={busy}
                    title="Send a progress update built from this client's tasks and milestone"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />} Update
                  </button>
                  {(c.invoiceStatus === "pending" || c.invoiceStatus === "overdue") && (
                    <button
                      onClick={() => void runClientAction(c, "payment_reminder")}
                      disabled={busy}
                      title="Send a polite payment follow-up"
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-700 ring-1 ring-amber-200 transition hover:bg-amber-100 disabled:opacity-50"
                    >
                      <CircleDollarSign className="size-3.5" /> Nudge
                    </button>
                  )}
                  {c.phone && (
                    <button
                      onClick={() => setMessaging({ client: c, text: "" })}
                      title="Write a WhatsApp message yourself"
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200 transition hover:bg-slate-50 hover:text-slate-900"
                    >
                      <MessageSquareText className="size-3.5" /> Message
                    </button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Simple Add/Edit Client Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => setEditing(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editing.id ? "Edit client" : "Add client"}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editing.id ? "Edit Client" : "Add Client"}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={saveClient} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Client Name</label>
                  <input
                    required
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    placeholder="Contact name"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Company</label>
                  <input
                    value={editing.company}
                    onChange={(e) => setEditing({ ...editing, company: e.target.value })}
                    placeholder="Company name"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">WhatsApp Number</label>
                  <input
                    value={editing.phone}
                    onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                    placeholder="+8801..."
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
                  <input
                    type="email"
                    value={editing.email}
                    onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                    placeholder="client@company.com"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Project</label>
                  <input
                    value={editing.project}
                    onChange={(e) => setEditing({ ...editing, project: e.target.value })}
                    placeholder="Website / App / SEO"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Monthly / Budget</label>
                  <input
                    value={editing.retainerAmount}
                    onChange={(e) => setEditing({ ...editing, retainerAmount: e.target.value })}
                    placeholder="$1,500/mo"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Status</label>
                  <select
                    value={editing.status}
                    onChange={(e) => setEditing({ ...editing, status: e.target.value })}
                    className={inputCls}
                  >
                    <option value="lead">Lead</option>
                    <option value="onboarding">Onboarding</option>
                    <option value="active">Active</option>
                    <option value="retainer">Retainer</option>
                    <option value="paused">Paused</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Next milestone</label>
                  <input
                    value={editing.nextMilestone}
                    onChange={(e) => setEditing({ ...editing, nextMilestone: e.target.value })}
                    placeholder="Homepage approval"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Invoice</label>
                  <select
                    value={editing.invoiceStatus}
                    onChange={(e) => setEditing({ ...editing, invoiceStatus: e.target.value })}
                    className={inputCls}
                  >
                    <option value="none">None</option>
                    <option value="draft">Draft</option>
                    <option value="pending">Pending</option>
                    <option value="paid">Paid</option>
                    <option value="overdue">Overdue</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Amount</label>
                  <input
                    value={editing.invoiceAmount}
                    onChange={(e) => setEditing({ ...editing, invoiceAmount: e.target.value })}
                    placeholder="$850 USD"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Due date</label>
                  <input
                    type="date"
                    value={editing.invoiceDueDate}
                    onChange={(e) => setEditing({ ...editing, invoiceDueDate: e.target.value })}
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Notes (optional)</label>
                <textarea
                  rows={2}
                  value={editing.notes}
                  onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                  placeholder="Key details about this client..."
                  className={inputCls}
                />
              </div>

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

      {/* Add deliverable modal */}
      {deliverableFor && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => setDeliverableFor(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="New deliverable"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">New deliverable</h2>
                <p className="mt-0.5 text-xs text-slate-500">For {deliverableFor.name} — shows up on Tasks</p>
              </div>
              <button
                type="button"
                onClick={() => setDeliverableFor(null)}
                className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={addDeliverable} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">What are you delivering?</label>
                <input
                  required
                  autoFocus
                  value={deliverable.title}
                  onChange={(e) => setDeliverable({ ...deliverable, title: e.target.value })}
                  placeholder="Pricing page design"
                  className={inputCls}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Assign to</label>
                  <select
                    value={deliverable.assigneeId}
                    onChange={(e) => setDeliverable({ ...deliverable, assigneeId: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Due date</label>
                  <input
                    type="date"
                    value={deliverable.dueDate}
                    onChange={(e) => setDeliverable({ ...deliverable, dueDate: e.target.value })}
                    className={inputCls}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Priority</label>
                <div className="flex flex-wrap gap-1.5">
                  {["low", "medium", "high", "urgent"].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setDeliverable({ ...deliverable, priority: p })}
                      className={cn(
                        "rounded-full px-3 py-1 text-xs font-medium capitalize transition ring-1 ring-inset",
                        deliverable.priority === p ? PRIORITY_STYLES[p] : "bg-white text-slate-500 ring-slate-200",
                      )}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setDeliverableFor(null)} className={btn.ghost}>
                  Cancel
                </button>
                <button type="submit" disabled={busy || !deliverable.title.trim()} className={btn.primary}>
                  {busy ? <Loader2 className="animate-spin" /> : <Plus />} Add deliverable
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick WhatsApp Message Modal */}
      {messaging && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => setMessaging(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Quick WhatsApp message"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Message {messaging.client.name}</h2>
              <button
                type="button"
                onClick={() => setMessaging(null)}
                className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={sendClientMessage} className="mt-4 space-y-3">
              <textarea
                rows={4}
                required
                autoFocus
                value={messaging.text}
                onChange={(e) => setMessaging({ ...messaging, text: e.target.value })}
                placeholder={`Write a WhatsApp message to ${messaging.client.name}...`}
                className={inputCls}
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setMessaging(null)} className={btn.ghost}>
                  Cancel
                </button>
                <button type="submit" disabled={busy || !messaging.text.trim()} className={btn.primary}>
                  {busy ? <Loader2 className="animate-spin" /> : <Send />} Send
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
