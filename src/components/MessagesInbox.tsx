"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Bot, CheckCheck, Loader2, MessagesSquare, Plus, RefreshCw, Search, Send, User, Video, X } from "lucide-react";
import { Avatar, Pill, WaText, btn, inputCls } from "./ui";
import { toast } from "./Toast";
import { useDialogDismiss } from "./useDialogDismiss";
import { DELIVERY_LABEL, KIND_LABEL, cn, formatTime, timeAgo } from "@/lib/utils";

type Kind = "owner" | "member" | "client" | "contact";
type ThreadRow = {
  id: number;
  phone: string;
  name: string;
  kind: Kind;
  memberId: number | null;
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
  meta: {
    simulated?: boolean;
    error?: string;
    deliveryError?: string;
    type?: string;
    polished?: boolean;
    originalDraft?: string;
  } | null;
  createdAt: string;
};

type Filter = "all" | "attention" | "team" | "clients" | "contacts";
type Counts = { all: number; team: number; clients: number; contacts: number; attention: number };

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "team", label: "Team" },
  { key: "clients", label: "Clients" },
  { key: "contacts", label: "Contacts" },
  { key: "attention", label: "Needs Reply" },
];

const KIND_BADGE: Record<Kind, { label: string; cls: string }> = {
  owner: { label: "You", cls: "bg-violet-50 text-violet-700 ring-violet-200" },
  member: { label: "Team", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  client: { label: "Client", cls: "bg-sky-50 text-sky-700 ring-sky-200" },
  contact: { label: "Contact", cls: "bg-slate-100 text-slate-600 ring-slate-200" },
};

export default function MessagesInbox({
  initialId,
  initialFilter = "all",
  assistantName,
}: {
  initialId: number | null;
  initialFilter?: Filter;
  assistantName: string;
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
  const [newChat, setNewChat] = useState<{ name: string; phone: string } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useDialogDismiss(newChat !== null, () => setNewChat(null));

  const loadList = useCallback(async () => {
    try {
      const res = await fetch(`/api/threads?filter=${filter}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { threads: ThreadRow[]; counts: Counts };
      setList(data.threads);
      setCounts(data.counts);
      // Auto-select first conversation on desktop when none selected yet
      if (!selectedId && data.threads.length > 0 && typeof window !== "undefined" && window.innerWidth >= 768) {
        setSelectedId(data.threads[0].id);
      }
    } catch {
      // ignore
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
      setMsgs(data.messages);
    } catch {
      // ignore
    }
  }, []);

  /**
   * Pulls anything WhatsApp received while the webhook was down or misconfigured, so a
   * teammate's reply shows up here even when the fast path misses it.
   */
  const syncInbox = useCallback(async (force = false) => {
    try {
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_inbox", force }),
      });
      if (!res.ok) return 0;
      const data = (await res.json()) as { imported?: number };
      return data.imported ?? 0;
    } catch {
      return 0;
    }
  }, []);

  async function syncNow() {
    if (syncing) return;
    setSyncing(true);
    try {
      const imported = await syncInbox(true);
      await loadList();
      if (selectedId) await loadThread(selectedId);
      toast(
        imported > 0 ? `${imported} new message${imported === 1 ? "" : "s"} pulled in from WhatsApp` : "Inbox is up to date",
        imported > 0 ? "success" : "info",
      );
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(loadList);
    void Promise.resolve().then(async () => {
      const imported = await syncInbox();
      if (imported > 0) await loadList();
    });
    const listTimer = setInterval(loadList, 6000);
    const syncTimer = setInterval(() => {
      void syncInbox().then(async (imported) => {
        if (imported > 0) await loadList();
      });
    }, 20_000);
    return () => {
      clearInterval(listTimer);
      clearInterval(syncTimer);
    };
  }, [loadList, syncInbox]);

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

  function select(id: number | null) {
    setSelectedId(id);
    setThread(null);
    setMsgs([]);
    setDraft("");
    window.history.replaceState(null, "", id ? `/messages?t=${id}` : "/messages");
  }

  async function send(textOverride?: string) {
    const raw = (textOverride ?? draft).trim();
    if (!thread || !raw || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/threads/${thread.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: raw, polish: true }),
      });
      const data = (await res.json()) as { error?: string; message?: Msg };
      if (!res.ok) throw new Error(data.error || "Failed to send");
      setDraft("");
      toast("Message sent");
      await Promise.all([loadThread(thread.id), loadList()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not send that message", "error");
      setTimeout(() => void loadThread(thread.id), 2000);
    } finally {
      setBusy(false);
    }
  }

  async function startChat(e: FormEvent) {
    e.preventDefault();
    if (!newChat || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newChat),
      });
      const data = (await res.json()) as { error?: string; thread?: ThreadRow };
      if (!res.ok || !data.thread) throw new Error(data.error || "Could not start chat");
      const created = data.thread;
      setNewChat(null);
      await loadList();
      setSelectedId(created.id);
      setThread(created);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not start chat", "error");
    } finally {
      setBusy(false);
    }
  }

  async function markHandled() {
    if (!thread) return;
    const res = await fetch(`/api/threads/${thread.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ needsAttention: false }),
    });
    toast(res.ok ? "Marked as handled" : "Could not update that chat", res.ok ? "success" : "error");
    await Promise.all([loadThread(thread.id), loadList()]);
  }

  const filteredList =
    list?.filter((t) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.phone.toLowerCase().includes(q) ||
        (t.lastPreview ?? "").toLowerCase().includes(q)
      );
    }) ?? null;

  return (
    <div className="relative flex h-[calc(100dvh-9.5rem)] overflow-hidden rounded-xl border border-slate-200 bg-white lg:h-[calc(100dvh-6rem)]">
      {/* Left column: Conversation list */}
      <section className={cn("w-full shrink-0 flex-col border-r border-slate-200 md:flex md:w-80 xl:w-96", selectedId ? "hidden" : "flex")}>
        <div className="space-y-3 border-b border-slate-100 p-4">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-semibold text-slate-900">Messages</h1>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">{counts.all} chats</span>
              <button
                type="button"
                onClick={() => void syncNow()}
                disabled={syncing}
                title="Pull new messages from WhatsApp"
                className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw className={cn("size-4", syncing && "animate-spin")} />
              </button>
              <button
                type="button"
                onClick={() => setNewChat({ name: "", phone: "" })}
                title="Start a new conversation"
                className="grid size-8 place-items-center rounded-lg bg-slate-900 text-white transition hover:bg-slate-700"
              >
                <Plus className="size-4" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats..."
              aria-label="Search chats"
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pr-8 pl-9 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:border-brand-500 focus:bg-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="flex gap-1 overflow-x-auto pb-0.5">
            {FILTERS.map((f) => {
              const c = counts[f.key];
              if (f.key === "attention" && c === 0) return null;
              return (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
                    filter === f.key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
                  )}
                >
                  {f.label}
                  <span className={cn("rounded-full px-1.5 text-[10px]", filter === f.key ? "bg-white/20" : "bg-slate-100")}>
                    {c}
                  </span>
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
            <div className="p-10 text-center">
              <MessagesSquare className="mx-auto size-8 text-slate-300" />
              <p className="mt-2.5 text-sm font-medium text-slate-700">No conversations</p>
              <p className="mt-1 text-xs text-slate-400">Ping a team member on Home or Team to start chatting.</p>
            </div>
          )}

          {filteredList?.map((t) => (
            <button
              key={t.id}
              onClick={() => select(t.id)}
              className={cn(
                "flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50",
                selectedId === t.id && "bg-emerald-50/60",
              )}
            >
              <Avatar name={t.name || t.phone || "?"} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className={cn("truncate text-sm text-slate-900", t.unread ? "font-semibold" : "font-medium")}>
                    {t.name || `+${t.phone}`}
                  </span>
                  <span className="shrink-0 text-[11px] text-slate-400">{timeAgo(t.lastMessageAt)}</span>
                </div>
                <p className="mt-0.5 truncate text-xs text-slate-500">{t.lastPreview || "No messages yet"}</p>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <Pill className={KIND_BADGE[t.kind].cls}>{KIND_BADGE[t.kind].label}</Pill>
                  {t.needsAttention && <Pill className="bg-amber-50 text-amber-700 ring-amber-200">Needs reply</Pill>}
                  {t.unread > 0 && (
                    <span className="ml-auto rounded-full bg-emerald-600 px-1.5 text-[11px] font-semibold text-white">
                      {t.unread}
                    </span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Right column: Active chat */}
      <section className={cn("min-w-0 flex-1 flex-col bg-slate-50/70 md:flex", selectedId ? "flex" : "hidden")}>
        {!selectedId && (
          <div className="grid flex-1 place-items-center p-8 text-center">
            <div>
              <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
                <MessagesSquare className="size-6" />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-800">Select a conversation</p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Read and send messages to your team, clients and contacts.
              </p>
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
            {/* Clean chat header */}
            <div className="flex items-center gap-3 border-b border-slate-200/80 bg-white px-4 py-3.5">
              <button onClick={() => select(null)} className={cn(btn.ghost, "px-2 md:hidden")} aria-label="Back">
                <ArrowLeft />
              </button>
              <Avatar name={thread.name || thread.phone || "?"} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900">{thread.name || `+${thread.phone}`}</span>
                  <Pill className={KIND_BADGE[thread.kind].cls}>{KIND_BADGE[thread.kind].label}</Pill>
                </div>
                <div className="truncate text-xs text-slate-400">
                  {thread.phone ? `+${thread.phone}` : "Dashboard thread"}
                </div>
              </div>
              {thread.kind === "member" && thread.memberId && (
                <Link
                  href={`/call?member=${thread.memberId}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
                >
                  <Video className="size-3.5" /> Call
                </Link>
              )}
              {thread.needsAttention && (
                <button onClick={markHandled} className={btn.secondary}>
                  <CheckCheck /> Done
                </button>
              )}
            </div>

            {/* Messages feed */}
            <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-5 sm:px-6 scrollbar-thin">
              {msgs.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  No messages yet. Type below to message {thread.name || "them"}.
                </div>
              ) : (
                msgs.map((m) => {
                  const out = m.direction === "out";
                  const manual = m.kind === "manual";
                  return (
                    <div key={m.id} className={cn("flex", out ? "justify-end" : "justify-start")}>
                      <div className="max-w-[85%] sm:max-w-[70%]">
                        <div className={cn("mb-1 flex items-center gap-1.5 text-[11px] text-slate-400", out && "justify-end")}>
                          {out ? (
                            manual ? (
                              <>
                                <User className="size-3" /> You
                              </>
                            ) : (
                              <>
                                <Bot className="size-3 text-emerald-600" /> {assistantName}
                                {m.kind !== "chat" && (
                                  <span className="rounded bg-slate-200/70 px-1.5 text-[10px] text-slate-600">
                                    {KIND_LABEL[m.kind] ?? m.kind}
                                  </span>
                                )}
                              </>
                            )
                          ) : (
                            <span>{thread.name || `+${thread.phone}`}</span>
                          )}
                          <span>· {formatTime(m.createdAt)}</span>
                        </div>

                        <div
                          className={cn(
                            "whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
                            !out && "rounded-tl-md border border-slate-200/80 bg-white text-slate-800",
                            out && !manual && "rounded-tr-md bg-emerald-600 text-white",
                            out && manual && "rounded-tr-md bg-slate-900 text-white",
                          )}
                        >
                          <WaText text={m.content} />
                        </div>

                        {out && m.delivery === "failed" && (
                          <p className="mt-1 text-right text-[11px] text-rose-600" title={m.meta?.deliveryError}>
                            {DELIVERY_LABEL[m.delivery] ?? m.delivery}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

            </div>

            {/* Clean composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
              className="flex items-center gap-2.5 border-t border-slate-200/80 bg-white p-3.5"
            >
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`Message ${thread.name || "contact"}...`}
                className={cn(inputCls, "flex-1")}
              />
              <button type="submit" disabled={busy || !draft.trim()} className={btn.primary}>
                {busy ? <Loader2 className="animate-spin" /> : <Send />} Send
              </button>
            </form>
          </>
        )}
      </section>

      {newChat && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => setNewChat(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="New conversation"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">New conversation</h2>
                <p className="mt-0.5 text-xs text-slate-500">Saved clients and teammates link up automatically</p>
              </div>
              <button
                type="button"
                onClick={() => setNewChat(null)}
                className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </div>
            <form onSubmit={startChat} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Number</label>
                <input
                  required
                  autoFocus
                  value={newChat.phone}
                  onChange={(e) => setNewChat({ ...newChat, phone: e.target.value })}
                  placeholder="+8801..."
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Name (optional)</label>
                <input
                  value={newChat.name}
                  onChange={(e) => setNewChat({ ...newChat, name: e.target.value })}
                  placeholder="Rakib"
                  className={inputCls}
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setNewChat(null)} className={btn.ghost}>
                  Cancel
                </button>
                <button type="submit" disabled={busy || !newChat.phone.trim()} className={btn.primary}>
                  {busy ? <Loader2 className="animate-spin" /> : <MessagesSquare />} Open chat
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
