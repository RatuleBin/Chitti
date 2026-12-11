"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Brain, Check, Loader2, RotateCcw, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { toast } from "./Toast";
import { btn, inputCls } from "./ui";
import { cn } from "@/lib/utils";
import type { MemoryRow } from "@/lib/memory";
import { formatDay } from "@/lib/time";

/** Suggestions for the box; the memory library stays on the server. */
const MEMORY_EXAMPLES = [
  "Remember that Acme prefers email over WhatsApp",
  "Remember we decided to hold the Acme milestone until the invoice is paid",
  "Remember I like short answers",
];

type ChatNote = { id: number; kind: string; text: string; memberName: string; taskTitle: string | null; when: string };
/** A memory with the owner-local day it was kept, worked out on the server. */
type Row = MemoryRow & { day: string };

const KIND_LABEL: Record<string, string> = { note: "Noted", fact: "Fact", decision: "Decision", preference: "Preference" };
const KIND_STYLE: Record<string, string> = {
  note: "bg-slate-100 text-slate-600",
  fact: "bg-sky-50 text-sky-700",
  decision: "bg-violet-50 text-violet-700",
  preference: "bg-amber-50 text-amber-700",
};
const NOTE_KIND: Record<string, string> = { blocker: "Blocked", away: "Away", done: "Said done", question: "Asked", progress: "In progress" };
const SOURCE_LABEL: Record<string, string> = { whatsapp: "WhatsApp", gonok: "Gonok", dashboard: "Typed here" };

