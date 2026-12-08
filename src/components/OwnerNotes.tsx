"use client";

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { BellRing, CalendarClock, CalendarPlus, Check, Loader2, NotebookPen, Pencil, Pin, PinOff, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "./Toast";
import { btn, inputCls, EmptyState } from "./ui";
import { cn } from "@/lib/utils";
import { formatNoteDate, NOTE_REMINDER_TIME as reminderHour } from "@/lib/note-dates";
import type { OwnerNote } from "@/lib/owner-notes";

type Filter = "open" | "pinned" | "dated" | "done" | "all";
type EditDraft = { id: number; title: string; body: string; tags: string; remindOn: string };

/** Today as "YYYY-MM-DD" in the browser's own calendar — the owner is looking at their own device. */
function localToday(at: Date = new Date()) {
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
}


/** The little "18 Feb" tag on a dated note: what will happen, or what already did. */
function reminderState(note: OwnerNote, today: string | null) {
  if (!note.remindOn) return null;
  if (note.remindedAt) return { tone: "done" as const, label: `Reminded · ${formatNoteDate(note.remindOn)}`, title: `Chitti sent you this reminder on ${new Date(note.remindedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` };
  if (today && note.remindOn === today) return { tone: "today" as const, label: `Today · ${formatNoteDate(note.remindOn)}`, title: `Chitti messages you with this note today at ${reminderHour}.` };
  if (today && note.remindOn < today) return { tone: "missed" as const, label: `Was ${formatNoteDate(note.remindOn)}`, title: "This date has passed and the reminder has not gone out yet — it goes out on the next scheduler pass." };
  return { tone: "soon" as const, label: formatNoteDate(note.remindOn), title: `Chitti will message you with this note on ${formatNoteDate(note.remindOn)} at ${reminderHour}.` };
}

const REMINDER_STYLE = {
  soon: "bg-brand-50 text-brand-700 ring-brand-200",
  today: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  missed: "bg-rose-50 text-rose-700 ring-rose-200",
  done: "bg-slate-100 text-slate-500 ring-slate-200",
};

const splitTags = (tags: string) =>
  tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

/** "Rahim wants a site\nfollow up in January" → title + body. */
function splitText(text: string) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  return { title: (lines[0] ?? "").trim(), body: lines.slice(1).join("\n").trim() };
}

function errText(err: unknown) {
  return err instanceof Error ? err.message : "Something went wrong.";
}

