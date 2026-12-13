"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BrainCircuit,
  CalendarDays,
  Check,
  ChevronDown,
  Copy,
  CornerUpLeft,
  Heart,
  Laugh,
  Loader2,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Search,
  SendHorizontal,
  Smile,
  ThumbsUp,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { Avatar } from "./ui";
import { CHAT_ICON, CHAT_NOTE_ORDER, CHAT_PILL, chatDayLabel, type ChatNoteKind } from "./chat-notes";
import { cn } from "@/lib/utils";
import { CHAT_SEEN_KEY, REACTION_KINDS, dataUrlToBlob, shrinkImage, type ReactionKind } from "@/lib/chat-client";
import { MAX_CHAT_FILE_BYTES } from "@/lib/chat-limits";
import { readLocal, writeLocal } from "@/lib/storage";
import { useDialogDismiss } from "./useDialogDismiss";

export type ChatMessage = {
  id: number;
  authorKind: "member" | "owner" | "chitti";
  memberId: number | null;
  name: string;
  role: string;
  content: string;
  kind: "chat" | "note";
  createdAt: string;
  replyTo: { id: number; name: string; content: string; hasImage: boolean; hasFile: boolean; fileName: string | null; fileMime: string | null } | null;
  hasFile: boolean;
  hasImage: boolean;
  fileName: string | null;
  fileMime: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  pinnedAt: string | null;
  reactions: { kind: ReactionKind; count: number; mine: boolean }[];
};
export type ChatRoster = { id: number | null; kind: ChatMessage["authorKind"]; name: string; role: string; avatar: string | null };
export type ChatNote = {
  id: number;
  kind: ChatNoteKind;
  text: string;
  taskId: number | null;
  taskTitle: string | null;
  memberId: number | null;
  memberName: string;
  createdAt: string;
  /** For an away memory: the day the person is away (YYYY-MM-DD in the owner's timezone). */
  date: string | null;
};
export type ChatViewer = { kind: "owner" | "member"; id: number | null; name: string; role: string };

const POLL_MS = 5000;
const EDIT_WINDOW_MS = 15 * 60_000;

const REACTION_ICON: Record<ReactionKind, LucideIcon> = { thumbs_up: ThumbsUp, heart: Heart, laugh: Laugh, check: Check };
const REACTION_COLOR: Record<ReactionKind, string> = {
  thumbs_up: "text-sky-600",
  heart: "text-rose-500",
  laugh: "text-amber-500",
  check: "text-emerald-600",
};

const NOTE_LABEL: Record<ChatNoteKind, string> = {
  blocker: "Blocked",
  question: "Asked you",
  away: "Away",
  done: "Says done",
  progress: "In progress",
};
const NOTE_STYLE = Object.fromEntries(CHAT_NOTE_ORDER.map((k) => [k, { icon: CHAT_ICON[k], tone: CHAT_PILL[k], label: NOTE_LABEL[k] }])) as Record<
  ChatNoteKind,
  { icon: LucideIcon; tone: string; label: string }
>;

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const dateOf = (iso: string) => new Date(iso).toDateString();
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return "Today";
  if (d.toDateString() === new Date(Date.now() - 86_400_000).toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
};

type Optimistic = { key: string; text: string; fileLabel: string | null; replyTo: ChatMessage["replyTo"] };

/**
 * The agency's one conversation, shared by the dashboard (cookie) and every teammate's portal
 * (token in the URL); only the endpoints differ. Each line shows who wrote it and their job
 * title. People can answer, edit, withdraw, react to and illustrate a line; the owner can pin
 * one for everyone. Chitti is not a speaker here: it reads and remembers (the "noticed" list).
 */
