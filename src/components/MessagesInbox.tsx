"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Bot, CheckCheck, Crown, Loader2, MessagesSquare, Search, Send, Sparkles, User, Users, X } from "lucide-react";
import { Avatar, Pill, WaText, btn } from "./ui";
import { DELIVERY_LABEL, KIND_LABEL, URGENCY_STYLES, cn, formatTime, timeAgo } from "@/lib/utils";

type Kind = "owner" | "member" | "client" | "contact";
type ThreadRow = {
  id: number;
  phone: string;
  name: string;
  kind: Kind;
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
  { key: "attention", label: "Needs you" },
  { key: "clients", label: "Clients" },
  { key: "team", label: "Team" },
  { key: "contacts", label: "Outside contacts" },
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
  const [polishing, setPolishing] = useState(false);
  const [autoPolish, setAutoPolish] = useState(true);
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
    } catch {
      // ignore
    }
  }, [filter]);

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
    const t = setInterval(loadList, 5000);
    return () => clearInterval(t);
  }, [loadList]);

  useEffect(() => {
    if (!selectedId) return;
    void Promise.resolve().then(() => loadThread(selectedId));
    const t = setInterval(() => loadThread(selectedId), 4000);
    return () => clearInterval(t);
  }, [selectedId, loadThread]);

  const lastId = msgs.length ? msgs[msgs.length - 1].id : 0;
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId, selectedId]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(t);
  }, [notice]);

  function select(id: number | null) {
    setSelectedId(id);
    setThread(null);
    setMsgs([]);
    setDraft("");
    window.history.replaceState(null, "", id ? `/messages?t=${id}` : "/messages");
  }

  async function polishDraft() {
    if (!thread || !draft.trim() || polishing) return;
    setPolishing(true);
    try {
      const res = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "polish",
          text: draft,
          recipientName: thread.name || undefined,
          recipientRole: thread.kind === "member" ? "member" : thread.kind === "client" ? "client" : "contact",
        }),
      });
      const data = (await res.json()) as { text?: string };
      if (res.ok && data.text) setDraft(data.text);
    } finally {
      setPolishing(false);
    }
  }

  async function send(textOverride?: string) {
    const raw = (textOverride ?? draft).trim();
    if (!thread || !raw) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/threads/${thread.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: raw, polish: autoPolish }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send");
      setDraft("");
      if (data.message?.delivery !== "sent") setNotice(DELIVERY_LABEL[data.message?.delivery ?? "skipped"] ?? "Saved");
      await Promise.all([loadThread(thread.id), loadList()]);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to send");
    } finally {
      setBusy(false);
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
        (t.lastPreview ?? "").toLowerCase().includes(q) ||
        (t.summary ?? "").toLowerCase().includes(q)
      );
    }) ?? null;

  const quickReplyChips =
    thread?.kind === "client"
      ? [
          "Thank you for reaching out. Everything is moving smoothly on our end and I will share the latest preview shortly.",
          "Got your note. We have queued that update with the team right away and will confirm as soon as it is live.",
          "Happy to hop on a quick call whenever works best for you today or tomorrow.",
        ]
      : thread?.kind === "member"
        ? [
            "Thanks for the update, appreciate the steady progress.",
            "Could you share a quick status update on your current task when you get a moment?",
            "Let me know if anything is blocking you so we can clear it quickly.",
          ]
        : [
            "Thanks for reaching out. Let me check on this and get right back to you.",
            "Could you share a bit more detail so I can point this to the right person?",
          ];

  return (
    <div className="relative flex h-[calc(100dvh-3.5rem)] bg-white lg:h-dvh">
      <section className={cn("w-full shrink-0 flex-col border-r border-slate-200 md:flex md:w-80 xl:w-96", selectedId ? "hidden" : "flex")}>
        <div className="space-y-3 border-b border-slate-200 p-4">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">WhatsApp inbox</h1>
            <p className="text-xs text-slate-400">Every conversation {assistantName} coordinates across your team, clients, and contacts.</p>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by name, phone, or message..."
              className="h-9 w-full rounded-xl border border-slate-200/90 bg-slate-50/70 pr-8 pl-8.5 text-xs text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/15"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
          <div className="flex gap-1 overflow-x-auto pb-0.5">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
                  filter === f.key ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100",
                )}
              >
                {f.label}
                <span
                  className={cn(
                    "rounded-full px-1.5 text-[10px]",
                    filter === f.key ? "bg-white/20" : f.key === "attention" && counts.attention ? "bg-rose-100 text-rose-700" : "bg-slate-100",
                  )}
                >
                  {counts[f.key]}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="scrollbar-thin flex-1 overflow-y-auto">
          {filteredList === null && (
            <div className="grid place-items-center p-10 text-slate-400">
              <Loader2 className="size-5 animate-spin" />
            </div>
          )}
          {filteredList?.length === 0 && (
            <div className="p-8 text-center">
              <MessagesSquare className="mx-auto size-8 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-600">{searchQuery ? "No matching chats" : "No chats here yet"}</p>
              <p className="mt-1 text-xs text-slate-400">
                {searchQuery ? "Try clearing your search filter above." : `Connect WhatsApp in Settings, or try Talk to ${assistantName}.`}
              </p>
            </div>
          )}
          {filteredList?.map((t) => (
            <button
              key={t.id}
              onClick={() => select(t.id)}
              className={cn(
                "flex w-full gap-3 border-l-2 px-4 py-3 text-left transition hover:bg-slate-50",
                selectedId === t.id ? "border-emerald-500 bg-emerald-50/60" : "border-transparent",
              )}
            >
              <Avatar name={t.name || t.phone || "?"} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className={cn("truncate text-sm text-slate-900", t.unread ? "font-semibold" : "font-medium")}>{t.name || `+${t.phone}`}</span>
                  <span className="shrink-0 text-[11px] text-slate-400">{timeAgo(t.lastMessageAt)}</span>
                </div>
                <p className="truncate text-sm text-slate-500">
                  {t.summary && (t.kind === "contact" || t.kind === "client") ? t.summary : t.lastPreview}
                </p>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <Pill className={KIND_BADGE[t.kind].cls}>{KIND_BADGE[t.kind].label}</Pill>
                  {t.needsAttention && <Pill className="bg-rose-50 text-rose-700 ring-rose-200">needs you</Pill>}
                  {t.urgency === "high" && <Pill className={URGENCY_STYLES.high}>urgent</Pill>}
                  {t.unread > 0 && <span className="ml-auto rounded-full bg-emerald-500 px-1.5 text-[11px] font-semibold text-white">{t.unread}</span>}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className={cn("min-w-0 flex-1 flex-col bg-slate-50 md:flex", selectedId ? "flex" : "hidden")}>
        {!selectedId && (
          <div className="grid flex-1 place-items-center p-8 text-center">
            <div>
              <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-emerald-100 text-emerald-600">
                <MessagesSquare className="size-7" />
              </div>
              <p className="mt-4 font-medium text-slate-700">Select a chat</p>
              <p className="mt-1 max-w-sm text-sm text-slate-400">See every conversation {assistantName} manages, use suggested replies, or send a grammar polished note anytime.</p>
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
            <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
              <button onClick={() => select(null)} className={cn(btn.ghost, "px-2 md:hidden")} aria-label="Back">
                <ArrowLeft />
              </button>
              <Avatar name={thread.name || thread.phone || "?"} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-semibold text-slate-900">{thread.name || `+${thread.phone}`}</span>
                  <Pill className={KIND_BADGE[thread.kind].cls}>
                    {thread.kind === "owner" ? <Crown className="size-3" /> : thread.kind === "member" ? <Users className="size-3" /> : <User className="size-3" />}
                    {KIND_BADGE[thread.kind].label}
                  </Pill>
                </div>
                <div className="truncate text-xs text-slate-400">{thread.phone ? `+${thread.phone}` : "Dashboard only"}</div>
              </div>
              {thread.needsAttention && (
                <button onClick={markHandled} className={btn.secondary}>
                  <CheckCheck /> Mark handled
                </button>
              )}
            </div>
            {(thread.kind === "contact" || thread.kind === "client") && (thread.summary || thread.suggestedReply) && (
              <div className="space-y-2 border-b border-amber-100 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
                {thread.summary && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{assistantName}&apos;s triage:</span> {thread.summary}
                    {thread.category && <Pill>{thread.category}</Pill>}
                    {thread.urgency && <Pill className={URGENCY_STYLES[thread.urgency]}>{thread.urgency}</Pill>}
                  </div>
                )}
                {thread.suggestedReply && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/80 px-3 py-2 text-xs text-slate-700">
                    <span className="flex-1">
                      <span className="font-semibold text-emerald-700">Suggested human reply:</span> {thread.suggestedReply}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDraft(thread.suggestedReply ?? "")}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void send(thread.suggestedReply ?? "")}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Send reply
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            <div ref={scrollRef} className="scrollbar-thin flex-1 space-y-3 overflow-y-auto px-4 py-6 sm:px-6">
              {msgs.map((m) => {
                const out = m.direction === "out";
                const manual = m.kind === "manual";
                return (
                  <div key={m.id} className={cn("flex animate-fade-in", out ? "justify-end" : "justify-start")}>
                    <div className="max-w-[88%] sm:max-w-[70%]">
                      <div className={cn("mb-1 flex items-center gap-1.5 text-[11px] text-slate-400", out && "justify-end")}>
                        {out ? (
                          manual ? (
                            <>
                              <User className="size-3" /> {m.meta?.type === "owner_phone" ? "You (from phone)" : "You (dashboard)"}
                            </>
                          ) : (
                            <>
                              <Bot className="size-3 text-emerald-600" /> {assistantName}
                              {m.kind !== "chat" && <span className="rounded bg-slate-200/70 px-1 text-slate-600">{KIND_LABEL[m.kind] ?? m.kind}</span>}
                            </>
                          )
                        ) : (
                          thread.name || `+${thread.phone}`
                        )}
                        <span>· {formatTime(m.createdAt)}</span>
                        {m.meta?.polished && <span className="rounded bg-emerald-100 px-1.5 text-emerald-700" title={m.meta.originalDraft ? `Original draft: ${m.meta.originalDraft}` : undefined}>grammar polished</span>}
                        {m.meta?.simulated && <span className="rounded bg-violet-100 px-1 text-violet-700">simulated</span>}
                      </div>
                      <div
                        className={cn(
                          "whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm",
                          !out && "rounded-tl-md bg-white text-slate-800 ring-1 ring-slate-200",
                          out && !manual && "rounded-tr-md bg-emerald-600 text-white",
                          out && manual && "rounded-tr-md bg-slate-900 text-white",
                        )}
                      >
                        <WaText text={m.content} />
                      </div>
                      {out && m.delivery && m.delivery !== "sent" && (
                        <p className={cn("mt-1 text-right text-[11px]", m.delivery === "failed" ? "text-rose-600" : "text-slate-400")} title={m.meta?.deliveryError}>
                          {DELIVERY_LABEL[m.delivery] ?? m.delivery}
                        </p>
                      )}
                      {m.meta?.error && <p className="mt-1 text-right text-[11px] text-amber-600" title={m.meta.error}>Used offline fallback</p>}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="space-y-2 border-t border-slate-200 bg-white p-3 sm:p-4">
              {thread.kind !== "owner" && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  <span className="shrink-0 text-[11px] font-medium text-slate-400">Quick fill:</span>
                  {quickReplyChips.map((chip, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setDraft(chip)}
                      className="max-w-60 shrink-0 truncate rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                      title={chip}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex items-center justify-between text-xs text-slate-500">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={autoPolish}
                    onChange={(e) => setAutoPolish(e.target.checked)}
                    className="size-3.5 accent-emerald-600"
                  />
                  Automatically fix grammar and polish into natural human wording before sending
                </label>
                <button
                  type="button"
                  onClick={polishDraft}
                  disabled={!draft.trim() || polishing}
                  className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline disabled:opacity-40"
                >
                  {polishing ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />} Preview polish
                </button>
              </div>
              <div className="flex items-end gap-2">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  rows={2}
                  placeholder={thread.kind === "owner" ? `Use Talk to ${assistantName} to give commands...` : `Write to ${thread.name || "this contact"} (rough notes welcome)...`}
                  className="max-h-40 min-h-12 flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none transition focus:border-emerald-400 focus:bg-white focus:ring-4 focus:ring-emerald-100"
                />
                <button onClick={() => void send()} disabled={busy || !draft.trim()} className={cn(btn.primary, "h-12")}>
                  {busy ? <Loader2 className="animate-spin" /> : <Send />} Send
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {notice && (
        <div className="absolute bottom-24 left-1/2 z-40 -translate-x-1/2 animate-fade-in rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg">
          {notice}
        </div>
      )}
    </div>
  );
}
