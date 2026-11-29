"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Briefcase,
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
import { cn } from "@/lib/utils";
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

export default function ClientsHub({
  initialClients,
  assistantName,
}: {
  initialClients: ClientWithTasks[];
  members: TeamOption[];
  assistantName: string;
  ownerName: string;
}) {
  const router = useRouter();
  const [clients, setClients] = useState<ClientWithTasks[]>(initialClients);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<ClientDraft | null>(null);
  const [messaging, setMessaging] = useState<{ client: ClientWithTasks; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  async function reload() {
    const res = await fetch("/api/clients", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { clients: ClientWithTasks[] };
      setClients(data.clients);
    }
    router.refresh();
  }

  const filtered = clients.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.company.toLowerCase().includes(q) ||
      c.project.toLowerCase().includes(q) ||
      c.phone.includes(q)
    );
  });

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
      notify(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function removeClient(c: ClientWithTasks) {
    if (!confirm(`Remove client ${c.name}?`)) return;
    await fetch(`/api/clients/${c.id}`, { method: "DELETE" });
    notify("Client removed");
    await reload();
  }

  async function sendClientMessage(e: FormEvent) {
    e.preventDefault();
    if (!messaging || !messaging.text.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/clients/${messaging.client.id}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_message", text: messaging.text }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) throw new Error(data.error || "Failed to send");
      setMessaging(null);
      notify(data.message || "Sent on WhatsApp");
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Send failed");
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
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search clients..."
            className={cn(inputCls, "py-2 pl-9")}
          />
        </div>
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

                {c.project && (
                  <p className="mt-3 text-sm font-medium text-slate-700">{c.project}</p>
                )}

                {c.notes && (
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500">{c.notes}</p>
                )}

                <div className="mt-3.5 space-y-1 text-xs text-slate-500">
                  {c.phone && (
                    <div className="flex items-center gap-1.5">
                      <Phone className="size-3.5 text-slate-400" /> +{c.phone}
                    </div>
                  )}
                  {c.email && (
                    <div className="flex items-center gap-1.5 truncate">
                      <Mail className="size-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{c.email}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
                <span className="text-xs font-semibold text-slate-700">
                  {c.retainerAmount || "Active Project"}
                </span>

                <div className="flex items-center gap-1">
                  {c.phone && (
                    <button
                      onClick={() => setMessaging({ client: c, text: "" })}
                      title="Message on WhatsApp"
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                    >
                      <MessageSquareText className="size-3.5" /> Message
                    </button>
                  )}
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
            </Card>
          ))}
        </div>
      )}

      {/* Simple Add/Edit Client Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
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

      {/* Quick WhatsApp Message Modal */}
      {messaging && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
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

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 animate-fade-in rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