export default function TeamChat({
  loadUrl,
  actionBase,
  imageBase,
  notesUrl,
  notifyDefault = false,
  viewer,
  compact = false,
}: {
  loadUrl: string;
  /** `actionBase + id` is the message's PATCH endpoint; `imageBase + id` serves its file. */
  actionBase: string;
  imageBase: string;
  /** The dashboard alone shows what Chitti noticed and lets the owner note it. */
  notesUrl?: string;
  /** Whether the owner's posts also go to the team on WhatsApp by default (Settings). */
  notifyDefault?: boolean;
  viewer: ChatViewer;
  /** The portal has less room: no side column, tighter spacing. */
  compact?: boolean;
}) {
  const actionUrl = (id: number) => `${actionBase}${id}`;
  const imageUrl = (id: number) => `${imageBase}${id}`;
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [roster, setRoster] = useState<ChatRoster[]>([]);
  const [notes, setNotes] = useState<ChatNote[] | null>(null);
  const [draft, setDraft] = useState("");
  const [attach, setAttach] = useState<{ blob: Blob; name: string; thumb: string | null } | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [editText, setEditText] = useState("");
  const [optimistic, setOptimistic] = useState<Optimistic[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [menuId, setMenuId] = useState<number | null>(null);
  const [pickerId, setPickerId] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<ChatMessage | null>(null);
  const [showJump, setShowJump] = useState(false);
  const [notify, setNotify] = useState(notifyDefault);
  const [shareNote, setShareNote] = useState<string | null>(null);
  /** Kept in state so the edit window is checked against a clock the compiler can see is stable during a render. */
  const [now, setNow] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stickToBottom = useRef(true);
  /** The last line this browser had read when the chat opened; null until known (set after mount). */
  const [seenAtOpen, setSeenAtOpen] = useState<number | null>(null);
  const lastId = useMemo(() => messages?.reduce((max, m) => Math.max(max, m.id), 0) ?? 0, [messages]);

  useDialogDismiss(menuId !== null, () => setMenuId(null));
  useDialogDismiss(pickerId !== null, () => setPickerId(null));
  useDialogDismiss(lightbox !== null, () => setLightbox(null));

  useEffect(() => {
    // The divider between read and unread is drawn from what this browser had read when the
    // chat opened; read after mount so server and client markup agree.
    void Promise.resolve().then(() => setSeenAtOpen(Number(readLocal(CHAT_SEEN_KEY)) || 0));
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => setNow(Date.now()));
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const applyMessage = useCallback((next: ChatMessage) => {
    setMessages((prev) => (prev ? prev.map((m) => (m.id === next.id ? next : m)) : prev));
  }, []);

  const load = useCallback(
    async (since: number) => {
      try {
        const res = await fetch(`${loadUrl}${since ? `?since=${since}` : ""}`, { cache: "no-store" });
        if (!res.ok) throw new Error("Could not load the chat");
        const data = (await res.json()) as { messages: ChatMessage[]; roster: ChatRoster[] | null; notes?: ChatNote[] | null };
        if (data.roster) setRoster(data.roster);
        if (data.notes) setNotes(data.notes);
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
    if (!el) return;
    if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    } else if (messages?.length) {
      void Promise.resolve().then(() => setShowJump(true));
    }
  }, [messages, optimistic]);

  // Remember the last line read, so the sidebar and the portal tab can count what is new.
  useEffect(() => {
    if (!lastId || !stickToBottom.current || document.visibilityState !== "visible") return;
    if (Number(readLocal(CHAT_SEEN_KEY) || 0) >= lastId) return;
    writeLocal(CHAT_SEEN_KEY, String(lastId));
  }, [lastId, messages]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stickToBottom.current = atBottom;
    if (atBottom) setShowJump(false);
  };

  const jumpToLatest = () => {
    stickToBottom.current = true;
    setShowJump(false);
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  async function send() {
    const text = draft.trim();
    if ((!text && !attach) || optimistic.length > 0) return;
    const key = `local-${Date.now()}`;
    const file = attach;
    const quote = replyTo;
    setOptimistic((list) => [
      ...list,
      {
        key,
        text,
        fileLabel: file ? (file.thumb ? "Photo" : file.name) : null,
        replyTo: quote
          ? { id: quote.id, name: quote.name, content: quote.content, hasImage: quote.hasImage, hasFile: quote.hasFile, fileName: quote.fileName, fileMime: quote.fileMime }
          : null,
      },
    ]);
    setError(null);
    stickToBottom.current = true;
    setDraft("");
    setAttach(null);
    setReplyTo(null);
    if (inputRef.current) inputRef.current.style.height = "";
    try {
      const form = new FormData();
      form.set("text", text);
      if (file) form.set("file", file.blob, file.name);
      if (quote) form.set("replyToId", String(quote.id));
      if (viewer.kind === "owner") form.set("notify", String(notify));
      const res = await fetch(loadUrl, { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as {
        message?: ChatMessage;
        error?: string;
        notified?: { sent: number; delivered: number; reason?: string } | null;
      };
      if (!res.ok || !data.message) throw new Error(data.error || "Message not sent");
      setMessages((prev) => [...(prev ?? []), data.message as ChatMessage].slice(-500));
      if (data.notified) {
        const n = data.notified;
        setShareNote(
          n.delivered > 0
            ? `Shared on WhatsApp with ${n.delivered} of ${n.sent} teammate${n.sent === 1 ? "" : "s"}`
            : `Not shared on WhatsApp: ${n.reason ?? "WhatsApp is not connected"}`,
        );
        window.setTimeout(() => setShareNote(null), 6000);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Message not sent");
      // Give the person back what they wrote so a failed send is never a lost thought.
      setDraft(text);
      setAttach(file);
      setReplyTo(quote);
    } finally {
      setOptimistic((list) => list.filter((o) => o.key !== key));
    }
  }

  async function act(m: ChatMessage, body: Record<string, unknown>) {
    setBusyId(m.id);
    setError(null);
    try {
      const res = await fetch(actionUrl(m.id), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as { message?: ChatMessage; pinnedId?: number | null; error?: string };
      if (!res.ok) throw new Error(data.error || "That did not work");
      if (data.message) applyMessage(data.message);
      if (body.action === "pin" || body.action === "unpin") {
        // Only one line is pinned at a time; the server lifted the previous one.
        const pinnedId = body.action === "pin" ? m.id : null;
        setMessages((prev) => (prev ? prev.map((x) => (x.pinnedAt && x.id !== pinnedId ? { ...x, pinnedAt: null } : x)) : prev));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work");
    } finally {
      setBusyId(null);
      setMenuId(null);
    }
  }

  async function toggleReaction(m: ChatMessage, kind: ReactionKind) {
    const mine = m.reactions.find((r) => r.kind === kind)?.mine ?? false;
    setPickerId(null);
    await act(m, { action: "react", kind, on: !mine });
  }

  async function saveEdit() {
    if (!editing) return;
    const text = editText.trim();
    if (!text) return;
    setEditing(null);
    await act(editing, { action: "edit", text });
  }

  async function onPickFile(picked: File | undefined) {
    if (!picked) return;
    setAttaching(true);
    setError(null);
    try {
      if (picked.type.startsWith("image/")) {
        // Photos still travel small: the browser shrinks them before they leave.
        const shrunk = await shrinkImage(picked);
        if (!shrunk) throw new Error("That photo could not be read. Try a JPG or PNG.");
        setAttach({ blob: dataUrlToBlob(shrunk), name: picked.name || "photo.jpg", thumb: shrunk });
      } else {
        if (picked.size > MAX_CHAT_FILE_BYTES) {
          throw new Error(`That file is too large — the limit is ${Math.round(MAX_CHAT_FILE_BYTES / 1024 / 1024)} MB.`);
        }
        setAttach({ blob: picked, name: picked.name || "attachment", thumb: null });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "That file could not be attached");
    } finally {
      setAttaching(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  /** What to call the attachment on a line: the sender's file name, or a word for the kind. */
  const attachmentLabel = (m: { fileName?: string | null; fileMime?: string | null; hasImage?: boolean }) =>
    m.fileName ||
    (m.hasImage ? "Photo" : m.fileMime?.startsWith("video/") ? "Video" : m.fileMime?.startsWith("audio/") ? "Audio" : "File");

  async function noteIt(id: number) {
    if (!notesUrl) return;
    setNotes((list) => (list ? list.filter((n) => n.id !== id) : list));
    await fetch(notesUrl, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
  }

  const isMine = (m: ChatMessage) => m.authorKind === viewer.kind && (m.authorKind !== "member" || m.memberId === viewer.id);
  const canEdit = (m: ChatMessage) => !m.deletedAt && isMine(m) && (viewer.kind === "owner" || now - Date.parse(m.createdAt) < EDIT_WINDOW_MS);
  const canDelete = (m: ChatMessage) => !m.deletedAt && (viewer.kind === "owner" || isMine(m));

  const needle = search.trim().toLowerCase();
  const visible = useMemo(() => {
    if (!messages) return null;
    if (!needle) return messages;
    return messages.filter((m) => m.content.toLowerCase().includes(needle) || m.name.toLowerCase().includes(needle));
  }, [messages, needle]);
  const pinned = messages?.find((m) => m.pinnedAt && !m.deletedAt) ?? null;
  const sortedNotes = notes ? [...notes].sort((a, b) => CHAT_NOTE_ORDER.indexOf(a.kind) - CHAT_NOTE_ORDER.indexOf(b.kind)) : null;
  const awayByMember = new Map<number, string>();
  for (const n of notes ?? []) if (n.kind === "away" && n.memberId !== null && n.date) awayByMember.set(n.memberId, n.date);
  const localToday = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();
  const byId = new Map(roster.map((r) => [r.id, r]));

  const scrollTo = (id: number) => {
    const el = document.getElementById(`chat-m-${id}`);
    if (el) {
      stickToBottom.current = false;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("ring-2", "ring-brand-300");
      window.setTimeout(() => el.classList.remove("ring-2", "ring-brand-300"), 1600);
    }
  };

  return (
    <div className={cn("grid min-h-0 gap-4", compact ? "grid-cols-1" : "lg:grid-cols-[minmax(0,1fr)_250px]")}>
      {/* The card is capped to the viewport: the message list scrolls inside it and the composer stays in reach. */}
      <div
        className={cn(
          "relative flex min-h-[360px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm",
          compact ? "max-h-[calc(100dvh-9rem)]" : "max-h-[calc(100dvh-13rem)]",
        )}
      >
        {/* Toolbar */}
        <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
          <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800">{compact ? "Team chat" : "Everyone in one conversation"}</p>
          <label className="relative block">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search"
              aria-label="Search this chat"
              className={cn(
                "w-24 rounded-full border border-slate-200 bg-slate-50/70 py-1 pl-7 pr-2 text-[12px] text-slate-700 outline-none transition focus:w-40 focus:border-brand-300 focus:bg-white sm:w-28 sm:focus:w-44",
                search && "w-40 border-brand-300 bg-white sm:w-44",
              )}
            />
          </label>
        </div>

        {/* The one line the owner pinned */}
        {pinned && (
          <button
            type="button"
            onClick={() => scrollTo(pinned.id)}
            className="flex items-start gap-2 border-b border-brand-100 bg-brand-50/70 px-3 py-2 text-left transition hover:bg-brand-50"
          >
            <Pin className="mt-0.5 size-3.5 shrink-0 text-brand-600" />
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-brand-700">Pinned · {pinned.name}</span>
              <span className="block truncate text-[12px] text-slate-700">{pinned.hasFile && !pinned.content ? attachmentLabel(pinned) : pinned.content}</span>
            </span>
            {viewer.kind === "owner" && (
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  void act(pinned, { action: "unpin" });
                }}
                className="rounded p-1 text-brand-500 hover:bg-brand-100"
                aria-label="Unpin"
              >
                <PinOff className="size-3.5" />
              </span>
            )}
          </button>
        )}

        <div ref={listRef} onScroll={onScroll} className="relative min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3 sm:px-4">
          {messages === null && (
            <div className="flex items-center justify-center py-16 text-slate-400">
              <Loader2 className="size-4 animate-spin" /> <span className="ml-2 text-xs">Loading the chat…</span>
            </div>
          )}
          {messages?.length === 0 && (
            <div className="px-4 py-14 text-center">
              <p className="text-sm font-semibold text-slate-800">Nothing said yet</p>
              <p className="mt-1 text-xs text-slate-500">Say good morning to the team. Everyone is here from their portal link.</p>
            </div>
          )}
          {visible?.length === 0 && messages && messages.length > 0 && (
            <p className="py-10 text-center text-xs text-slate-400">No line matches “{search}”.</p>
          )}
          {visible?.map((m, i, list) => {
            const prev = list[i - 1];
            const newDay = !prev || dateOf(prev.createdAt) !== dateOf(m.createdAt);
            const unread = seenAtOpen !== null && seenAtOpen > 0 && m.id > seenAtOpen && (!prev || prev.id <= seenAtOpen);
            const mine = isMine(m);
            const grouped =
              prev && !newDay && !needle && prev.authorKind === m.authorKind && prev.name === m.name && prev.kind === "chat" && m.kind === "chat" && !m.replyTo && !prev.replyTo && !m.hasFile && !prev.hasFile && !m.deletedAt && Date.parse(m.createdAt) - Date.parse(prev.createdAt) < 5 * 60_000;
            // Separators are blocks of their own, above the row, never inside its flex line.
            const rules = (
              <>
                {newDay && <DayRule label={dayLabel(m.createdAt)} />}
                {unread && <UnreadRule />}
              </>
            );
            if (m.kind === "note") {
              return (
                <div key={m.id} className="py-1.5 text-center">
                  {rules}
                  <p className="mx-auto inline-block rounded-full bg-brand-50/70 px-3 py-1 text-[11px] text-brand-800">{m.content}</p>
                </div>
              );
            }
            const menuOpen = menuId === m.id;
            const isEditing = editing?.id === m.id;
            const canAct = m.kind === "chat" && !m.deletedAt;
            // A menu near the end of the list opens upwards, so the scroll box never cuts it off.
            const menuUp = i >= list.length - 3;
            const menu = canAct && menuOpen && (
              <div
                className={cn(
                  "absolute z-30 w-48 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-left shadow-lg",
                  menuUp ? "bottom-full mb-1" : "top-full mt-1",
                  mine ? "right-0" : "left-0",
                )}
              >
                <MenuItem
                  icon={CornerUpLeft}
                  onClick={() => {
                    setReplyTo(m);
                    setMenuId(null);
                    inputRef.current?.focus();
                  }}
                >
                  Reply
                </MenuItem>
                <MenuItem
                  icon={Smile}
                  onClick={() => {
                    setPickerId(m.id);
                    setMenuId(null);
                  }}
                >
                  React
                </MenuItem>
                {m.content && (
                  <MenuItem
                    icon={Copy}
                    onClick={() => {
                      void navigator.clipboard?.writeText(m.content).catch(() => null);
                      setMenuId(null);
                    }}
                  >
                    Copy text
                  </MenuItem>
                )}
                {canEdit(m) && (
                  <MenuItem
                    icon={Pencil}
                    onClick={() => {
                      setEditText(m.content);
                      setEditing(m);
                      setMenuId(null);
                    }}
                  >
                    Edit
                  </MenuItem>
                )}
                {viewer.kind === "owner" && (
                  <MenuItem onClick={() => void act(m, { action: m.pinnedAt ? "unpin" : "pin" })} icon={m.pinnedAt ? PinOff : Pin}>
                    {m.pinnedAt ? "Unpin for everyone" : "Pin for everyone"}
                  </MenuItem>
                )}
                {canDelete(m) && (
                  <MenuItem
                    danger
                    icon={Trash2}
                    onClick={() => {
                      if (window.confirm("Delete this message?")) void act(m, { action: "delete" });
                      else setMenuId(null);
                    }}
                  >
                    Delete
                  </MenuItem>
                )}
              </div>
            );
            return (
              <Fragment key={m.id}>
                {rules}
                <div id={`chat-m-${m.id}`} className={cn("group relative flex gap-2 rounded-lg transition sm:gap-2.5", mine && "flex-row-reverse")}>
                  <div className={cn("shrink-0", grouped && "invisible")}>
                    {m.authorKind === "chitti" ? (
                      // No logo on Chitti's lines: the name above the bubble is enough.
                      <span aria-hidden className="block size-8" />
                    ) : (
                      <Avatar name={m.name} src={byId.get(m.memberId)?.avatar ?? null} size="sm" />
                    )}
                  </div>
                  <div className={cn("relative min-w-0 max-w-[85%] sm:max-w-[80%]", mine && "text-right")}>
                    {!grouped && (
                      <p className={cn("mb-0.5 flex items-center gap-1.5 text-[11px]", mine && "justify-end")}>
                        <span className={cn("shrink-0 font-semibold", m.authorKind === "chitti" ? "text-brand-700" : "text-slate-800")}>{mine ? "You" : m.name}</span>
                        {m.role && <span className="min-w-0 truncate text-slate-400">· {m.role}</span>}
                        <span className="shrink-0 text-slate-300">{timeOf(m.createdAt)}</span>
                        {canAct && (
                          <button
                            type="button"
                            onClick={() => setMenuId(menuOpen ? null : m.id)}
                            className={cn("-mr-1 rounded p-0.5 text-slate-300 transition hover:bg-slate-100 hover:text-slate-600", menuOpen && "bg-slate-100 text-slate-600")}
                            aria-label="Message actions"
                            aria-expanded={menuOpen}
                          >
                            <MoreHorizontal className="size-3.5" />
                          </button>
                        )}
                      </p>
                    )}
                    {m.replyTo && (
                      <button
                        type="button"
                        onClick={() => scrollTo(m.replyTo?.id ?? 0)}
                        className={cn("mb-1 flex max-w-full items-center gap-1.5 rounded-lg border-l-2 border-brand-300 bg-slate-50 px-2 py-1 text-left text-[11px] text-slate-500", mine && "ml-auto")}
                      >
                        <CornerUpLeft className="size-3 shrink-0 text-brand-400" />
                        <span className="shrink-0 font-semibold text-slate-600">{m.replyTo.name}</span>
                        <span className="truncate">{m.replyTo.content || (m.replyTo.hasFile ? attachmentLabel(m.replyTo) : "This message was removed")}</span>
                      </button>
                    )}
                    <div
                      className={cn(
                        "inline-block max-w-full rounded-2xl px-3.5 py-2 text-left text-[13px] leading-relaxed",
                        mine ? "bg-brand-600 text-white" : m.authorKind === "chitti" ? "bg-brand-50 text-brand-950" : "bg-slate-100 text-slate-800",
                        grouped ? "mt-0.5" : "",
                        m.deletedAt && "italic opacity-70",
                        // A grouped line has no header, so the bubble itself is the way to its menu.
                        grouped && canAct && !isEditing && "cursor-pointer",
                      )}
                      onClick={grouped && canAct && !isEditing ? () => setMenuId(menuOpen ? null : m.id) : undefined}
                    >
                      {isEditing ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void saveEdit();
                          }}
                          className="w-64 max-w-full text-left"
                        >
                          <textarea
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            autoFocus
                            rows={3}
                            className="w-full resize-none rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[13px] text-slate-800 outline-none focus:border-brand-400"
                          />
                          <div className="mt-1.5 flex justify-end gap-1.5">
                            <button type="button" onClick={() => setEditing(null)} className="rounded-md px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100">
                              Cancel
                            </button>
                            <button type="submit" disabled={!editText.trim() || busyId === m.id} className="rounded-md bg-brand-600 px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40">
                              Save
                            </button>
                          </div>
                        </form>
                      ) : m.deletedAt ? (
                        "This message was removed"
                      ) : (
                        <>
                          {m.hasImage && (
                            <button type="button" onClick={() => setLightbox(m)} className="mb-1.5 block overflow-hidden rounded-xl bg-slate-200" aria-label="Open photo">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={imageUrl(m.id)} alt="" loading="lazy" className="max-h-80 min-w-[160px] max-w-full object-cover" />
                            </button>
                          )}
                          {m.fileMime?.startsWith("video/") && (
                            <video src={imageUrl(m.id)} controls preload="metadata" className="mb-1.5 max-h-80 max-w-full rounded-xl bg-black" />
                          )}
                          {m.fileMime?.startsWith("audio/") && (
                            <audio src={imageUrl(m.id)} controls className="mb-1.5 w-64 max-w-full" />
                          )}
                          {m.hasFile && !m.hasImage && !m.fileMime?.startsWith("video/") && !m.fileMime?.startsWith("audio/") && (
                            <a
                              href={imageUrl(m.id)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mb-1.5 flex max-w-[280px] items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left shadow-2xs transition hover:border-brand-300"
                            >
                              <Paperclip className="size-4 shrink-0 text-brand-600" />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-medium text-slate-700">{m.fileName || "Attachment"}</span>
                                <span className="block text-[11px] text-slate-400">Open file</span>
                              </span>
                            </a>
                          )}
                          {m.content && <span className="whitespace-pre-wrap break-words">{m.content}</span>}
                          {m.editedAt && <span className={cn("ml-1.5 text-[10px]", mine ? "text-white/60" : "text-slate-400")}>edited</span>}
                        </>
                      )}
                    </div>
                    {(m.reactions.some((r) => r.count > 0) || pickerId === m.id) && !m.deletedAt && (
                      <div className={cn("mt-1 flex flex-wrap items-center gap-1", mine && "justify-end")}>
                        {m.reactions
                          .filter((r) => r.count > 0)
                          .map((r) => {
                            const Icon = REACTION_ICON[r.kind];
                            return (
                              <button
                                key={r.kind}
                                type="button"
                                onClick={() => void toggleReaction(m, r.kind)}
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition",
                                  r.mine ? "border-brand-300 bg-brand-50 text-brand-800" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300",
                                )}
                                aria-label={`${r.kind}: ${r.count}`}
                              >
                                <Icon className={cn("size-3", r.mine ? REACTION_COLOR[r.kind] : "text-slate-400")} />
                                {r.count}
                              </button>
                            );
                          })}
                        {pickerId === m.id && (
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-slate-200 bg-white p-0.5 shadow-sm">
                            {REACTION_KINDS.map((k) => {
                              const Icon = REACTION_ICON[k];
                              return (
                                <button key={k} type="button" onClick={() => void toggleReaction(m, k)} className="rounded-full p-1 hover:bg-slate-100" aria-label={`React ${k}`}>
                                  <Icon className={cn("size-3.5", REACTION_COLOR[k])} />
                                </button>
                              );
                            })}
                          </span>
                        )}
                      </div>
                    )}
                    {menu}
                  </div>
                </div>
              </Fragment>
            );
          })}
          {optimistic.map((o) => (
            <div key={o.key} className="flex flex-row-reverse gap-2.5 opacity-70">
              <Avatar name={viewer.name} src={null} size="sm" />
              <div className="max-w-[85%] text-right">
                <p className="mb-0.5 text-[11px] text-slate-400">You</p>
                <div className="inline-block rounded-2xl bg-brand-600 px-3.5 py-2 text-left text-[13px] text-white">
                  {o.fileLabel && <span className="mb-1 block text-[11px] text-white/70">{o.fileLabel}</span>}
                  {o.text && <span className="whitespace-pre-wrap break-words">{o.text}</span>}
                  <Loader2 className="ml-1.5 inline size-3 animate-spin text-white/60" />
                </div>
              </div>
            </div>
          ))}
        </div>

        {showJump && (
          <button
            type="button"
            onClick={jumpToLatest}
            className="absolute bottom-24 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg transition hover:bg-slate-800"
          >
            <ChevronDown className="size-3.5" /> New messages
          </button>
        )}

        {/* Composer */}
        {(replyTo || attach) && (
          <div className="flex items-center gap-2 border-t border-slate-100 bg-slate-50/80 px-3 py-2 text-[12px]">
            {attach ? (
              <>
                {attach.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={attach.thumb} alt="" className="size-9 rounded-md object-cover" />
                ) : (
                  <span className="grid size-9 place-items-center rounded-md bg-slate-100 text-slate-500">
                    <Paperclip className="size-4" />
                  </span>
                )}
                <span className="flex-1 truncate text-slate-600">{attach.thumb ? "Photo attached" : attach.name}</span>
                <button type="button" onClick={() => setAttach(null)} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label="Remove attachment">
                  <X className="size-3.5" />
                </button>
              </>
            ) : replyTo ? (
              <>
                <CornerUpLeft className="size-3.5 shrink-0 text-brand-500" />
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-semibold text-slate-700">{replyTo.name}</span> <span className="text-slate-500">{replyTo.content || (replyTo.hasFile ? attachmentLabel(replyTo) : "This message was removed")}</span>
                </span>
                <button type="button" onClick={() => setReplyTo(null)} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label="Cancel reply">
                  <X className="size-3.5" />
                </button>
              </>
            ) : null}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className="flex items-end gap-1.5 border-t border-slate-100 p-2.5"
        >
          <input ref={fileRef} type="file" className="hidden" onChange={(e) => void onPickFile(e.target.files?.[0])} />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={attaching || optimistic.length > 0}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-brand-600 disabled:opacity-40"
            aria-label="Attach a file"
            title="Attach a file"
          >
            {attaching ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" />}
          </button>
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              // Grow with the text up to a point, instead of scrolling inside a one line box.
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            rows={1}
            placeholder={`Message the team as ${viewer.name.split(" ")[0]}…`}
            aria-label="Message the team"
            className="max-h-40 min-h-[2.5rem] flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-[13px] text-slate-800 outline-none transition focus:border-brand-400 focus:bg-white"
          />
          <button
            type="submit"
            disabled={optimistic.length > 0 || (!draft.trim() && !attach)}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-600 text-white shadow-[0_1px_2px_rgba(106,84,230,0.28)] transition hover:bg-brand-700 disabled:opacity-40"
            aria-label="Send"
          >
            {optimistic.length > 0 ? <Loader2 className="size-4 animate-spin" /> : <SendHorizontal className="size-4" />}
          </button>
        </form>
        {viewer.kind === "owner" && (
          <div className="flex items-center gap-2 border-t border-slate-50 px-3 pb-2 pt-1.5 text-[11px] text-slate-500">
            <button
              type="button"
              role="switch"
              aria-checked={notify}
              onClick={() => setNotify((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full px-1 py-0.5 transition hover:text-slate-700"
            >
              <span className={cn("relative h-4 w-7 rounded-full transition", notify ? "bg-brand-600" : "bg-slate-300")}>
                <span className={cn("absolute top-0.5 size-3 rounded-full bg-white shadow-sm transition-all", notify ? "left-3.5" : "left-0.5")} />
              </span>
              Also send to the team on WhatsApp
            </button>
            {shareNote && <span className="ml-auto truncate text-brand-700">{shareNote}</span>}
          </div>
        )}
        {error && (
          <p className="flex items-center gap-2 px-3 pb-2 text-[11px] text-rose-600">
            {error}
            <button type="button" onClick={() => setError(null)} className="underline" aria-label="Dismiss error">
              Dismiss
            </button>
          </p>
        )}
      </div>

      {!compact && (
        <aside className="hidden max-h-[calc(100dvh-13rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white lg:block">
          {notesUrl && (
            <section className="border-b border-slate-100">
              <p className="flex items-center gap-1.5 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-brand-700">
                <BrainCircuit className="size-3.5" /> Chitti noticed
              </p>
              {sortedNotes === null && <p className="px-3 pb-3 text-[12px] text-slate-400">Reading the chat…</p>}
              {sortedNotes?.length === 0 && (
                <p className="px-3 pb-3 text-[12px] leading-snug text-slate-500">Nothing waiting from the chat. Blockers, questions for you, days off and work called done will show here.</p>
              )}
              {sortedNotes?.map((n) => {
                const style = NOTE_STYLE[n.kind];
                return (
                  <div key={n.id} className="flex items-start gap-2 px-3 py-2">
                    <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full ring-1", style.tone)}>
                      <style.icon className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-slate-500">
                        {style.label} · {n.memberName.split(" ")[0]}
                        {n.kind === "away" && n.date ? ` · ${chatDayLabel(n.date, localToday)}` : ""}
                        {n.taskTitle ? ` · ${n.taskTitle}` : ""}
                      </p>
                      <p className="mt-0.5 line-clamp-3 text-[12px] leading-snug text-slate-700">{n.text}</p>
                      <p className="mt-1 text-[10px] text-slate-400">{dayLabel(n.createdAt) === "Today" ? timeOf(n.createdAt) : dayLabel(n.createdAt)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void noteIt(n.id)}
                      className="shrink-0 rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 transition hover:border-brand-300 hover:text-brand-700"
                    >
                      Noted
                    </button>
                  </div>
                );
              })}
            </section>
          )}
          <p className="border-b border-slate-100 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">In the chat</p>
          <ul className="divide-y divide-slate-100">
            {roster.map((p) => (
              <li key={`${p.kind}-${p.id ?? p.name}`} className="flex items-center gap-2.5 px-3 py-2">
                <Avatar name={p.name} src={p.avatar} />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-slate-800">{p.name}</span>
                  {p.id !== null && awayByMember.has(p.id) ? (
                    <span className="flex items-center gap-1 truncate text-[11px] font-medium text-sky-700" title="Said in the team chat">
                      <CalendarDays className="size-3 shrink-0" />
                      <span className="truncate">Away {chatDayLabel(awayByMember.get(p.id)!, localToday)}</span>
                    </span>
                  ) : (
                    <span className="block truncate text-[11px] text-slate-500">{p.role}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="px-3 py-2 text-[10px] leading-snug text-slate-400">
            Chitti reads this chat and remembers what matters: blockers, work called done, questions for you, days off. It never writes here.
          </p>
        </aside>
      )}

      {lightbox && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setLightbox(null)} role="dialog" aria-label="Photo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl(lightbox.id)} alt="" className="max-h-full max-w-full rounded-lg" onClick={(e) => e.stopPropagation()} />
          <button type="button" onClick={() => setLightbox(null)} className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon: Icon, children, onClick, danger }: { icon: LucideIcon; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] hover:bg-slate-50", danger ? "text-rose-600" : "text-slate-700")}>
      <Icon className="size-3.5" /> {children}
    </button>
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

function UnreadRule() {
  return (
    <div className="col-span-full my-2 flex items-center gap-3">
      <span className="h-px flex-1 bg-brand-200" />
      <span className="text-[10px] font-semibold uppercase tracking-wide text-brand-600">New messages</span>
      <span className="h-px flex-1 bg-brand-200" />
    </div>
  );
}
