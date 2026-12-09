"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, SendHorizontal, Sparkles } from "lucide-react";
import { Avatar, BrandMark } from "./ui";
import { cn } from "@/lib/utils";
import { CHAT_SEEN_KEY, CHITTI_SHORTCUTS, likelyForChitti } from "@/lib/chat-shortcuts";
import { readLocal, writeLocal } from "@/lib/storage";

export type ChatMessage = {
  id: number;
  authorKind: "member" | "owner" | "chitti";
  memberId: number | null;
  name: string;
  role: string;
  content: string;
  kind: "chat" | "note";
  createdAt: string;
};
export type ChatRoster = { id: number | null; kind: ChatMessage["authorKind"]; name: string; role: string; avatar: string | null };
export type ChatViewer = { kind: ChatMessage["authorKind"]; name: string; role: string };

const POLL_MS = 5000;

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const dateOf = (iso: string) => new Date(iso).toDateString();
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return "Today";
  if (d.toDateString() === new Date(Date.now() - 86_400_000).toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
};

/**
 * The agency's one conversation. Works the same on the dashboard (cookie) and in a
 * teammate's portal (token in the URL): only the two endpoints differ. Every line shows
 * who wrote it and their job title; Chitti's lines carry the logo.
 */
export default function TeamChat({
  loadUrl,
  postUrl,
  viewer,
  compact = false,
}: {
  loadUrl: string;
  postUrl: string;
  viewer: ChatViewer;
  /** The portal has less room: no roster column, tighter spacing. */
  compact?: boolean;
}) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [roster, setRoster] = useState<ChatRoster[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const lastId = useMemo(() => messages?.reduce((max, m) => Math.max(max, m.id), 0) ?? 0, [messages]);
  const shortcuts = CHITTI_SHORTCUTS[viewer.kind === "owner" ? "owner" : "member"];

  const load = useCallback(
    async (since: number) => {
      try {
        const res = await fetch(`${loadUrl}${since ? `?since=${since}` : ""}`, { cache: "no-store" });
        if (!res.ok) throw new Error("Could not load the chat");
        const data = (await res.json()) as { messages: ChatMessage[]; roster: ChatRoster[] | null };
        if (data.roster) setRoster(data.roster);
        setMessages((prev) => {
          if (!prev || !since) return data.messages;
          const have = new Set(prev.map((m) => m.id));
          return [...prev, ...data.messages.filter((m) => !have.has(m.id))].slice(-500);
        });
      } catch {
        // The next poll tries again; a blank chat is worse than a stale one.
      }
    },
    [loadUrl],
  );

  useEffect(() => {
    // The initial load and every poll go through the same async fetch; the first setState
    // happens after an await, which the lint rule cannot see through `load`.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(0);
  }, [load]);

  // New lines arrive on their own; the page never has to be reloaded. A tab nobody is
  // looking at stays quiet, and coming back refreshes at once.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void load(lastId);
    };
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [load, lastId]);

  // Follow the conversation only while the reader is already at the bottom.
  useEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, typing]);

  // Remember the last line read, so the sidebar and the portal tab can count what is new.
  useEffect(() => {
    if (!lastId || !stickToBottom.current || document.visibilityState !== "visible") return;
    if (Number(readLocal(CHAT_SEEN_KEY) || 0) >= lastId) return;
    writeLocal(CHAT_SEEN_KEY, String(lastId));
  }, [lastId, messages]);

  const onScroll = () => {
    const el = listRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  async function send(text = draft) {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setTyping(likelyForChitti(body));
    setError(null);
    stickToBottom.current = true;
    try {
      const res = await fetch(postUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: body }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: ChatMessage; reply?: ChatMessage | null; error?: string };
      if (!res.ok || !data.message) throw new Error(data.error || "Message not sent");
      setMessages((prev) => [...(prev ?? []), data.message as ChatMessage, ...(data.reply ? [data.reply] : [])].slice(-500));
      setDraft("");
      setSent(true);
      void load(lastId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Message not sent");
    } finally {
      setTyping(false);
      setSending(false);
    }
  }

  const people = roster.filter((r) => r.kind !== "owner" || r.name);
  const byId = new Map(roster.map((r) => [r.id, r]));

  return (
    <div className={cn("grid min-h-0 gap-4", compact ? "grid-cols-1" : "lg:grid-cols-[minmax(0,1fr)_220px]")}>
      <div className="flex min-h-[60vh] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div ref={listRef} onScroll={onScroll} className="flex-1 space-y-1 overflow-y-auto px-3 py-3 sm:px-4">
          {messages === null && (
            <div className="flex items-center justify-center py-16 text-slate-400">
              <Loader2 className="size-4 animate-spin" /> <span className="ml-2 text-xs">Loading the chat…</span>
            </div>
          )}
          {messages?.length === 0 && (
            <div className="px-2 py-6">
              <div className="flex gap-2.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white shadow-2xs ring-2 ring-white">
                  <BrandMark size={8} />
                </span>
                <div className="max-w-[90%]">
                  <p className="mb-0.5 flex items-baseline gap-1.5 text-[11px]">
                    <span className="font-semibold text-brand-700">Chitti</span>
                    <span className="text-slate-400">· Team assistant</span>
                  </p>
                  <div className="rounded-2xl bg-brand-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-brand-950">
                    <p>
                      Hi {viewer.name.split(" ")[0]}, I am Chitti and I keep the board for the team. Ask me how the team is doing, what is on
                      your plate, or for a review of any task. Tap a suggestion below to start.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
          {messages?.map((m, i) => {
            const prev = messages[i - 1];
            const newDay = !prev || dateOf(prev.createdAt) !== dateOf(m.createdAt);
            const mine = m.authorKind === viewer.kind && (m.authorKind !== "member" || m.name === viewer.name);
            const grouped =
              prev && !newDay && prev.authorKind === m.authorKind && prev.name === m.name && prev.kind === "chat" && m.kind === "chat" && Date.parse(m.createdAt) - Date.parse(prev.createdAt) < 5 * 60_000;
            if (m.kind === "note") {
              return (
                <div key={m.id} className="py-1.5 text-center">
                  {newDay && <DayRule label={dayLabel(m.createdAt)} />}
                  <p className="mx-auto inline-block rounded-full bg-brand-50/70 px-3 py-1 text-[11px] text-brand-800">{m.content}</p>
                </div>
              );
            }
            return (
              <div key={m.id} className={cn("flex gap-2.5", mine && "flex-row-reverse")}>
                {newDay && <DayRule label={dayLabel(m.createdAt)} />}
                <div className={cn("shrink-0", grouped && "invisible")}>
                  {m.authorKind === "chitti" ? (
                    <span className="grid size-9 place-items-center rounded-full bg-white shadow-2xs ring-2 ring-white">
                      <BrandMark size={8} />
                    </span>
                  ) : (
                    <Avatar name={m.name} src={byId.get(m.memberId)?.avatar ?? null} />
                  )}
                </div>
                <div className={cn("min-w-0 max-w-[85%]", mine && "text-right")}>
                  {!grouped && (
                    <p className={cn("mb-0.5 flex items-baseline gap-1.5 text-[11px]", mine && "justify-end")}>
                      <span className={cn("font-semibold", m.authorKind === "chitti" ? "text-brand-700" : "text-slate-800")}>{m.name}</span>
                      {m.role && <span className="text-slate-400">· {m.role}</span>}
                      <span className="text-slate-300">{timeOf(m.createdAt)}</span>
                    </p>
                  )}
                  <div
                    className={cn(
                      "whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed",
                      mine ? "bg-brand-600 text-white" : m.authorKind === "chitti" ? "bg-brand-50 text-brand-950" : "bg-slate-100 text-slate-800",
                      grouped ? "mt-0.5" : "",
                    )}
                  >
                    {m.authorKind === "chitti" ? <ChittiText text={m.content} /> : m.content}
                  </div>
                </div>
              </div>
            );
          })}
          {typing && (
            <div className="flex gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white shadow-2xs ring-2 ring-white">
                <BrandMark size={8} />
              </span>
              <div>
                <p className="mb-0.5 flex items-baseline gap-1.5 text-[11px]">
                  <span className="font-semibold text-brand-700">Chitti</span>
                  <span className="text-slate-400">· writing…</span>
                </p>
                <div className="flex items-center gap-1 rounded-2xl bg-brand-50 px-3.5 py-3">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="size-1.5 animate-bounce rounded-full bg-brand-400" style={{ animationDelay: `${i * 150}ms` }} />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {!sent && shortcuts.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto border-t border-slate-100 px-2.5 pt-2 [scrollbar-width:none]">
            {shortcuts.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => void send(q)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand-200 bg-brand-50/60 px-2.5 py-1 text-[11px] font-medium text-brand-700 transition hover:bg-brand-100 active:scale-[0.98] disabled:opacity-50"
              >
                <Sparkles className="size-3" />
                {q}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className="flex items-end gap-2 border-t border-slate-100 p-2.5"
        >
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            rows={1}
            placeholder={`Message the team as ${viewer.name.split(" ")[0]}… (Chitti answers when you mention it)`}
            aria-label="Message the team"
            className="max-h-40 min-h-[2.5rem] flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-[13px] text-slate-800 outline-none transition focus:border-brand-400 focus:bg-white"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-600 text-white shadow-[0_1px_2px_rgba(106,84,230,0.28)] transition hover:bg-brand-700 disabled:opacity-40"
            aria-label="Send"
          >
            {sending ? <Loader2 className="size-4 animate-spin" /> : <SendHorizontal className="size-4" />}
          </button>
        </form>
        {error && <p className="px-3 pb-2 text-[11px] text-rose-600">{error}</p>}
      </div>

      {!compact && (
        <aside className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white lg:block">
          <p className="border-b border-slate-100 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">In the chat</p>
          <ul className="divide-y divide-slate-100">
            {people.map((p) => (
              <li key={`${p.kind}-${p.id ?? p.name}`} className="flex items-center gap-2.5 px-3 py-2">
                {p.kind === "chitti" ? (
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white shadow-2xs ring-2 ring-white">
                    <BrandMark size={8} />
                  </span>
                ) : (
                  <Avatar name={p.name} src={p.avatar} />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-slate-800">{p.name}</span>
                  <span className="block truncate text-[11px] text-slate-500">{p.role}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="border-t border-slate-100 px-3 py-2 text-[10px] leading-snug text-slate-400">
            Everyone on the team is in this chat from their portal link. Chitti answers when mentioned.
          </p>
        </aside>
      )}
    </div>
  );
}

/**
 * Chitti's lines are plain text by design (no markdown, no emoji). The shape of the text
 * still carries meaning, so the layout gives it weight: a line ending in a colon is a label,
 * the lines under it are a list (until a blank line), everything else is a sentence.
 */
function ChittiText({ text }: { text: string }) {
  const lines = text.split("\n");
  // A line belongs to a list when the nearest line above it is a label or itself in the list.
  const inList = (i: number): boolean => {
    let j = i - 1;
    while (j >= 0 && !lines[j].trim()) j--;
    if (j < 0) return false;
    return lines[j].trim().endsWith(":") || inList(j);
  };
  return (
    <>
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <span key={i} className="block h-2" />;
        if (line.endsWith(":")) {
          return (
            <span key={i} className="block font-semibold text-brand-900">
              {line}
            </span>
          );
        }
        if (inList(i)) {
          return (
            <span key={i} className="relative block pl-3.5">
              <span className="absolute left-0.5 top-[0.65em] size-1.5 rounded-full bg-brand-300" />
              {line}
            </span>
          );
        }
        return (
          <span key={i} className="block">
            {line}
          </span>
        );
      })}
    </>
  );
}

function DayRule({ label }: { label: string }) {
  return (
    <div className="col-span-full my-2 flex items-center gap-3 first:mt-0">
      <span className="h-px flex-1 bg-slate-100" />
      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</span>
      <span className="h-px flex-1 bg-slate-100" />
    </div>
  );
}
