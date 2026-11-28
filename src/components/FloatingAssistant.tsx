"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bot,
  Briefcase,
  Loader2,
  Maximize2,
  MessageSquareText,
  Send,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { Pill, WaText } from "./ui";
import { cn } from "@/lib/utils";

type MiniMsg = { id: number; direction: "in" | "out"; content: string };
type OutEffect = { id: number; threadName: string; threadKind: string; content: string };

const QUICK_PROMPTS = [
  "Status",
  "Client status",
  "Stack",
  "Check in with everyone now",
  "Send summary",
];

export default function FloatingAssistant({ assistantName }: { assistantName: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<MiniMsg[]>([]);
  const [effects, setEffects] = useState<OutEffect[]>([]);
  const [loaded, setLoaded] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(1);

  // Hide on full-screen chat/inbox pages so it never overlaps those composers
  const hiddenOnPage = pathname === "/chat" || pathname === "/messages" || pathname === "/login";

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("chitti:open-assistant", onOpen);
    return () => window.removeEventListener("chitti:open-assistant", onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => inputRef.current?.focus(), 60);
    if (loaded) return;
    void (async () => {
      try {
        const res = await fetch("/api/simulate?as=owner", { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as { messages?: MiniMsg[] };
          setMsgs((data.messages ?? []).slice(-10));
        }
      } catch {
        // ignore
      } finally {
        setLoaded(true);
      }
    })();
  }, [open, loaded]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, busy, effects]);

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || busy) return;
    setInput("");
    setBusy(true);
    const optimisticId = -(seqRef.current++);
    setMsgs((prev) => [...prev, { id: optimisticId, direction: "in", content: text }]);
    try {
      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ as: "owner", text }),
      });
      const data = (await res.json()) as {
        messages?: MiniMsg[];
        effects?: OutEffect[];
        error?: string;
      };
      if (res.ok && data.messages) {
        setMsgs(data.messages.slice(-12));
        setEffects((data.effects ?? []).slice(0, 3));
        router.refresh();
      } else {
        setMsgs((prev) => [
          ...prev,
          { id: optimisticId - 1, direction: "out", content: data.error || "Something went wrong. Please try again." },
        ]);
      }
    } catch {
      setMsgs((prev) => [
        ...prev,
        { id: optimisticId - 1, direction: "out", content: "Could not connect right now. Please try again." },
      ]);
    } finally {
      setBusy(false);
    }
  }

  if (hiddenOnPage) return null;

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2.5 rounded-full bg-slate-950 py-3 pr-5 pl-3.5 text-sm font-semibold text-white shadow-2xl shadow-slate-950/30 ring-1 ring-white/15 transition-all hover:-translate-y-0.5 hover:bg-slate-900 active:translate-y-0"
          aria-label={`Ask ${assistantName}`}
        >
          <span className="relative grid size-7 place-items-center rounded-full bg-linear-to-br from-emerald-400 to-teal-600 text-white">
            <Bot className="size-4" />
            <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-emerald-300 ring-2 ring-slate-950" />
          </span>
          <span>Ask {assistantName}</span>
          <span className="hidden rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 sm:inline">
            Instant
          </span>
        </button>
      )}

      {open && (
        <div className="fixed bottom-4 right-4 z-50 flex h-[min(560px,calc(100dvh-2rem))] w-[min(410px,calc(100vw-2rem))] animate-fade-in flex-col overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-2xl">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 bg-linear-to-r from-slate-950 via-slate-900 to-emerald-950 px-4 py-3.5 text-white">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="relative grid size-9 shrink-0 place-items-center rounded-xl bg-linear-to-br from-emerald-400 to-teal-600 text-white ring-1 ring-white/20">
                <Bot className="size-4.5" />
                <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-emerald-300 ring-2 ring-slate-950" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  <span className="truncate">Quick {assistantName}</span>
                  <Sparkles className="size-3.5 text-emerald-400" />
                </div>
                <p className="truncate text-[11px] text-slate-300">
                  Type naturally in plain words from any screen
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Link
                href="/chat"
                onClick={() => setOpen(false)}
                title="Open full chat studio"
                className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <Maximize2 className="size-4" />
              </Link>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Minimize"
                className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <X className="size-4.5" />
              </button>
            </div>
          </div>

          {/* 1-tap quick chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-100 bg-slate-50/90 px-3 py-2">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={busy}
                onClick={() => send(q)}
                className="shrink-0 rounded-full border border-slate-200/90 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Conversation */}
          <div ref={scrollRef} className="scrollbar-thin flex-1 space-y-2.5 overflow-y-auto bg-slate-50/60 p-3.5">
            {msgs.length === 0 && !busy && (
              <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 text-xs text-slate-600 shadow-2xs">
                <p className="font-semibold text-slate-900">Tell {assistantName} what you need in plain English:</p>
                <ul className="space-y-1.5 text-slate-500">
                  <li className="flex items-center gap-2">
                    <Users className="size-3.5 shrink-0 text-emerald-600" />
                    <span>&ldquo;Assign Rafi to finish landing page by Friday&rdquo;</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Briefcase className="size-3.5 shrink-0 text-sky-600" />
                    <span>&ldquo;Send client update to Black Star Beauty&rdquo;</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <MessageSquareText className="size-3.5 shrink-0 text-violet-600" />
                    <span>&ldquo;Tell team standup moved to 11am tomorrow&rdquo;</span>
                  </li>
                </ul>
              </div>
            )}

            {msgs.map((m) => {
              const mine = m.direction === "in";
              return (
                <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                  <div
                    className={cn(
                      "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs",
                      mine
                        ? "rounded-br-sm bg-emerald-600 text-white"
                        : "rounded-bl-sm border border-slate-200/80 bg-white text-slate-800",
                    )}
                  >
                    <div className="whitespace-pre-wrap break-words">
                      <WaText text={m.content} />
                    </div>
                  </div>
                </div>
              );
            })}

            {effects.length > 0 && (
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-2.5 text-[11px] text-emerald-900">
                <div className="mb-1 flex items-center justify-between font-semibold">
                  <span>Sent out by {assistantName}</span>
                  <Pill className="bg-white text-emerald-700 ring-emerald-200">{effects.length} dispatched</Pill>
                </div>
                {effects.map((e) => (
                  <p key={e.id} className="line-clamp-2 text-emerald-800">
                    <b>To {e.threadKind === "owner" ? "You" : e.threadName}:</b> {e.content}
                  </p>
                ))}
              </div>
            )}

            {busy && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-slate-200/80 bg-white px-3.5 py-2 text-xs text-slate-500 shadow-2xs">
                  <Loader2 className="size-3.5 animate-spin text-emerald-600" />
                  {assistantName} is working on it...
                </div>
              </div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
            className="border-t border-slate-200/80 bg-white p-2.5"
          >
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={`Tell ${assistantName} what to do...`}
                className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-3 focus:ring-emerald-500/12"
              />
              <button
                type="submit"
                disabled={!input.trim() || busy}
                className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-45"
                aria-label="Send"
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              </button>
            </div>
            <div className="mt-1.5 flex items-center justify-between px-1 text-[10px] text-slate-400">
              <span>Rough grammar is auto-fixed before messaging anyone</span>
              <Link href="/chat" onClick={() => setOpen(false)} className="inline-flex items-center gap-0.5 font-medium text-emerald-700 hover:underline">
                Full studio <ArrowUpRight className="size-3" />
              </Link>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
