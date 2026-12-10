"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Briefcase,
  CheckCheck,
  CircleAlert,
  Inbox,
  Loader2,
  MessageSquarePlus,
  MessagesSquare,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  UserRound,
  Users,
  Video,
  X,
} from "lucide-react";
import { Avatar, Pill, WaText, btn, inputCls } from "./ui";
import { toast } from "./Toast";
import { useDialogDismiss } from "./useDialogDismiss";
import { DELIVERY_LABEL, cn, formatTime, timeAgo } from "@/lib/utils";

type Kind = "owner" | "member" | "client" | "contact";
type ThreadRow = {
  id: number;
  phone: string;
  name: string;
  avatar?: string;
  kind: Kind;
  memberId: number | null;
  clientId: number | null;
  unread: number;
  needsAttention: boolean;
  lastMessageAt: string;
  lastPreview: string | null;
};

type Msg = {
  id: number;
  direction: "in" | "out";
  kind: string;
  content: string;
  delivery: string | null;
  meta: { simulated?: boolean; error?: string; deliveryError?: string; type?: string; polished?: boolean } | null;
  createdAt: string;
  pending?: boolean;
};

type Filter = "all" | "attention" | "team" | "clients" | "contacts";
type Counts = { all: number; team: number; clients: number; contacts: number; attention: number };
type TeamOption = { id: number; name: string; phone: string; phone2?: string; role: string; avatar?: string };
type ClientOption = { id: number; name: string; phone: string; company: string; avatar?: string };

const FILTERS: { key: Filter; label: string; icon: typeof Inbox }[] = [
  { key: "all", label: "All", icon: Inbox },
  { key: "attention", label: "Needs reply", icon: CircleAlert },
  { key: "team", label: "Team", icon: Users },
  { key: "clients", label: "Clients", icon: Briefcase },
  { key: "contacts", label: "Others", icon: UserRound },
];