function absoluteDate(at: Date | string) {
  return new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function timeAgo(at: Date | string) {
  const minutes = Math.round((Date.now() - new Date(at).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function IconBtn({
  onClick,
  title,
  children,
  danger,
}: {
  onClick: () => void;
  title: string;
  children: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className={cn(
        "grid size-8 place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-800",
        danger && "hover:bg-rose-50 hover:text-rose-600",
      )}
    >
      {children}
    </button>
  );
}

/**
 * The owner's private notepad. Quick capture on top (first line = title), then the list with
 * search, filters and tags. Everything is optimistic-free and small: one fetch per change.
 */
export default function OwnerNotes({ initialNotes }: { initialNotes: OwnerNote[] }) {
  const [notes, setNotes] = useState(initialNotes);
  const [text, setText] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [remindDraft, setRemindDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("open");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  // Relative times depend on "now", so they are only shown after mount (no hydration mismatch).
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    void Promise.resolve().then(() => setMounted(true));
  }, []);

  const openCount = notes.filter((n) => !n.done).length;
  const pinnedCount = notes.filter((n) => n.pinned).length;
  const datedCount = notes.filter((n) => !n.done && n.remindOn).length;
  const doneCount = notes.length - openCount;

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of notes) for (const t of splitTags(n.tags)) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [notes]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((n) => {
      if (filter === "open" && n.done) return false;
      if (filter === "done" && !n.done) return false;
      if (filter === "pinned" && !n.pinned) return false;
      if (filter === "dated" && (n.done || !n.remindOn)) return false;
      if (activeTag && !splitTags(n.tags).some((t) => t.toLowerCase() === activeTag.toLowerCase())) return false;
      if (q && !`${n.title}\n${n.body}\n${n.tags}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [notes, filter, activeTag, query]);

  const filtersOpen = filter !== "open" || Boolean(activeTag) || Boolean(query.trim());

  async function add() {
    const { title, body } = splitText(text);
    if (!title) {
      toast("Write a few words first — the first line is the title.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/owner/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, body, tags: tagDraft, remindOn: remindDraft || null }),
      });
      const data = (await res.json().catch(() => ({}))) as { note?: OwnerNote; error?: string };
      if (!res.ok || !data.note) throw new Error(data.error || "Could not save that note.");
      setNotes((list) => [data.note as OwnerNote, ...list]);
      setText("");
      setTagDraft("");
      setRemindDraft("");
      toast(remindDraft ? `Saved — reminder set for ${formatNoteDate(remindDraft)}` : "Saved to your notes");
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setSaving(false);
    }
  }

  function onComposerKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void add();
    }
  }

  async function change(id: number, patch: Record<string, unknown>, message: string) {
    setBusy(id);
    try {
      const res = await fetch(`/api/owner/notes/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => ({}))) as { note?: OwnerNote; error?: string };
      if (!res.ok || !data.note) throw new Error(data.error || "Could not update that note.");
      setNotes((list) => list.map((n) => (n.id === id ? (data.note as OwnerNote) : n)));
      if (message) toast(message);
      return true;
    } catch (err) {
      toast(errText(err), "error");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function saveEdit() {
    if (!editing) return;
    if (!editing.title.trim()) {
      toast("A note needs a title.", "error");
      return;
    }
    const ok = await change(
      editing.id,
      { title: editing.title, body: editing.body, tags: editing.tags, remindOn: editing.remindOn || null },
      editing.remindOn ? `Updated — reminder set for ${formatNoteDate(editing.remindOn)}` : "Note updated",
    );
    if (ok) setEditing(null);
  }

  async function remove(id: number) {
    setBusy(id);
    try {
      const res = await fetch(`/api/owner/notes/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Could not delete that note.");
      setNotes((list) => list.filter((n) => n.id !== id));
      setConfirmDelete(null);
      toast("Note deleted");
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy(null);
    }
  }

  function toggleExpanded(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const chip = (key: Filter, label: string, count: number) => (
    <button
      type="button"
      key={key}
      onClick={() => setFilter(key)}
      className={cn(
        "rounded-md px-2.5 py-1 text-[12px] font-medium transition",
        filter === key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
      )}
    >
      {label}
      <span className={cn("ml-1 tabular-nums", filter === key ? "text-white/70" : "text-slate-400")}>{count}</span>
    </button>
  );

  const tagPill = (tag: string, size: "sm" | "md" = "sm") => (
    <button
      type="button"
      key={tag}
      onClick={() => {
        setActiveTag(activeTag === tag ? null : tag);
      }}
      title={`Show notes tagged "${tag}"`}
      className={cn(
        "rounded-full font-medium ring-1 ring-inset transition",
        size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-[11px]",
        activeTag?.toLowerCase() === tag.toLowerCase()
          ? "bg-brand-600 text-white ring-brand-600"
          : "bg-slate-100 text-slate-600 ring-slate-200 hover:bg-slate-200",
      )}
    >
      {tag}
    </button>
  );

  return (
    <div className="space-y-5">
      {/* Quick capture */}
      <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="grid size-7 place-items-center rounded-lg bg-brand-50 text-brand-700 ring-1 ring-brand-100">
            <NotebookPen className="size-4" />
          </span>
          <h2 className="text-sm font-semibold text-slate-900">Add a note</h2>
          <span className="text-[11px] text-slate-400">First line is the title · Enter saves · Shift+Enter starts a new line</span>
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onComposerKey}
          rows={2}
          placeholder="e.g. Rahim from Savar wants a website for his shop — follow up in January"
          className={cn(inputCls, "mt-3 min-h-[72px] resize-y text-[13px] leading-relaxed")}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            placeholder="Tags (optional): lead, follow up, idea"
            className={cn(inputCls, "h-9 min-w-[200px] flex-1 text-[13px]")}
          />
          <label
            className={cn(
              "relative flex h-9 items-center rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-[13px] text-slate-700 shadow-sm transition focus-within:border-brand-500",
              remindDraft && "border-brand-300 bg-brand-50/40",
            )}
            title="Pick a day and Chitti messages you that morning with this note"
          >
            <CalendarPlus className="pointer-events-none absolute left-2.5 size-3.5 text-slate-400" />
            <span className="mr-2 shrink-0 text-[12px] font-medium text-slate-500">Remind me on</span>
            <input
              type="date"
              min={mounted ? localToday() : undefined}
              value={remindDraft}
              onChange={(e) => setRemindDraft(e.target.value)}
              className="min-w-[132px] bg-transparent text-[13px] text-slate-800 outline-none"
              aria-label="Remind me on this day"
            />
            {remindDraft ? (
              <button
                type="button"
                onClick={() => setRemindDraft("")}
                className="ml-1 grid size-5 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="Clear the reminder date"
                aria-label="Clear the reminder date"
              >
                <Trash2 className="size-3" />
              </button>
            ) : null}
          </label>
          <button type="button" onClick={() => void add()} disabled={saving || !text.trim()} className={cn(btn.primary, "h-9")}>
            {saving ? <Loader2 className="animate-spin" /> : <Plus />}
            Save note
          </button>
        </div>
        <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500">
          <BellRing className="size-3 shrink-0 text-brand-500" />
          Give a note a date — a client who needs a website on 18 Feb, a call to make — and on that morning Chitti sends it back to you on WhatsApp.
        </p>
      </section>

      {/* Search + filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search your notes"
            className={cn(inputCls, "h-9 pl-9 text-[13px]")}
          />
        </div>
        <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5">
          {chip("open", "Open", openCount)}
          {chip("pinned", "Pinned", pinnedCount)}
          {chip("dated", "Reminders", datedCount)}
          {chip("done", "Done", doneCount)}
          {chip("all", "All", notes.length)}
        </div>
      </div>

      {allTags.length > 0 && (
        <div className="-mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Tags</span>
          {allTags.map(([tag, count]) => (
            <span key={tag} className="inline-flex items-center gap-1">
              {tagPill(tag)}
              <span className="text-[10px] tabular-nums text-slate-400">{count}</span>
            </span>
          ))}
          {activeTag && (
            <button
              type="button"
              onClick={() => setActiveTag(null)}
              className="text-[11px] font-medium text-brand-600 hover:text-brand-700"
            >
              Clear tag
            </button>
          )}
        </div>
      )}

      {/* List */}
      {notes.length === 0 ? (
        <EmptyState
          icon={<NotebookPen className="size-5" />}
          title="Nothing saved yet"
          description="Leads who may buy later, ideas, promises, things to remember — write them above and they stay here, for your eyes only."
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<Search className="size-5" />}
          title="No notes match"
          description={filter === "done" && doneCount === 0 ? "Nothing is marked done yet." : "Try another word, or clear the filters."}
          action={
            filtersOpen ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setActiveTag(null);
                  setFilter("open");
                }}
                className={btn.secondary}
              >
                Clear filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-2.5">
          {visible.map((n) => {
            const tags = splitTags(n.tags);
            const isEditing = editing?.id === n.id;
            const long = n.body.length > 220 || n.body.split("\n").length > 3;
            const openRow = expanded.has(n.id);
            return (
              <li
                key={n.id}
                className={cn(
                  "group rounded-xl border bg-white px-4 py-3 transition",
                  n.pinned ? "border-brand-200 shadow-[0_1px_2px_rgba(106,84,230,0.10)]" : "border-slate-200/80",
                  n.done && "bg-slate-50/70",
                )}
              >
                {isEditing ? (
                  <div className="space-y-2">
                    <input
                      autoFocus
                      value={editing?.title}
                      onChange={(e) => setEditing((d) => (d ? { ...d, title: e.target.value } : d))}
                      placeholder="Title"
                      className={cn(inputCls, "h-9 text-sm font-semibold")}
                    />
                    <textarea
                      value={editing?.body}
                      onChange={(e) => setEditing((d) => (d ? { ...d, body: e.target.value } : d))}
                      rows={3}
                      placeholder="Details (optional)"
                      className={cn(inputCls, "min-h-[84px] resize-y text-[13px] leading-relaxed")}
                    />
                    <input
                      value={editing?.tags}
                      onChange={(e) => setEditing((d) => (d ? { ...d, tags: e.target.value } : d))}
                      placeholder="Tags: lead, follow up"
                      className={cn(inputCls, "h-9 text-[13px]")}
                    />
                    <label className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-slate-600">
                      <CalendarClock className="size-3.5 text-slate-400" />
                      Remind me on
                      <input
                        type="date"
                        min={mounted ? localToday() : undefined}
                        value={editing?.remindOn ?? ""}
                        onChange={(e) => setEditing((d) => (d ? { ...d, remindOn: e.target.value } : d))}
                        className={cn(inputCls, "h-8 w-[150px] text-[12px] font-normal")}
                        aria-label="Remind me on this day"
                      />
                      {editing?.remindOn ? (
                        <span className="text-[11px] font-normal text-slate-500">Chitti messages you on {formatNoteDate(editing.remindOn)} at {reminderHour}</span>
                      ) : (
                        <span className="text-[11px] font-normal text-slate-400">Optional — leave empty for no reminder</span>
                      )}
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void saveEdit()}
                        disabled={busy === n.id || !editing?.title.trim()}
                        className={cn(btn.primary, "h-8 px-3 text-xs")}
                      >
                        {busy === n.id ? <Loader2 className="animate-spin" /> : <Check />}
                        Save
                      </button>
                      <button type="button" onClick={() => setEditing(null)} className={cn(btn.ghost, "h-8 px-3 text-xs")}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => void change(n.id, { done: !n.done }, n.done ? "Reopened" : "Marked done")}
                      title={n.done ? "Mark as not done" : "Mark as done"}
                      aria-label={n.done ? `Mark "${n.title}" as not done` : `Mark "${n.title}" as done`}
                      className={cn(
                        "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border transition",
                        n.done
                          ? "border-emerald-500 bg-emerald-500 text-white"
                          : "border-slate-300 text-transparent hover:border-emerald-400 hover:text-emerald-400",
                      )}
                    >
                      <Check className="size-3" />
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <p className={cn("text-sm font-semibold", n.done ? "text-slate-400 line-through" : "text-slate-900")}>{n.title}</p>
                        {n.pinned && <Pin className="size-3 shrink-0 text-brand-500" aria-label="Pinned" />}
                        {(() => {
                          const reminder = reminderState(n, mounted ? localToday() : null);
                          if (!reminder) return null;
                          return (
                            <span
                              title={reminder.title}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset",
                                REMINDER_STYLE[reminder.tone],
                                n.done && "opacity-60",
                              )}
                            >
                              {reminder.tone === "done" ? <Check className="size-3" /> : <CalendarClock className="size-3" />}
                              {reminder.label}
                            </span>
                          );
                        })()}
                      </div>
                      {n.body && (
                        <p
                          className={cn(
                            "mt-1 whitespace-pre-wrap text-[13px] leading-relaxed",
                            n.done ? "text-slate-400" : "text-slate-600",
                            long && !openRow && "line-clamp-3",
                          )}
                        >
                          {n.body}
                        </p>
                      )}
                      {long && (
                        <button
                          type="button"
                          onClick={() => toggleExpanded(n.id)}
                          className="mt-0.5 text-[11px] font-medium text-brand-600 hover:text-brand-700"
                        >
                          {openRow ? "Show less" : "Show more"}
                        </button>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {tags.map((t) => tagPill(t))}
                        <span
                          className="text-[11px] text-slate-400"
                            title={`Created ${absoluteDate(n.createdAt)} · Last changed ${absoluteDate(n.updatedAt)}`}
                          >
                            {mounted ? timeAgo(n.updatedAt) : absoluteDate(n.updatedAt)}
                          {n.done && n.doneAt ? " · done" : ""}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <IconBtn
                        onClick={() => void change(n.id, { pinned: !n.pinned }, n.pinned ? "Unpinned" : "Pinned to top")}
                        title={n.pinned ? "Unpin" : "Pin to top"}
                      >
                        {n.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
                      </IconBtn>
                      <IconBtn
                        onClick={() => {
                          setConfirmDelete(null);
                          setEditing({ id: n.id, title: n.title, body: n.body, tags: n.tags, remindOn: n.remindOn });
                        }}
                        title="Edit"
                      >
                        <Pencil className="size-3.5" />
                      </IconBtn>
                      {confirmDelete === n.id ? (
                        <span className="ml-1 inline-flex items-center gap-1.5 rounded-md bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 ring-1 ring-rose-200">
                          Delete?
                          <button type="button" onClick={() => void remove(n.id)} className="font-semibold underline underline-offset-2">
                            Yes
                          </button>
                          <button type="button" onClick={() => setConfirmDelete(null)} className="text-rose-500 hover:text-rose-700">
                            No
                          </button>
                        </span>
                      ) : (
                        <IconBtn onClick={() => setConfirmDelete(n.id)} title="Delete" danger>
                          {busy === n.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                        </IconBtn>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-[11px] text-slate-400">
        These notes are stored in this workspace and included in your JSON backup, and never shown in a teammate&apos;s portal. The only thing that
        leaves is a reminder for a dated note — sent to your own WhatsApp on that morning at {reminderHour}, once.
      </p>
    </div>
  );
}
