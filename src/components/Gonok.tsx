"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, SendHorizontal, Trash2, X } from "lucide-react";
import { readLocal, writeLocal } from "@/lib/storage";
import type { LearnedStats } from "@/lib/gonok-learn";
import { cn } from "@/lib/utils";
import { useDialogDismiss } from "./useDialogDismiss";

type Subject = { kind: "task" | "member" | "client" | "project"; id: number; name: string };
type Turn = { role: "you" | "gonok"; text: string; links?: { label: string; href: string }[]; subject?: Subject; intent?: string; suggests?: string[]; needsConfirm?: boolean; at: number };

/** Gonok's profile pic — fills whatever round slot it is placed in (header, message, greeting). */
function Face({ className = "size-full" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- the face is a tiny local jpg; next/image buys nothing here.
  return <img src="/gonok.jpg" alt="" aria-hidden width={36} height={36} className={cn(className, "rounded-full object-cover")} />;
}

/** The conversation lives on this device only; Chitti keeps nothing from it. */
const HISTORY_KEY = "chitti.gonok.history";
const MAX_TURNS = 40;

const loadHistory = (): Turn[] => {
  try {
    const saved = JSON.parse(readLocal(HISTORY_KEY) || "[]") as unknown;
    if (!Array.isArray(saved)) return [];
    return saved
      .filter((t): t is Turn => Boolean(t) && typeof t === "object" && typeof (t as Turn).text === "string" && ((t as Turn).role === "you" || (t as Turn).role === "gonok"))
      .slice(-MAX_TURNS);
  } catch {
    return [];
  }
};

/**
 * Gonok: the owner's question box on every dashboard page. It asks `/api/gonok`, which answers
 * from what Chitti knows, and shows the answer in Chitti's plain voice with a way through to
 * the page the answer is about.
 */
export default function Gonok({
  ownerName,
  suggestions,
  brain,
}: {
  ownerName: string;
  suggestions: string[];
  /** What the learning loop holds right now — understood, taught, waiting, worth teaching. */
  brain?: LearnedStats | null;
}) {
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const seq = useRef(0);
  /** The subject of the most recent answer, for follow-ups. */
  const subjectRef = useRef<Subject | null>(null);
  /** The intent of the most recent answer, so "and tomorrow?" re-runs it on the new window. */
  const intentRef = useRef<string | null>(null);
  /** Set once the day's briefing has been fetched this session, so it greets exactly once. */
  const briefed = useRef(false);
  const hydrated = useRef(false);

  useDialogDismiss(open, () => setOpen(false));

  // Yesterday's conversation is read before anything can overwrite it, then applied outside render.
  useEffect(() => {
    const saved = loadHistory();
    void Promise.resolve().then(() => {
      hydrated.current = true;
      setHistory(saved);
      // A follow-up after a reload still has the last subject and intent to point at.
      subjectRef.current = [...saved].reverse().find((t) => t.subject)?.subject ?? null;
      intentRef.current = [...saved].reverse().find((t) => t.role === "gonok" && t.intent)?.intent ?? null;
    });
  }, []);

  useEffect(() => {
    if (!hydrated.current) return;
    writeLocal(HISTORY_KEY, JSON.stringify(history));
  }, [history]);

  // Keep the newest line in view, and put the cursor in the box when the panel opens.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history, busy, open]);

  useEffect(() => {
    if (!open) return;
    void Promise.resolve().then(() => inputRef.current?.focus());
  }, [open]);

  /** One tap on a recurring gap: the teach command is written for the owner to finish. */
  const startTeaching = useCallback((question: string) => {
    setDraft(`teach: ${question} => `);
    void Promise.resolve().then(() => {
      const el = inputRef.current;
      el?.focus();
      const end = el?.value.length ?? 0;
      el?.setSelectionRange(end, end);
    });
  }, []);

  const ask = useCallback(
    async (raw: string, opts?: { confirm?: boolean; silent?: boolean }) => {
      const typed = raw.trim();
      if (!typed || busy) return;
      // A bare "yes" while a confirmation is pending confirms it — the chip and the keyboard agree.
      let text = typed;
      let confirm = opts?.confirm === true;
      const last = history[history.length - 1];
      if (!confirm && last?.role === "gonok" && last.needsConfirm && /^(?:y|yes|yeah|yep|sure|ok|okay|confirm|do it|go ahead)\.?$/i.test(typed)) {
        const pending = [...history].reverse().find((t) => t.role === "you")?.text;
        if (pending) {
          text = pending;
          confirm = true;
        }
      }
      if (!text) return;
      setBusy(true);
      setError(null);
      if (!opts?.silent) {
        setDraft("");
        // The box grows with the draft; sending must shrink it back along with the draft.
        if (inputRef.current) inputRef.current.style.height = "auto";
        setHistory((h) => [...h, { role: "you" as const, text: typed, at: Date.now() }].slice(-MAX_TURNS));
      }
      const mine = ++seq.current;
      try {
        const res = await fetch("/api/gonok", {
          method: "POST",
          headers: { "content-type": "application/json" },
          // The last answer's subject and intent travel with the question: "what should I do
          // about it" points at the subject, "and tomorrow?" re-runs the previous question.
          body: JSON.stringify({ text, context: subjectRef.current, intent: intentRef.current, confirm }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          answer?: string;
          links?: { label: string; href: string }[];
          subject?: Subject;
          intent?: string;
          suggests?: string[];
          needsConfirm?: boolean;
          error?: string;
        };
        if (!data.ok) throw new Error(data.error || "That did not work. Please ask again.");
        if (seq.current !== mine) return;
        setHistory((h) =>
          [
            ...h,
            { role: "gonok" as const, text: data.answer ?? "", links: data.links ?? [], subject: data.subject, intent: data.intent, suggests: data.suggests, needsConfirm: data.needsConfirm, at: Date.now() },
          ].slice(-MAX_TURNS),
        );
        subjectRef.current = data.subject ?? null;
        intentRef.current = data.intent ?? null;
      } catch (err) {
        if (seq.current !== mine) return;
        setError(err instanceof Error ? err.message : "That did not work. Please ask again.");
      } finally {
        if (seq.current === mine) setBusy(false);
      }
    },
    [busy, history],
  );

  /** The panel opens with the day's briefing: a virtual assistant greets you with the day, not an empty box. */
  const askBriefing = useCallback(async () => {
    setBusy(true);
    setError(null);
    const mine = ++seq.current;
    try {
      const res = await fetch("/api/gonok", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ briefing: true }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; answer?: string; links?: { label: string; href: string }[]; intent?: string; suggests?: string[]; error?: string };
      if (!data.ok) throw new Error(data.error || "That did not work. Please ask again.");
      if (seq.current !== mine) return;
      setHistory((h) =>
        [...h, { role: "gonok" as const, text: data.answer ?? "", links: data.links ?? [], intent: data.intent, suggests: data.suggests, at: Date.now() }].slice(-MAX_TURNS),
      );
      intentRef.current = data.intent ?? null;
    } catch {
      // The static greeting stays as the fallback — a failed briefing is not something to alarm the owner with.
    } finally {
      if (seq.current === mine) setBusy(false);
    }
  }, []);

  // First open of the day (or of a fresh conversation): greet with the briefing.
  useEffect(() => {
    if (!open || briefed.current || !hydrated.current || busy) return;
    const last = history[history.length - 1];
    if (last && new Date(last.at).toDateString() === new Date().toDateString()) {
      briefed.current = true;
      return;
    }
    briefed.current = true;
    // Deferred like the rest of this file: setState belongs off the effect body.
    void Promise.resolve().then(() => askBriefing());
  }, [open, history, busy, askBriefing]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(draft);
  };

  const first = ownerName.trim().split(/\s+/)[0] || "there";

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask Gonok"
        className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 z-40 inline-flex h-12 items-center gap-2 rounded-full bg-brand-600 pl-3 pr-4 text-sm font-semibold text-white shadow-[0_8px_24px_rgba(106,84,230,0.35)] transition-all hover:bg-brand-700 active:scale-[0.98] lg:bottom-6 lg:right-6"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- same local face, decorative */}
        <img src="/gonok.jpg" alt="" width={20} height={20} className="size-5 rounded-full object-cover" />
        Ask Gonok
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Gonok"
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 z-40 flex h-[min(72dvh,600px)] w-[min(92vw,380px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_60px_rgba(15,23,42,0.22)] lg:bottom-24 lg:right-6"
    >
      <header className="flex items-center gap-3 border-b border-slate-100 bg-gradient-to-br from-brand-600 to-brand-800 px-4 py-3 text-white">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white/15 ring-1 ring-white/25">
          <Face />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Gonok</span>
          <span className="block truncate text-[11px] text-white/75">Answers and actions from what Chitti knows</span>
        </span>
        {history.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setHistory([]);
              setError(null);
              subjectRef.current = null;
              intentRef.current = null;
              briefed.current = false;
            }}
            className="grid size-8 place-items-center rounded-lg text-white/80 transition hover:bg-white/15 hover:text-white"
            aria-label="Clear the conversation"
            title="Clear the conversation"
          >
            <Trash2 className="size-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="grid size-8 place-items-center rounded-lg text-white/80 transition hover:bg-white/15 hover:text-white"
          aria-label="Close Gonok"
          title="Close"
        >
          <X className="size-4" />
        </button>
      </header>

      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {history.length === 0 && !busy && (
          <div className="space-y-3">
            <div className="flex items-start gap-2">
              <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                <Face />
              </span>
              <p className="rounded-2xl rounded-tl-md bg-slate-100 px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-700">
                Hello {first}. I answer from what Chitti knows about your team: today&apos;s work, tasks, people, money and the team chat — and I can do things too: assign work, check in with the team, set reminders, send messages. Ask me in plain words.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5 pl-9">
              {suggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => void ask(sug)}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[12px] font-medium text-slate-600 transition hover:border-brand-300 hover:text-brand-700"
                >
                  {sug}
                </button>
              ))}
            </div>
            {brain && (
              <div className="pl-9">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Brain</p>
                <p className="mt-1 text-[12px] text-slate-500">
                  {brain.remembered} understood · {brain.taught} taught · {brain.misses} waiting
                  {brain.worthTeaching.length > 0 && <> · {brain.worthTeaching.length} worth teaching</>}
                </p>
                {brain.worthTeaching.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {brain.worthTeaching.map((w) => (
                      <button
                        key={w.question}
                        type="button"
                        onClick={() => startTeaching(w.question)}
                        title={`You asked this ${w.timesUsed} times and I could not answer it yet — write the answer and I will keep it`}
                        className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[12px] font-medium text-amber-800 transition hover:border-amber-300 hover:bg-amber-100"
                      >
                        Asked {w.timesUsed}× — teach me
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {history.map((turn, i) =>
          turn.role === "you" ? (
            <div key={`${turn.at}-${turn.role}`} className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-brand-600 px-3.5 py-2 text-[13px] leading-relaxed text-white">{turn.text}</p>
            </div>
          ) : (
            <div key={`${turn.at}-${turn.role}`} className="flex items-start gap-2">
              <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                <Face />
              </span>
              <div className="min-w-0 max-w-[88%]">
                <p className="whitespace-pre-wrap break-words rounded-2xl rounded-tl-md bg-slate-100 px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-800">{turn.text}</p>
                {(turn.links?.length ?? 0) > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {turn.links!.map((link, j) => (
                      <Link
                        key={`${link.href}-${j}`}
                        href={link.href}
                        className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-[12px] font-medium text-brand-700 transition hover:bg-brand-100"
                      >
                        {link.label}
                        <ArrowUpRight className="size-3" />
                      </Link>
                    ))}
                  </div>
                )}
                {turn.needsConfirm && i === history.length - 1 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const pending = [...history].slice(0, i).reverse().find((t) => t.role === "you")?.text;
                        if (pending) void ask(pending, { confirm: true, silent: true });
                      }}
                      className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[12px] font-semibold text-amber-800 transition hover:bg-amber-100"
                    >
                      Yes, do it
                    </button>
                  </div>
                )}
                {(turn.suggests?.length ?? 0) > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {turn.suggests!.map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => void ask(sug)}
                        className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[12px] font-medium text-slate-600 transition hover:border-brand-300 hover:text-brand-700"
                      >
                        {sug}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ),
        )}

        {busy && (
          <div className="flex items-start gap-2" aria-label="Gonok is thinking">
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">
              <Face />
            </span>
            <span className="flex items-center gap-1 rounded-2xl rounded-tl-md bg-slate-100 px-3.5 py-3">
              <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.2s]" />
              <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.1s]" />
              <span className="size-1.5 animate-bounce rounded-full bg-slate-400" />
            </span>
          </div>
        )}
      </div>

      {error && (
        <p className="flex items-center justify-between gap-2 border-t border-rose-100 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">
          <span className="truncate">{error}</span>
          <button type="button" onClick={() => setError(null)} className="shrink-0 underline" aria-label="Dismiss error">
            Dismiss
          </button>
        </p>
      )}

      <form onSubmit={onSubmit} className="flex items-end gap-2 border-t border-slate-100 p-2.5">
        <textarea
          ref={inputRef}
          value={draft}
          rows={1}
          maxLength={500}
          placeholder="Ask about your team…"
          aria-label="Ask Gonok"
          onChange={(e) => {
            setDraft(e.target.value);
            e.target.style.height = "auto";
            e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void ask(draft);
            }
          }}
          className="max-h-[120px] min-h-[2.5rem] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-500/10"
        />
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-600 text-white shadow-[0_1px_2px_rgba(106,84,230,0.28)] transition hover:bg-brand-700 disabled:opacity-40"
          aria-label="Send"
        >
          <SendHorizontal className="size-4" />
        </button>
      </form>
      <p className={cn("px-3 pb-2 text-[10px] text-slate-400")}>Gonok answers from what Chitti knows — and when you ask it to assign, remind, nudge or send, it does.</p>
    </div>
  );
}
