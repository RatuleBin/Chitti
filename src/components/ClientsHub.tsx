"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Briefcase,
  CheckCircle2,
  CreditCard,
  ListPlus,
  Loader2,
  Mail,
  MessageSquareText,
  Pencil,
  Phone,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Avatar, Card, PageHeader, Pill, btn, inputCls } from "./ui";
import { cn, timeAgo } from "@/lib/utils";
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
  invoiceAmount: string;
  invoiceStatus: string;
  invoiceDueDate: string;
  nextMilestone: string;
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
  invoiceAmount: "",
  invoiceStatus: "none",
  invoiceDueDate: "",
  nextMilestone: "",
  notes: "",
  autoReply: true,
  active: true,
};

const STATUS_BADGE: Record<string, string> = {
  lead: "bg-amber-50 text-amber-700 ring-amber-200",
  onboarding: "bg-violet-50 text-violet-700 ring-violet-200",
  active: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  retainer: "bg-sky-50 text-sky-700 ring-sky-200",
  completed: "bg-slate-100 text-slate-700 ring-slate-200",
  paused: "bg-slate-50 text-slate-400 ring-slate-200",
};

const INVOICE_BADGE: Record<string, string> = {
  none: "bg-slate-100 text-slate-500 ring-slate-200",
  draft: "bg-slate-100 text-slate-600 ring-slate-200",
  pending: "bg-amber-50 text-amber-700 ring-amber-200",
  paid: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  overdue: "bg-rose-50 text-rose-700 ring-rose-200",
};