const KIND_BADGE: Record<Kind, { label: string; cls: string }> = {
  owner: { label: "Chitti", cls: "bg-violet-50 text-violet-700 ring-violet-200" },
  member: { label: "Team", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  client: { label: "Client", cls: "bg-sky-50 text-sky-700 ring-sky-200" },
  contact: { label: "Contact", cls: "bg-slate-100 text-slate-600 ring-slate-200" },
};

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(today) - startOf(d)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export default function MessagesInbox({
  initialId,
  initialFilter = "all",
  assistantName,
  team,
  clients,
  whatsapp,
}: {
  initialId: number | null;
  initialFilter?: Filter;
  assistantName: string;
  team: TeamOption[];
  clients: ClientOption[];
  whatsapp: { configured: boolean; linked: boolean };
}) {
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [list, setList] = useState<ThreadRow[] | null>(null);
  const [counts, setCounts] = useState<Counts>({ all: 0, team: 0, clients: 0, contacts: 0, attention: 0 });
  const [selectedId, setSelectedId] = useState<number | null>(initialId);
  const [thread, setThread] = useState<ThreadRow | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [compose, setCompose] = useState<null | { tab: "team" | "clients" | "number"; query: string; name: string; phone: string }>(null);
  const [syncing, setSyncing] = useState(false);
  const [health, setHealth] = useState<{
    configured: boolean;
    reachable: boolean;
    linked: boolean;
    webhookOk: boolean | null;
    webhookUrl: string | null;
    error: string | null;
    at: number | null;
    imported: number | null;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useDialogDismiss(compose !== null, () => setCompose(null));

  const loadList = useCallback(async () => {
    try {
      const res = await fetch(`/api/threads?filter=${filter}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { threads: ThreadRow[]; counts: Counts };
      setList(data.threads);
      setCounts(data.counts);
      if (!selectedId && data.threads.length > 0 && typeof window !== "undefined" && window.innerWidth >= 768) {
        setSelectedId(data.threads[0].id);
      }
    } catch {
      // offline or mid-deploy — the next poll recovers
    }
  }, [filter, selectedId]);

  const loadThread = useCallback(async (id: number) => {
    try {
      const res = await fetch(`/api/threads/${id}`, { cache: "no-store" });
      if (res.status === 404) {
        setSelectedId(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { thread: ThreadRow; messages: Msg[] };
      setThread(data.thread);
      setMsgs((prev) => {
        // keep a bubble the user just sent while the server catches up
        const pending = prev.filter((m) => m.pending);
        return [...data.messages, ...pending];
      });
    } catch {
      // ignore transient errors
    }
  }, []);

  /** Pull anything WhatsApp received while the webhook was down, so no reply is lost. */
  const syncErrorRef = useRef("");

  const syncInbox = useCallback(async (force = false) => {
    try {
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_inbox", force }),
      });
      const data = (await res.json().catch(() => ({}))) as { imported?: number; error?: string };
      syncErrorRef.current = !res.ok ? data.error ?? "" : "";
      return data.imported ?? 0;
    } catch {
      return 0;
    }
  }, []);

  const loadHealth = useCallback(async () => {
    try {
      const res = await fetch("/api/whatsapp", { cache: "no-store" });
      if (!res.ok) return;
      const d = (await res.json()) as {
        configured?: boolean;
        reachable?: boolean;
        state?: string;
        webhookOk?: boolean | null;
        webhook?: { url: string } | null;
        inboxSync?: { at: number; imported: number; error?: string } | null;
      };
      setHealth({
        configured: d.configured === true,
        reachable: d.reachable === true,
        linked: d.state === "open",
        webhookOk: typeof d.webhookOk === "boolean" ? d.webhookOk : null,
        webhookUrl: d.webhook?.url ?? null,
        error: d.inboxSync?.error ?? null,
        at: d.inboxSync?.at ?? null,
        imported: d.inboxSync?.imported ?? null,
      });
    } catch {
      // status is nice to have; never block the inbox on it
    }
  }, []);

  async function fixWebhook() {
    setBusy(true);
    try {
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "webhook", baseUrl: window.location.origin }),
      });
      const d = (await res.json()) as { ok?: boolean; error?: string };
      toast(d.ok ? "Webhook pointed at this app again" : d.error || "Couldn't fix the webhook", d.ok ? "success" : "error");
      await loadHealth();
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    if (syncing) return;
    setSyncing(true);
    syncErrorRef.current = "";
    try {
      const imported = await syncInbox(true);
      await loadList();
      if (selectedId) await loadThread(selectedId);
      toast(
        syncErrorRef.current
          ? `Couldn't reach WhatsApp: ${syncErrorRef.current}`
          : imported > 0
            ? `${imported} new message${imported === 1 ? "" : "s"} pulled in from WhatsApp`
            : "Inbox is up to date",
        syncErrorRef.current ? "error" : imported > 0 ? "success" : "info",
      );
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(loadHealth);
    const healthTimer = setInterval(loadHealth, 60_000);
    return () => clearInterval(healthTimer);
  }, [loadHealth]);

  useEffect(() => {
    void Promise.resolve().then(loadList);
    if (whatsapp.configured) {
      void Promise.resolve().then(async () => {
        const imported = await syncInbox();
        if (imported > 0) await loadList();
      });
    }
    const listTimer = setInterval(loadList, 6000);
    const syncTimer = whatsapp.configured
      ? setInterval(() => {
          void syncInbox().then(async (imported) => {
            if (imported > 0) await loadList();
          });
        }, 30_000)
      : undefined;
    return () => {
      clearInterval(listTimer);
      if (syncTimer) clearInterval(syncTimer);
    };
  }, [loadList, syncInbox, whatsapp.configured]);

  useEffect(() => {
    if (!selectedId) return;
    void Promise.resolve().then(() => loadThread(selectedId));
    const t = setInterval(() => loadThread(selectedId), 5000);
    return () => clearInterval(t);
  }, [selectedId, loadThread]);

  const lastId = msgs.length ? msgs[msgs.length - 1].id : 0;
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId, selectedId]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft, selectedId]);

  function select(id: number | null) {
    setSelectedId(id);
    setThread(null);
    setMsgs([]);
    setDraft("");
    window.history.replaceState(null, "", id ? `/messages?t=${id}` : "/messages");
  }

  async function deliver(text: string) {
    if (!thread) return;
    const optimistic: Msg = {
      id: -Date.now(),
      direction: "out",
      kind: "manual",
      content: text,
      delivery: "sending",
      meta: null,
      createdAt: new Date().toISOString(),
      pending: true,
    };
    setMsgs((prev) => [...prev, optimistic]);
    setDraft("");
    try {
      const res = await fetch(`/api/threads/${thread.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Message not delivered");
      await Promise.all([loadThread(thread.id), loadList()]);
    } catch (err) {
      setMsgs((prev) =>
        prev.map((m) => (m.id === optimistic.id ? { ...m, delivery: "failed", pending: false, meta: { error: err instanceof Error ? err.message : "Failed" } } : m)),
      );
      toast(err instanceof Error ? err.message : "Message not delivered", "error");
    }
  }

  async function send() {
    const text = draft.trim();
    if (!text || busy || !thread) return;
    setBusy(true);
    try {
      await deliver(text);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  async function retry(message: Msg) {
    if (!thread) return;
    setMsgs((prev) => prev.filter((m) => m.id !== message.id));
    setBusy(true);
    try {
      await deliver(message.content);
    } finally {
      setBusy(false);
    }
  }

  async function openConversation(body: { memberId?: number; clientId?: number; phone?: string; name?: string }) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; thread?: ThreadRow };
      if (!res.ok || !data.thread) throw new Error(data.error || "Could not open that conversation");
      const created = data.thread;
      setCompose(null);
      setFilter("all");
      await loadList();
      setSelectedId(created.id);
      setThread(created);
      window.history.replaceState(null, "", `/messages?t=${created.id}`);
      setTimeout(() => inputRef.current?.focus(), 250);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not open that conversation", "error");
    } finally {
      setBusy(false);
    }
  }

  function startNew(e: FormEvent) {
    e.preventDefault();
    if (!compose) return;
    if (compose.tab === "number") return void openConversation({ phone: compose.phone, name: compose.name });
    return;
  }

  async function removeConversation() {
    if (!thread) return;
    if (!confirm(`Delete the conversation with ${thread.name || `+${thread.phone}`}? The messages go too.`)) return;
    const res = await fetch(`/api/threads/${thread.id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      toast(data.error || "Could not delete that conversation", "error");
      return;
    }
    toast("Conversation deleted", "info");
    select(null);
    await loadList();
  }

  async function toggleAttention() {
    if (!thread) return;
    const next = !thread.needsAttention;
    const res = await fetch(`/api/threads/${thread.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ needsAttention: next }),
    });
    if (!res.ok) {
      toast("Could not update that chat", "error");
      return;
    }
    toast(next ? "Marked as needs reply" : "Marked as handled", next ? "info" : "success");
    await Promise.all([loadThread(thread.id), loadList()]);
  }

  const filteredList = useMemo(() => {
    if (!list) return null;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.phone.toLowerCase().includes(q) ||
        (t.lastPreview ?? "").toLowerCase().includes(q),
    );
  }, [list, searchQuery]);

  const composeQuery = compose?.query.trim().toLowerCase() ?? "";
  const teamMatches = team.filter(
    (m) =>
      !composeQuery ||
      m.name.toLowerCase().includes(composeQuery) ||
      m.phone.includes(composeQuery) ||
      (m.phone2 ?? "").includes(composeQuery),
  );
  const clientMatches = clients.filter(
    (c) => !composeQuery || c.name.toLowerCase().includes(composeQuery) || (c.company ?? "").toLowerCase().includes(composeQuery),
  );

  return (
    <div className="relative flex h-[calc(100dvh-9.5rem)] overflow-hidden rounded-xl border border-slate-200 bg-white lg:h-[calc(100dvh-6.5rem)]">
      {/* Conversation list */}
      <section className={cn("w-full shrink-0 flex-col border-r border-slate-200 md:flex md:w-80 xl:w-[22rem]", selectedId ? "hidden" : "flex")}>
        <div className="space-y-3 border-b border-slate-100 p-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-base font-semibold text-slate-900">WhatsApp</h1>
              <p className="text-[11px] text-slate-400">{counts.all} conversation{counts.all === 1 ? "" : "s"}</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void syncNow()}
                disabled={syncing || !whatsapp.configured}
                title={whatsapp.configured ? "Pull new messages from WhatsApp" : "Set up WhatsApp first"}
                aria-label="Sync with WhatsApp"
                className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw className={cn("size-4", syncing && "animate-spin")} />
              </button>
              <button
                type="button"
                onClick={() => setCompose({ tab: "team", query: "", name: "", phone: "" })}
                title="Message someone"
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-900 px-2.5 text-xs font-semibold text-white transition hover:bg-slate-700"
              >
                <Plus className="size-3.5" /> New
              </button>
            </div>
          </div>

          {health?.configured && health.reachable && health.linked && health.webhookOk === false && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed text-amber-900">
              <p className="font-semibold">Replies may not arrive on their own</p>
              <p className="mt-0.5 text-amber-800">
                WhatsApp is sending messages to{" "}
                {health.webhookUrl ? <span className="font-mono">{health.webhookUrl.replace(/\?.*$/, "")}</span> : "nowhere"}
                , not this app. Chitti retries this every hour — or use Sync now to pull them in.
              </p>
              <button
                type="button"
                onClick={() => void fixWebhook()}
                disabled={busy}
                className="mt-1.5 inline-flex h-6 items-center gap-1 rounded-md bg-amber-600 px-2 text-[11px] font-semibold text-white transition hover:bg-amber-700 disabled:opacity-60"
              >
                Point it here
              </button>
            </div>
          )}
          {health?.configured && health.webhookOk !== false && health.error && (
            <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
              Last pull failed: {health.error}
            </p>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search people, numbers, messages"
              aria-label="Search conversations"
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pr-8 pl-9 text-xs text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-brand-500 focus:bg-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="flex gap-1 overflow-x-auto pb-0.5 scrollbar-thin">
            {FILTERS.map((f) => {
              const c = counts[f.key];
              if (f.key === "attention" && c === 0) return null;
              return (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition",
                    filter === f.key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
                  )}
                >
                  <f.icon className="size-3.5" />
                  {f.label}
                  <span className={cn("rounded-full px-1.5 text-[10px]", filter === f.key ? "bg-white/20" : "bg-slate-100")}>{c}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto scrollbar-thin">
          {filteredList === null && (
            <div className="grid place-items-center p-10 text-slate-400">
              <Loader2 className="size-5 animate-spin" />
            </div>
          )}

          {filteredList?.length === 0 && (
            <div className="p-8 text-center">
              <MessagesSquare className="mx-auto size-8 text-slate-300" />
              <p className="mt-2.5 text-sm font-medium text-slate-700">No conversations yet</p>
              <p className="mt-1 text-xs text-slate-400">Message a teammate or client and it shows up here.</p>
              <button
                onClick={() => setCompose({ tab: "team", query: "", name: "", phone: "" })}
                className={cn(btn.primary, "mt-3")}
              >
                <MessageSquarePlus /> Start a conversation
              </button>
            </div>
          )}

          {filteredList?.map((t) => (
            <button
              key={t.id}
              onClick={() => select(t.id)}
              className={cn(
                "flex w-full items-start gap-3 px-3.5 py-3 text-left transition hover:bg-slate-50",
                selectedId === t.id && "bg-brand-50/60",
              )}
            >
              <Avatar name={t.name || t.phone || "?"} src={t.avatar} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className={cn("truncate text-sm text-slate-900", t.unread ? "font-semibold" : "font-medium")}>
                    {t.name || `+${t.phone}`}
                  </span>
                  <span className="shrink-0 text-[11px] text-slate-400">{timeAgo(t.lastMessageAt)}</span>
                </div>
                <p className={cn("mt-0.5 truncate text-xs", t.needsAttention ? "text-amber-700" : "text-slate-500")}>
                  {t.lastPreview || "No messages yet"}
                </p>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <Pill className={KIND_BADGE[t.kind]?.cls ?? KIND_BADGE.contact.cls}>{KIND_BADGE[t.kind]?.label ?? "Contact"}</Pill>
                  {t.needsAttention && <Pill className="bg-amber-50 text-amber-700 ring-amber-200">Needs reply</Pill>}
                  {t.unread > 0 && (
                    <span className="ml-auto rounded-full bg-emerald-600 px-1.5 text-[11px] font-semibold text-white">{t.unread}</span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Active conversation */}
      <section className={cn("min-w-0 flex-1 flex-col bg-slate-50/60 md:flex", selectedId ? "flex" : "hidden")}>
        {whatsapp.configured && !whatsapp.linked && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[11px] text-amber-800">
            <span className="flex items-center gap-1.5">
              <CircleAlert className="size-3.5" /> WhatsApp isn&apos;t linked, so messages stay in here until you scan the QR code.
            </span>
            <Link href="/connect" className="font-semibold underline underline-offset-2">
              Link it
            </Link>
          </div>
        )}
        {!whatsapp.configured && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100 px-4 py-2 text-[11px] text-slate-600">
            <span className="flex items-center gap-1.5">
              <CircleAlert className="size-3.5" /> WhatsApp isn&apos;t set up on this server — you can write here, but nothing is delivered.
            </span>
            <Link href="/connect" className="font-semibold text-brand-700 underline underline-offset-2">
              Set it up
            </Link>
          </div>
        )}

        {!selectedId && (
          <div className="grid flex-1 place-items-center p-8 text-center">
            <div>
              <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
                <MessagesSquare className="size-6" />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-800">Pick a conversation</p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Everything you send goes out on {assistantName}&apos;s WhatsApp number, straight to the person.
              </p>
              <button onClick={() => setCompose({ tab: "team", query: "", name: "", phone: "" })} className={cn(btn.secondary, "mt-3")}>
                <MessageSquarePlus /> New message
              </button>
            </div>
          </div>
        )}

        {selectedId && !thread && (
          <div className="grid flex-1 place-items-center text-slate-400">
            <Loader2 className="size-6 animate-spin" />
          </div>
        )}

        {thread && (
          <>
            <div className="flex items-center gap-2.5 border-b border-slate-200/80 bg-white px-3 py-2.5 sm:px-4">
              <button onClick={() => select(null)} className={cn(btn.ghost, "px-2 md:hidden")} aria-label="Back to conversations">
                <ArrowLeft />
              </button>
              <Avatar name={thread.name || thread.phone || "?"} size="sm" src={thread.avatar} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900">{thread.name || `+${thread.phone}`}</span>
                  <Pill className={KIND_BADGE[thread.kind]?.cls ?? KIND_BADGE.contact.cls}>
                    {KIND_BADGE[thread.kind]?.label ?? "Contact"}
                  </Pill>
                </div>
                <div className="flex items-center gap-2 truncate text-xs text-slate-400">
                  {thread.phone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="size-3" /> +{thread.phone}
                    </span>
                  )}
                  {thread.kind === "member" && thread.memberId && (
                    <Link href={`/team/${thread.memberId}`} className="font-medium text-brand-600 hover:text-brand-700">
                      View profile
                    </Link>
                  )}
                  {thread.kind === "client" && thread.clientId && (
                    <Link href={`/clients?client=${thread.clientId}`} className="font-medium text-brand-600 hover:text-brand-700">
                      Open client
                    </Link>
                  )}
                </div>
              </div>
              {thread.kind === "member" && thread.memberId && (
                <Link
                  href={`/call?member=${thread.memberId}`}
                  className="hidden items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 sm:inline-flex"
                >
                  <Video className="size-3.5" /> Call
                </Link>
              )}
              <button
                onClick={() => void toggleAttention()}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
                  thread.needsAttention
                    ? "bg-amber-100 text-amber-800 hover:bg-amber-200"
                    : "border border-slate-200 text-slate-600 hover:bg-slate-50",
                )}
                title={thread.needsAttention ? "Mark as handled" : "Flag this chat for a reply"}
              >
                <CheckCheck className="size-3.5" />
                <span className="hidden sm:inline">{thread.needsAttention ? "Handled" : "Done"}</span>
              </button>
              <button
                onClick={() => void removeConversation()}
                className="grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                title="Delete conversation"
                aria-label="Delete conversation"
              >
                <Trash2 className="size-4" />
              </button>
            </div>

            <div ref={scrollRef} className="flex-1 space-y-2 overflow-y-auto px-3 py-4 sm:px-5 scrollbar-thin">
              {msgs.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  No messages yet. Say hello to {thread.name || "them"} below.
                </div>
              ) : (
                msgs.map((m, i) => {
                  const out = m.direction === "out";
                  const prev = msgs[i - 1];
                  const newDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
                  // Automated messages (client updates, reminders) keep Chitti's colours;
                  // anything you typed yourself uses the dark bubble.
                  const automated = m.kind !== "manual";
                  return (
                    <div key={m.id}>
                      {newDay && (
                        <div className="my-3 flex items-center gap-2">
                          <span className="h-px flex-1 bg-slate-200" />
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{dayLabel(m.createdAt)}</span>
                          <span className="h-px flex-1 bg-slate-200" />
                        </div>
                      )}
                      <div className={cn("flex", out ? "justify-end" : "justify-start")}>
                        <div className="max-w-[85%] sm:max-w-[70%]">
                          <div className={cn("mb-1 flex items-center gap-1.5 text-[11px] text-slate-400", out && "justify-end")}>
                            <span>{out ? "You" : thread.name || `+${thread.phone}`}</span>
                            <span>· {formatTime(m.createdAt)}</span>
                            {out && m.delivery === "sending" && <Loader2 className="size-3 animate-spin" />}
                            {out && m.delivery === "sent" && <CheckCheck className="size-3 text-emerald-500" />}
                            {out && m.delivery === "failed" && <CircleAlert className="size-3 text-rose-500" />}
                            {out && m.delivery !== "sending" && m.delivery !== "sent" && m.delivery !== "failed" && (
                              <span className="text-slate-400">saved, not delivered</span>
                            )}
                          </div>
                          <div
                            className={cn(
                              "whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-2xs",
                              !out && "rounded-tl-md border border-slate-200/80 bg-white text-slate-800",
                              out && automated && "rounded-tr-md bg-emerald-600 text-white",
                              out && !automated && "rounded-tr-md bg-slate-900 text-white",
                              out && m.delivery === "failed" && "bg-rose-600",
                            )}
                          >
                            <WaText text={m.content} />
                          </div>
                          {out && m.delivery === "failed" && (
                            <div className="mt-1 flex items-center justify-end gap-2 text-[11px] text-rose-600">
                              <span title={m.meta?.deliveryError || m.meta?.error}>{DELIVERY_LABEL.failed ?? "Not delivered"}</span>
                              <button onClick={() => void retry(m)} className="inline-flex items-center gap-1 font-semibold underline underline-offset-2">
                                <RotateCcw className="size-3" /> Retry
                              </button>
                            </div>
                          )}
                          {out && m.delivery !== "sending" && m.delivery !== "sent" && m.delivery !== "failed" && (
                            <p className="mt-1 text-right text-[11px] text-slate-400">
                              {DELIVERY_LABEL[m.delivery ?? ""] ?? "Saved only"} — it stays in this thread
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {!thread.phone ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-white px-4 py-3 text-xs text-slate-600">
                <span>No WhatsApp number saved for {thread.name || "this contact"} yet.</span>
                {thread.kind === "client" && thread.clientId ? (
                  <Link href={`/clients?client=${thread.clientId}`} className="font-semibold text-brand-600 hover:text-brand-700">
                    Add their number
                  </Link>
                ) : (
                  <Link href="/team" className="font-semibold text-brand-600 hover:text-brand-700">
                    Add it on their profile
                  </Link>
                )}
              </div>
            ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
              className="border-t border-slate-200/80 bg-white p-2.5 sm:p-3"
            >
              <div className="mb-2 flex gap-1.5 overflow-x-auto scrollbar-thin">
                {(thread.kind === "client"
                  ? [
                      "Thanks for the update — we are on track.",
                      "Sharing the latest progress shortly.",
                      "Could you confirm the feedback on the draft?",
                    ]
                  : thread.kind === "member"
                    ? [
                        "Got it, thanks for the update.",
                        "Where does this stand today?",
                        "Nice work — keep going.",
                      ]
                    : ["Hi, hope you are well.", "Thanks, noted."]
                ).map((text) => (
                  <button
                    key={text}
                    type="button"
                    onClick={() => {
                      setDraft(text);
                      inputRef.current?.focus();
                    }}
                    className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 transition hover:border-slate-300 hover:bg-white hover:text-slate-900"
                  >
                    {text}
                  </button>
                ))}
              </div>
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  rows={1}
                  placeholder={`Message ${thread.name || "them"}…`}
                  aria-label="Message"
                  className={cn(inputCls, "max-h-40 min-h-[2.5rem] flex-1 resize-none py-2.5")}
                />
                <button type="submit" disabled={busy || !draft.trim()} className={cn(btn.primary, "h-10 shrink-0 px-3")} aria-label="Send message">
                  {busy ? <Loader2 className="animate-spin" /> : <Send />}
                  <span className="hidden sm:inline">Send</span>
                </button>
              </div>
              <p className="mt-1.5 px-1 text-[10px] text-slate-400">Enter sends · Shift + Enter for a new line</p>
            </form>
            )}
          </>
        )}
      </section>

      {compose && (
        <div className="fixed inset-0 z-50 grid place-items-end bg-slate-900/40 p-0 backdrop-blur-xs sm:place-items-center sm:p-4" onClick={() => setCompose(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="New message"
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[90vh] w-full flex-col rounded-t-2xl border border-slate-200 bg-white shadow-xl sm:max-w-md sm:rounded-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">New message</h2>
                <p className="text-[11px] text-slate-500">Sent from {assistantName}&apos;s WhatsApp number</p>
              </div>
              <button
                type="button"
                onClick={() => setCompose(null)}
                className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex gap-1 border-b border-slate-100 px-3 pt-2.5">
              {([
                { key: "team" as const, label: "Team", icon: Users },
                { key: "clients" as const, label: "Clients", icon: Briefcase },
                { key: "number" as const, label: "A number", icon: Phone },
              ]).map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setCompose({ ...compose, tab: tab.key })}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-t-lg px-3 py-2 text-xs font-medium transition",
                    compose.tab === tab.key ? "bg-slate-100 text-slate-900" : "text-slate-500 hover:text-slate-800",
                  )}
                >
                  <tab.icon className="size-3.5" /> {tab.label}
                </button>
              ))}
            </div>

            {compose.tab !== "number" ? (
              <>
                <div className="border-b border-slate-100 p-3">
                  <input
                    autoFocus
                    value={compose.query}
                    onChange={(e) => setCompose({ ...compose, query: e.target.value })}
                    placeholder={compose.tab === "team" ? "Search teammates" : "Search clients"}
                    className={cn(inputCls, "h-9 text-sm")}
                    aria-label="Search people"
                  />
                </div>
                <div className="max-h-[50vh] flex-1 overflow-y-auto p-2 scrollbar-thin">
                  {compose.tab === "team" &&
                    (teamMatches.length === 0 ? (
                      <p className="p-6 text-center text-xs text-slate-500">No teammates match that.</p>
                    ) : (
                      teamMatches.map((m) => (
                        <button
                          key={m.id}
                          onClick={() => void openConversation({ memberId: m.id })}
                          disabled={busy}
                          className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition hover:bg-slate-50 disabled:opacity-60"
                        >
                          <Avatar name={m.name} size="sm" src={m.avatar} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-slate-800">{m.name}</span>
                            <span className="block truncate text-[11px] text-slate-500">
                              {m.role || "Team"} · +{m.phone}
                              {m.phone2 ? ` · +${m.phone2}` : ""}
                            </span>
                          </span>
                          <Send className="size-3.5 text-slate-300" />
                        </button>
                      ))
                    ))}
                  {compose.tab === "clients" &&
                    (clientMatches.length === 0 ? (
                      <p className="p-6 text-center text-xs text-slate-500">No clients match that.</p>
                    ) : (
                      clientMatches.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => void openConversation({ clientId: c.id })}
                          disabled={busy || !c.phone}
                          title={c.phone ? undefined : "Add a WhatsApp number to this client first"}
                          className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Avatar name={c.name} size="sm" src={c.avatar} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-slate-800">{c.name}</span>
                            <span className="block truncate text-[11px] text-slate-500">
                              {c.company || "Client"} · {c.phone ? `+${c.phone}` : "no number saved"}
                            </span>
                          </span>
                          <Send className="size-3.5 text-slate-300" />
                        </button>
                      ))
                    ))}
                </div>
              </>
            ) : (
              <form onSubmit={startNew} className="space-y-3 p-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">WhatsApp number</label>
                  <input
                    required
                    autoFocus
                    value={compose.phone}
                    onChange={(e) => setCompose({ ...compose, phone: e.target.value })}
                    placeholder="+8801712345678"
                    className={inputCls}
                  />
                  <p className="mt-1 text-[11px] text-slate-400">Include the country code. Saved teammates and clients link automatically.</p>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Name (optional)</label>
                  <input
                    value={compose.name}
                    onChange={(e) => setCompose({ ...compose, name: e.target.value })}
                    placeholder="Who is this?"
                    className={inputCls}
                  />
                </div>
                <button type="submit" disabled={busy || !compose.phone.trim()} className={cn(btn.primary, "w-full")}>
                  {busy ? <Loader2 className="animate-spin" /> : <MessageSquarePlus />} Open conversation
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