export default function MemoryManager({ memories, chatNotes, today }: { memories: Row[]; chatNotes: ChatNote[]; today: string }) {
  const [rows, setRows] = useState<Row[]>(memories);
  const [text, setText] = useState("");
  const [kind, setKind] = useState("");
  const [busy, setBusy] = useState(false);
  const [showForgotten, setShowForgotten] = useState(false);

  const active = useMemo(() => rows.filter((m) => !m.archivedAt), [rows]);
  const forgotten = useMemo(() => rows.filter((m) => m.archivedAt), [rows]);
  // Grouped by the thing each memory is about, so "everything about Acme" reads together.
  const groups = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const m of active) {
      const key = m.subjectName ?? "";
      map.set(key, [...(map.get(key) ?? []), m]);
    }
    return [...map.entries()];
  }, [active]);

  async function remember(e: FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/memories", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: value, kind: kind || undefined }),
      });
      const data = (await res.json().catch(() => ({}))) as { memory?: MemoryRow; error?: string };
      if (!res.ok || !data.memory) throw new Error(data.error || "That did not work. Please try again.");
      setRows((r) => [{ ...data.memory!, day: today }, ...r]);
      setText("");
      toast(data.memory.subjectName ? `Chitti will keep that in mind about ${data.memory.subjectName}` : "Chitti will keep that in mind");
    } catch (err) {
      toast(err instanceof Error ? err.message : "That did not work. Please try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(id: number, restore: boolean) {
    try {
      const res = await fetch(`/api/memories?id=${id}${restore ? "&restore=1" : ""}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setRows((r) => r.map((m) => (m.id === id ? { ...m, archivedAt: restore ? null : new Date().toISOString() } : m)));
    } catch {
      // A failed forget/restore must say so instead of rejecting silently and leaving the row as it was.
      toast("That did not work. Please try again.", "error");
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={remember} className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <label htmlFor="memory-text" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          <Brain className="size-3.5 text-brand-600" /> Tell Chitti to keep something in mind
        </label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input
            id="memory-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Remember that Acme prefers email over WhatsApp"
            maxLength={500}
            className={cn(inputCls, "flex-1")}
          />
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={cn(inputCls, "sm:w-44")} aria-label="Kind of memory">
            <option value="">Let Chitti decide</option>
            <option value="fact">Fact</option>
            <option value="decision">Decision</option>
            <option value="preference">Preference</option>
            <option value="note">Note</option>
          </select>
          <button type="submit" disabled={busy || !text.trim()} className={btn.primary}>
            {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Remember
          </button>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {MEMORY_EXAMPLES.filter((x) => x.startsWith("Remember")).map((x) => (
            <button
              key={x}
              type="button"
              onClick={() => setText(x.replace(/^Remember (that )?/i, ""))}
              className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 transition hover:border-slate-300 hover:text-slate-900"
            >
              {x}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Chitti files each one under the teammate, client or project it names, brings it back when you ask about that thing on WhatsApp or
          through Gonok, and uses preferences (like &ldquo;I like short answers&rdquo;) to shape its replies.
        </p>
      </form>

      {groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center">
          <p className="text-sm font-medium text-slate-700">Nothing in mind yet</p>
          <p className="mt-1 text-xs text-slate-500">Tell Chitti to remember something above, or text it on WhatsApp: remember that Acme prefers email.</p>
        </div>
      ) : (
        groups.map(([name, list]) => (
          <section key={name || "general"} className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <h3 className="border-b border-slate-100 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {name ? <>About <span className="normal-case tracking-normal text-slate-800">{name}</span></> : "Everything else"}
              <span className="ml-2 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{list.length}</span>
            </h3>
            <ul className="divide-y divide-slate-100">
              {list.map((m) => (
                <li key={m.id} className="flex items-start gap-3 px-4 py-3">
                  <span className={cn("mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold", KIND_STYLE[m.kind])}>{KIND_LABEL[m.kind]}</span>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-[13px] leading-snug text-slate-800">{m.kind === "decision" ? m.text.replace(/^(we |i )?(decided|agreed|settled) (to|that)\s*:?\s*/i, "") : m.text}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {formatDay(m.day)}
                      {SOURCE_LABEL[m.source] ? ` · from ${SOURCE_LABEL[m.source]}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggle(m.id, false)}
                    className={cn(btn.ghost, "h-8 shrink-0 px-2 text-xs")}
                    title="Chitti stops using this, but keeps it in Forgotten"
                  >
                    <X /> Forget
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {forgotten.length > 0 && (
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <button
            type="button"
            onClick={() => setShowForgotten((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500"
            aria-expanded={showForgotten}
          >
            <span>
              Forgotten <span className="ml-2 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{forgotten.length}</span>
            </span>
            <span className="normal-case tracking-normal text-slate-400">{showForgotten ? "Hide" : "Show"}</span>
          </button>
          {showForgotten && (
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {forgotten.map((m) => (
                <li key={m.id} className="flex items-start gap-3 px-4 py-3">
                  <p className="min-w-0 flex-1 break-words text-[13px] text-slate-500 line-through decoration-slate-300">{m.text}</p>
                  <button type="button" onClick={() => toggle(m.id, true)} className={cn(btn.ghost, "h-8 shrink-0 px-2 text-xs")} title="Keep this in mind again">
                    <RotateCcw /> Remember again
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              <Check className="size-4 text-emerald-600" /> Also in mind: the team chat
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">What Chitti noticed in the team chat and has not cleared yet. It clears when the work moves on.</p>
          </div>
          <Link href="/chat" className="shrink-0 text-xs font-medium text-brand-700 hover:text-brand-800">
            Open the chat
          </Link>
        </div>
        {chatNotes.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">Nothing outstanding from the chat.</p>
        ) : (
          <ul className="mt-3 space-y-1.5">
            {chatNotes.slice(0, 8).map((n) => (
              <li key={n.id} className="flex items-start gap-2 text-xs">
                <span className="mt-0.5 shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">{NOTE_KIND[n.kind] ?? n.kind}</span>
                <span className="min-w-0 flex-1 text-slate-700">
                  <span className="font-medium">{n.memberName}</span> {n.text}
                  {n.taskTitle ? <span className="text-slate-400"> on {n.taskTitle}</span> : null}
                </span>
                <span className="shrink-0 text-slate-400">{n.when}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