export default function ClientsHub({
  initialClients,
  members,
  assistantName,
  ownerName,
}: {
  initialClients: ClientWithTasks[];
  members: TeamOption[];
  assistantName: string;
  ownerName: string;
}) {
  const router = useRouter();
  const [clients, setClients] = useState<ClientWithTasks[]>(initialClients);
  const [editing, setEditing] = useState<ClientDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "billing">("all");

  const [quickMessageClient, setQuickMessageClient] = useState<ClientWithTasks | null>(null);
  const [quickMessageDraft, setQuickMessageDraft] = useState("");
  const [deliverableClient, setDeliverableClient] = useState<ClientWithTasks | null>(null);
  const [deliverableTitle, setDeliverableTitle] = useState("");
  const [deliverableAssignee, setDeliverableAssignee] = useState<string>(members[0]?.id ? String(members[0].id) : "");

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 5000);
  };

  function openCreate() {
    setError(null);
    setEditing({ ...EMPTY_DRAFT });
  }

  function openEdit(c: ClientWithTasks) {
    setError(null);
    setEditing({
      id: c.id,
      name: c.name,
      company: c.company,
      phone: c.phone,
      email: c.email,
      project: c.project,
      status: c.status,
      retainerAmount: c.retainerAmount,
      invoiceAmount: c.invoiceAmount,
      invoiceStatus: c.invoiceStatus,
      invoiceDueDate: c.invoiceDueDate ?? "",
      nextMilestone: c.nextMilestone,
      notes: c.notes,
      autoReply: c.autoReply,
      active: c.active,
    });
  }

  async function saveClient(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(editing.id ? `/api/clients/${editing.id}` : "/api/clients", {
        method: editing.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save client");
      if (data.clients) setClients(data.clients);
      setEditing(null);
      showToast(editing.id ? "Client profile updated." : `Added ${editing.name} to ${assistantName} Client Partner.`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save client");
    } finally {
      setSaving(false);
    }
  }

  async function removeClient(c: ClientWithTasks) {
    if (!window.confirm(`Remove ${c.name} from Clients?`)) return;
    const res = await fetch(`/api/clients/${c.id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.clients) {
      setClients(data.clients);
      showToast(`Removed ${c.name}.`);
      router.refresh();
    }
  }

  async function addSampleClients() {
    setDemoBusy(true);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "demo" }),
      });
      const data = await res.json();
      if (res.ok && data.clients) {
        setClients(data.clients);
        showToast("Sample clients added.");
        router.refresh();
      }
    } finally {
      setDemoBusy(false);
    }
  }

  async function sendProgressUpdate(c: ClientWithTasks) {
    const key = `update-${c.id}`;
    setBusyKey(key);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_update", clientId: c.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send update");
      if (data.clients) setClients(data.clients);
      showToast(`Sent executive progress update to ${c.name}: "${data.text}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not send update");
    } finally {
      setBusyKey(null);
    }
  }

  async function sendPaymentNudge(c: ClientWithTasks) {
    const key = `pay-${c.id}`;
    setBusyKey(key);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "payment_reminder", clientId: c.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send invoice reminder");
      if (data.clients) setClients(data.clients);
      showToast(`Sent polite payment followup to ${c.name}: "${data.text}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not send payment reminder");
    } finally {
      setBusyKey(null);
    }
  }

  async function sendDirectClientMessage(e: FormEvent) {
    e.preventDefault();
    if (!quickMessageClient || !quickMessageDraft.trim()) return;
    setBusyKey(`msg-${quickMessageClient.id}`);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "message",
          clientId: quickMessageClient.id,
          text: quickMessageDraft,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send message");
      if (data.clients) setClients(data.clients);
      const targetName = quickMessageClient.name;
      setQuickMessageClient(null);
      setQuickMessageDraft("");
      showToast(`Polished and sent to ${targetName}: "${data.text}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not send message");
    } finally {
      setBusyKey(null);
    }
  }

  async function createClientDeliverable(e: FormEvent) {
    e.preventDefault();
    if (!deliverableClient || !deliverableTitle.trim()) return;
    setBusyKey(`task-${deliverableClient.id}`);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_deliverable",
          clientId: deliverableClient.id,
          title: deliverableTitle,
          assigneeId: deliverableAssignee ? Number(deliverableAssignee) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create deliverable");
      if (data.clients) setClients(data.clients);
      const targetName = deliverableClient.name;
      setDeliverableClient(null);
      setDeliverableTitle("");
      showToast(`Assigned new deliverable for ${targetName} and notified your team.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not create deliverable");
    } finally {
      setBusyKey(null);
    }
  }

  const activeCount = clients.filter((c) => c.active).length;
  const openDeliverables = clients.reduce((sum, c) => sum + c.openTasks.length, 0);
  const pendingInvoices = clients.filter((c) => c.invoiceStatus === "pending" || c.invoiceStatus === "overdue").length;
  const autoReplyCount = clients.filter((c) => c.active && c.autoReply).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Executive Client Operations"
        title="Clients & Account Partner"
        description={`${assistantName} works with your clients right alongside ${ownerName || "you"}, answering status questions, turning client feedback into team tasks, sending progress updates, and following up politely on invoices.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/messages?f=clients" className={btn.secondary}>
              <MessageSquareText /> Client chats
            </Link>
            <button onClick={openCreate} className={btn.primary}>
              <Plus /> Add client
            </button>
          </div>
        }
      />

      {toast && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 shadow-xs">
          {toast}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="relative overflow-hidden p-5">
          <div className="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-slate-700 to-slate-900" />
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-400">Active clients</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{activeCount}</p>
          <p className="mt-1 text-xs text-slate-500">Managed directly by {assistantName}</p>
        </Card>
        <Card className="relative overflow-hidden p-5">
          <div className="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-emerald-500 to-teal-500" />
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-400">Auto client partner</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-emerald-600">{autoReplyCount}</p>
          <p className="mt-1 text-xs text-slate-500">24/7 warm executive client responses</p>
        </Card>
        <Card className="relative overflow-hidden p-5">
          <div className="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-sky-500 to-indigo-500" />
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-400">Open deliverables</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-sky-600">{openDeliverables}</p>
          <p className="mt-1 text-xs text-slate-500">Synced with your team&apos;s task board</p>
        </Card>
        <Card className="relative overflow-hidden p-5">
          <div className="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-amber-500 to-orange-500" />
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-400">Open or overdue invoices</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-amber-600">{pendingInvoices}</p>
          <p className="mt-1 text-xs text-slate-500">One click polite payment followups</p>
        </Card>
      </div>

      {clients.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/85 p-3 shadow-2xs backdrop-blur-xs">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search clients by brand, project, email, or phone..."
              className="h-9 w-full rounded-xl border border-slate-200/80 bg-slate-50/70 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:bg-white"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {[
              { key: "all" as const, label: `All (${clients.length})` },
              { key: "active" as const, label: `Active (${activeCount})` },
              { key: "billing" as const, label: `Open billing (${pendingInvoices})` },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={cn(
                  "rounded-xl px-3 py-1.5 text-xs font-medium transition",
                  statusFilter === tab.key
                    ? "bg-slate-900 text-white shadow-2xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/70",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {clients.length === 0 ? (
        <Card className="p-10 text-center">
          <Briefcase className="mx-auto size-10 text-slate-300" />
          <p className="mt-3 font-semibold text-slate-800">No clients added yet</p>
          <p className="mx-auto mt-1 max-w-lg text-sm text-slate-500">
            Add your clients so {assistantName} can handle their WhatsApp inquiries, share executive progress updates, convert their revision requests into team tasks, and follow up gently on invoices just like you would.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button onClick={openCreate} className={btn.primary}>
              <Plus /> Add your first client
            </button>
            <button onClick={addSampleClients} disabled={demoBusy} className={btn.secondary}>
              {demoBusy ? <Loader2 className="animate-spin" /> : <Sparkles />} Load sample clients
            </button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {clients
            .filter((c) => {
              if (statusFilter === "active" && !c.active) return false;
              if (statusFilter === "billing" && c.invoiceStatus !== "pending" && c.invoiceStatus !== "overdue") return false;
              const q = search.trim().toLowerCase();
              if (!q) return true;
              return (
                c.name.toLowerCase().includes(q) ||
                c.company.toLowerCase().includes(q) ||
                c.project.toLowerCase().includes(q) ||
                c.email.toLowerCase().includes(q) ||
                c.phone.toLowerCase().includes(q)
              );
            })
            .map((c) => (
            <Card key={c.id} className={cn("flex flex-col p-5", !c.active && "opacity-60")}>
              <div className="flex items-start gap-3">
                <Avatar name={c.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold text-slate-900">{c.name}</span>
                    <Pill className={STATUS_BADGE[c.status] ?? STATUS_BADGE.active}>{c.status}</Pill>
                    {c.autoReply && c.active && (
                      <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">
                        <CheckCircle2 className="size-3" /> {assistantName} active
                      </Pill>
                    )}
                  </div>
                  {c.company && <p className="truncate text-sm text-slate-600">{c.company}</p>}
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                    {c.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="size-3" /> +{c.phone}
                      </span>
                    )}
                    {c.email && (
                      <span className="inline-flex items-center gap-1">
                        <Mail className="size-3" /> {c.email}
                      </span>
                    )}
                    {c.lastContactAt && <span>Last contact {timeAgo(c.lastContactAt)}</span>}
                  </div>
                </div>
              </div>

              <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-3.5 text-sm">
                <div>
                  <span className="text-xs font-medium uppercase tracking-wide text-slate-400">Project</span>
                  <p className="font-medium text-slate-800">{c.project || "General client retainer"}</p>
                </div>
                {c.nextMilestone && (
                  <div>
                    <span className="text-xs font-medium uppercase tracking-wide text-slate-400">Next milestone</span>
                    <p className="text-slate-700">{c.nextMilestone}</p>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-slate-500">
                    Retainer: <b className="text-slate-700">{c.retainerAmount || "Custom"}</b>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    Billing:
                    <Pill className={INVOICE_BADGE[c.invoiceStatus] ?? INVOICE_BADGE.none}>
                      {c.invoiceStatus === "none"
                        ? "No open invoice"
                        : `${c.invoiceStatus}${c.invoiceAmount ? ` · ${c.invoiceAmount}` : ""}${
                            c.invoiceDueDate ? ` · due ${c.invoiceDueDate}` : ""
                          }`}
                    </Pill>
                  </span>
                </div>
              </div>

              <div className="mt-3">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>
                    Active deliverables ({c.openTasks.length}) · Completed ({c.completedTasksCount})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDeliverableClient(c);
                      setDeliverableTitle("");
                    }}
                    className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                  >
                    <ListPlus className="size-3.5" /> Add deliverable
                  </button>
                </div>
                {c.openTasks.length > 0 && (
                  <ul className="mt-2 space-y-1.5">
                    {c.openTasks.slice(0, 3).map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-white px-2.5 py-1.5 text-xs">
                        <span className="truncate text-slate-700">{t.title}</span>
                        <span className="shrink-0 text-slate-400">{t.assigneeName || "Unassigned"}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  disabled={busyKey === `update-${c.id}`}
                  onClick={() => void sendProgressUpdate(c)}
                  className={cn(btn.primary, "py-1.5 text-xs")}
                >
                  {busyKey === `update-${c.id}` ? <Loader2 className="animate-spin" /> : <Send />} Send progress update
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickMessageClient(c);
                    setQuickMessageDraft("");
                  }}
                  className={cn(btn.secondary, "py-1.5 text-xs")}
                >
                  <Sparkles className="text-emerald-600" /> Message client
                </button>
                {(c.invoiceStatus === "pending" || c.invoiceStatus === "overdue" || Boolean(c.invoiceAmount)) && (
                  <button
                    type="button"
                    disabled={busyKey === `pay-${c.id}`}
                    onClick={() => void sendPaymentNudge(c)}
                    className={cn(btn.secondary, "py-1.5 text-xs")}
                  >
                    {busyKey === `pay-${c.id}` ? <Loader2 className="animate-spin" /> : <CreditCard />} Invoice followup
                  </button>
                )}
                <div className="ml-auto flex items-center gap-1">
                  <button type="button" onClick={() => openEdit(c)} className={btn.ghost} title="Edit client">
                    <Pencil />
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeClient(c)}
                    className={cn(btn.ghost, "text-rose-600 hover:bg-rose-50")}
                    title="Delete client"
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {quickMessageClient && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => setQuickMessageClient(null)}
        >
          <form
            onSubmit={sendDirectClientMessage}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-slate-900">Message {quickMessageClient.name}</h2>
              <button type="button" onClick={() => setQuickMessageClient(null)} className={cn(btn.ghost, "px-2")}>
                <X />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Type rough notes or shorthand. {assistantName} will polish grammar and tone into warm executive prose before sending.
            </p>
            <textarea
              rows={4}
              value={quickMessageDraft}
              onChange={(e) => setQuickMessageDraft(e.target.value)}
              placeholder="e.g. tell them we finished homepage concept and will share preview link tomorrow 3pm"
              className={cn(inputCls, "mt-3")}
              required
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setQuickMessageClient(null)} className={btn.secondary}>
                Cancel
              </button>
              <button type="submit" disabled={Boolean(busyKey)} className={btn.primary}>
                {busyKey ? <Loader2 className="animate-spin" /> : <Send />} Polish & send
              </button>
            </div>
          </form>
        </div>
      )}

      {deliverableClient && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => setDeliverableClient(null)}
        >
          <form
            onSubmit={createClientDeliverable}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-slate-900">Add deliverable for {deliverableClient.name}</h2>
              <button type="button" onClick={() => setDeliverableClient(null)} className={cn(btn.ghost, "px-2")}>
                <X />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-600">Deliverable title</label>
                <input
                  value={deliverableTitle}
                  onChange={(e) => setDeliverableTitle(e.target.value)}
                  placeholder="e.g. Finalize mobile hero section and booking CTA"
                  className={cn(inputCls, "mt-1")}
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Assign to team member</label>
                <select
                  value={deliverableAssignee}
                  onChange={(e) => setDeliverableAssignee(e.target.value)}
                  className={cn(inputCls, "mt-1")}
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.role ? `(${m.role})` : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setDeliverableClient(null)} className={btn.secondary}>
                Cancel
              </button>
              <button type="submit" disabled={Boolean(busyKey)} className={btn.primary}>
                {busyKey ? <Loader2 className="animate-spin" /> : <Plus />} Assign deliverable
              </button>
            </div>
          </form>
        </div>
      )}

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => !saving && setEditing(null)}
        >
          <form
            onSubmit={saveClient}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <h2 className="font-semibold text-slate-900">{editing.id ? "Edit client" : "Add client"}</h2>
              <button type="button" onClick={() => setEditing(null)} className={cn(btn.ghost, "px-2")}>
                <X />
              </button>
            </div>
            <div className="grid gap-4 p-6 sm:grid-cols-2">
              {error && <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 sm:col-span-2">{error}</div>}
              <div>
                <label className="text-xs font-medium text-slate-600">Client contact name *</label>
                <input
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g. Sarah Ahmed"
                  className={cn(inputCls, "mt-1")}
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Company / Brand</label>
                <input
                  value={editing.company}
                  onChange={(e) => setEditing({ ...editing, company: e.target.value })}
                  placeholder="e.g. Black Star Beauty"
                  className={cn(inputCls, "mt-1")}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">WhatsApp phone (optional)</label>
                <input
                  value={editing.phone}
                  onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                  placeholder="e.g. +8801712345678"
                  className={cn(inputCls, "mt-1")}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Email (optional)</label>
                <input
                  type="email"
                  value={editing.email}
                  onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                  placeholder="client@company.com"
                  className={cn(inputCls, "mt-1")}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-600">Project / Scope</label>
                <input
                  value={editing.project}
                  onChange={(e) => setEditing({ ...editing, project: e.target.value })}
                  placeholder="e.g. Brand Website Concept & Shopify Conversion Funnel"
                  className={cn(inputCls, "mt-1")}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Engagement status</label>
                <select
                  value={editing.status}
                  onChange={(e) => setEditing({ ...editing, status: e.target.value })}
                  className={cn(inputCls, "mt-1")}
                >
                  <option value="lead">Lead</option>
                  <option value="onboarding">Onboarding</option>
                  <option value="active">Active project</option>
                  <option value="retainer">Monthly retainer</option>
                  <option value="completed">Completed</option>
                  <option value="paused">Paused</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Retainer / Project value</label>
                <input
                  value={editing.retainerAmount}
                  onChange={(e) => setEditing({ ...editing, retainerAmount: e.target.value })}
                  placeholder="e.g. $1,200 USD or $600/mo"
                  className={cn(inputCls, "mt-1")}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Invoice status</label>
                <select
                  value={editing.invoiceStatus}
                  onChange={(e) => setEditing({ ...editing, invoiceStatus: e.target.value })}
                  className={cn(inputCls, "mt-1")}
                >
                  <option value="none">No open invoice</option>
                  <option value="draft">Draft</option>
                  <option value="pending">Pending payment</option>
                  <option value="overdue">Overdue</option>
                  <option value="paid">Paid</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Invoice amount & due date</label>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <input
                    value={editing.invoiceAmount}
                    onChange={(e) => setEditing({ ...editing, invoiceAmount: e.target.value })}
                    placeholder="$850 USD"
                    className={inputCls}
                  />
                  <input
                    value={editing.invoiceDueDate}
                    onChange={(e) => setEditing({ ...editing, invoiceDueDate: e.target.value })}
                    placeholder="Dec 10, 2026"
                    className={inputCls}
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-600">Next milestone</label>
                <input
                  value={editing.nextMilestone}
                  onChange={(e) => setEditing({ ...editing, nextMilestone: e.target.value })}
                  placeholder="e.g. Share interactive homepage prototype by Thursday"
                  className={cn(inputCls, "mt-1")}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-600">Standing instructions for {assistantName}</label>
                <textarea
                  rows={2}
                  value={editing.notes}
                  onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                  placeholder="e.g. Keep updates concise, always highlight conversion metrics, check with me before quoting extra pages."
                  className={cn(inputCls, "mt-1")}
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={editing.autoReply}
                  onChange={(e) => setEditing({ ...editing, autoReply: e.target.checked })}
                  className="size-4 accent-emerald-600"
                />
                Allow {assistantName} to reply directly to this client on WhatsApp with project updates & log revision tasks automatically
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4">
              <button type="button" onClick={() => setEditing(null)} className={btn.secondary}>
                Cancel
              </button>
              <button type="submit" disabled={saving} className={btn.primary}>
                {saving ? <Loader2 className="animate-spin" /> : null} Save client
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
