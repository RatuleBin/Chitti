"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Bot, CheckCheck, Loader2, MessagesSquare, Search, Send, Sparkles, User, Video, X } from "lucide-react";
import { Avatar, Pill, WaText, btn, inputCls } from "./ui";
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
  category: string | null;
  urgency: string | null;
  summary: string | null;
  suggestedReply: string | null;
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

const isInternalAiPhone = (phone: string) => /^(10000000|8801000000)/.test((phone || "").replace(/\D/g, ""));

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
  const [typing, setTyping] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  const [offlineReply, setOfflineReply] = useState(false);
  const [offlineReason, setOfflineReason] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    void Promise.resolve().then(loadList);
    const t = setInterval(loadList, 6000);
    return () => clearInterval(t);
  }, [loadList]);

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
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  function select(id: number | null) {
    setSelectedId(id);
    setThread(null);
    setMsgs([]);
    setDraft("");
    window.history.replaceState(null, "", id ? `/messages?t=${id}` : "/messages");
  }

  /** The server answered "thinking" (slow provider): poll until the reply lands. */
  async function waitForReply(id: number, prevMaxIn: number) {
    setAwaiting(true);
    try {
      for (let i = 0; i < 45; i += 1) {
        await new Promise((r) => setTimeout(r, 2000));
        const res = await fetch(`/api/threads/${id}`, { cache: "no-store" });
        if (!res.ok) continue;
        const data = (await res.json()) as { thread: ThreadRow; messages: Msg[] };
        const maxIn = data.messages.reduce((max, m) => (m.direction === "in" ? Math.max(max, m.id) : max), 0);
        setThread(data.thread);
        setMsgs(data.messages);
        if (maxIn > prevMaxIn) break;
      }
    } finally {
      setAwaiting(false);
      setTyping(false);
      void loadList();
    }
  }

  async function send(textOverride?: string) {
    const raw = (textOverride ?? draft).trim();
    if (!thread || !raw || busy) return;
    const isAiColleague = thread.kind === "member" && isInternalAiPhone(thread.phone);
    if (awaiting) return;
    let keepTyping = false;
    setBusy(true);
    if (isAiColleague) setTyping(true);
    try {
      const res = await fetch(`/api/threads/${thread.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: raw, polish: true }),
      });
      const data = (await res.json()) as {
        error?: string;
        message?: Msg;
        pending?: boolean;
        aiWork?: { reply: string; deliverable?: string; usedAI?: boolean } | null;
        aiError?: string | null;
        aiMode?: "ai" | "offline" | "thinking" | null;
      };
      if (!res.ok) throw new Error(data.error || "Failed to send");
      setDraft("");

      // Show the send + the teammate's answer immediately instead of waiting for a poll,
      // so a slow provider never looks like silence.
      const optimistic: Msg[] = [];
      if (data.message) optimistic.push(data.message);
      if (data.aiWork?.reply) {
        const content = data.aiWork.deliverable
          ? `${data.aiWork.reply}\n\n${data.aiWork.deliverable}`
          : data.aiWork.reply;
        optimistic.push({
          id: -Date.now(),
          direction: "in",
          kind: "chat",
          content,
          delivery: "ai_brain",
          meta: { type: "ai_member_reply" },
          createdAt: new Date().toISOString(),
        });
      }
      if (optimistic.length > 0) {
        setMsgs((prev) => {
          const ids = new Set(prev.map((m) => m.id));
          return [...prev, ...optimistic.filter((m) => !ids.has(m.id))];
        });
      }
      setOfflineReply(data.aiMode === "offline");
      setOfflineReason(data.aiError ?? null);

      const prevMaxIn = msgs.reduce((max, m) => (m.direction === "in" ? Math.max(max, m.id) : max), 0);

      if (data.pending) {
        // Keep the "typing" bubble up and watch the thread until the answer is stored.
        keepTyping = true;
        setTyping(true);
        void waitForReply(thread.id, prevMaxIn);
        return;
      }

      await Promise.all([loadThread(thread.id), loadList()]);
    } catch (err) {
      const text = err instanceof Error ? err.message : "Failed to send";
      setNotice(
        /timeout|504|gateway|network|failed to fetch/i.test(text)
          ? "Slow AI provider — the reply may still arrive, reopening the conversation…"
          : text,
      );
      // The server may still have stored a reply behind a proxy timeout, so re-check.
      setTimeout(() => void loadThread(thread.id), 2500);
    } finally {
      setBusy(false);
      if (!keepTyping) setTyping(false);
    }
  }

  async function markHandled() {
    if (!thread) return;
    await fetch(`/api/threads/${thread.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ needsAttention: false }),
    });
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
    <div className="relative flex h-[calc(100dvh-3.5rem)] bg-white lg:h-dvh">
      {/* Left column: Conversation list */}
      <section className={cn("w-full shrink-0 flex-col border-r border-slate-200 md:flex md:w-80 xl:w-96", selectedId ? "hidden" : "flex")}>
        <div className="space-y-3 border-b border-slate-100 p-4">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-semibold text-slate-900">Messages</h1>
            <span className="text-xs text-slate-400">{counts.all} chats</span>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats..."
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pr-8 pl-9 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:border-emerald-500 focus:bg-white"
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
                  {t.kind === "member" && isInternalAiPhone(t.phone) && (
                    <Pill className="bg-violet-50 text-violet-700 ring-violet-200">
                      <Sparkles className="size-2.5" /> AI
                    </Pill>
                  )}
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
                Read and send messages to your AI teammates, human teammates, and clients.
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
                  {thread.kind === "member" && isInternalAiPhone(thread.phone) && (
                    <Pill className="bg-violet-50 text-violet-700 ring-violet-200">
                      <Sparkles className="size-3" /> AI Teammate
                    </Pill>
                  )}
                </div>
                <div className="truncate text-xs text-slate-400">
                  {isInternalAiPhone(thread.phone)
                    ? "Online now · works with you directly like a teammate"
                    : thread.phone
                      ? `+${thread.phone}`
                      : "Dashboard thread"}
                </div>
              </div>
              {thread.kind === "member" && thread.memberId && isInternalAiPhone(thread.phone) && (
                <Link
                  href={`/call?member=${thread.memberId}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
                >
                  <Video className="size-3.5" /> Video Call
                </Link>
              )}
              {thread.needsAttention && (
                <button onClick={markHandled} className={btn.secondary}>
                  <CheckCheck /> Done
                </button>
              )}
            </div>

            {/* Suggested reply banner if present */}
            {thread.suggestedReply && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 bg-emerald-50/70 px-4 py-2.5 text-xs text-slate-700">
                <span className="flex-1">
                  <strong className="text-emerald-800">Suggested reply:</strong> {thread.suggestedReply}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void send(thread.suggestedReply ?? "")}
                  className="rounded-lg bg-emerald-600 px-3 py-1 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            )}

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

              {typing && (
                <div className="flex justify-start">
                  <div className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs text-slate-500">
                    <span className="flex gap-0.5">
                      <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.2s]" />
                      <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.1s]" />
                      <span className="size-1.5 animate-bounce rounded-full bg-slate-400" />
                    </span>
                    {thread.name.split(" ")[0]} is typing…
                  </div>
                </div>
              )}

              {offlineReply && !typing && (
                <p className="pt-1 text-center text-[11px] text-slate-400">
                  Offline reply{offlineReason ? ` · ${offlineReason}` : ""} —{" "}
                  <Link href="/settings#ai" className="font-medium text-emerald-600 hover:underline">
                    fix the AI connection
                  </Link>{" "}
                  in Settings for live answers.
                </p>
              )}
            </div>

            {/* Quick work starters for AI colleagues */}
            {thread.kind === "member" && isInternalAiPhone(thread.phone) && (
              <div className="flex gap-1.5 overflow-x-auto border-t border-slate-100 bg-slate-50/70 px-3.5 py-2 scrollbar-thin">
                {[
                  "Hey, what are you working on right now?",
                  `Let's draft a quick plan for our top priority today`,
                  "What do you recommend we improve next?",
                  "Mark your current task done",
                ].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={busy}
                    onClick={() => void send(chip)}
                    className="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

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
                placeholder={
                  isInternalAiPhone(thread.phone)
                    ? `Talk or work together with ${thread.name.split(" ")[0]}...`
                    : `Message ${thread.name || "contact"}...`
                }
                className={cn(inputCls, "flex-1")}
              />
              <button type="submit" disabled={busy || awaiting || !draft.trim()} className={btn.primary}>
                {busy ? <Loader2 className="animate-spin" /> : <Send />} Send
              </button>
            </form>
          </>
        )}
      </section>

      {notice && (
        <div className="fixed bottom-5 right-5 z-40 animate-fade-in rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg">
          {notice}
        </div>
      )}
    </div>
  );
}
