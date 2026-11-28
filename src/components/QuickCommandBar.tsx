"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Bot, Briefcase, CheckCircle2, Loader2, MessageSquareText, Send, Sparkles, Users } from "lucide-react";
import { Pill, WaText } from "./ui";
import { cn } from "@/lib/utils";

const SUGGESTED = [
  { label: "Team status", prompt: "Status", icon: Users },
  { label: "Client status", prompt: "Client status", icon: Briefcase },
  { label: "Check in with team", prompt: "Check in with everyone now", icon: Send },
  { label: "Send daily summary", prompt: "Send summary", icon: Sparkles },
];

export default function QuickCommandBar({ assistantName }: { assistantName: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [dispatched, setDispatched] = useState(0);

  async function runCommand(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setReply(null);
    setDispatched(0);
    try {
      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ as: "owner", text: trimmed }),
      });
      const data = (await res.json()) as {
        reply?: string | null;
        effects?: unknown[];
        error?: string;
      };
      if (res.ok) {
        setReply(data.reply || "Done.");
        setDispatched(data.effects?.length ?? 0);
        setText("");
        router.refresh();
      } else {
        setReply(data.error || "Could not complete that command.");
      }
    } catch {
      setReply("Connection issue. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-white/15 bg-white/[0.08] p-3.5 backdrop-blur-md">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runCommand(text);
        }}
        className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
      >
        <div className="relative flex flex-1 items-center">
          <Bot className="pointer-events-none absolute left-3.5 size-4.5 text-emerald-300" />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`Tell ${assistantName} anything in plain English — e.g. "Send client update to Black Star Beauty" or "Remind pending teammates"`}
            className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/60 pr-4 pl-10 text-sm text-white placeholder:text-slate-400 outline-none transition focus:border-emerald-400/70 focus:bg-slate-950/85 focus:ring-3 focus:ring-emerald-400/20"
          />
        </div>
        <button
          type="submit"
          disabled={!text.trim() || busy}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-50"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          <span>Ask {assistantName}</span>
        </button>
      </form>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-medium text-slate-400">One-click:</span>
          {SUGGESTED.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                disabled={busy}
                onClick={() => runCommand(item.prompt)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-emerald-400/40 hover:bg-emerald-500/15 hover:text-white disabled:opacity-50"
              >
                <Icon className="size-3 text-emerald-300" />
                {item.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => router.push("/chat")}
          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300 transition hover:text-emerald-200"
        >
          <MessageSquareText className="size-3.5" /> Open full chat <ArrowRight className="size-3" />
        </button>
      </div>

      {reply && (
        <div className="mt-3 animate-fade-in rounded-xl border border-emerald-400/25 bg-slate-950/75 p-3.5 text-sm text-slate-100">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="size-3.5" /> {assistantName}&apos;s reply
            </span>
            <div className="flex items-center gap-2">
              {dispatched > 0 && (
                <Pill className="bg-emerald-500/20 text-emerald-200 ring-emerald-400/30">
                  {dispatched} message{dispatched === 1 ? "" : "s"} sent
                </Pill>
              )}
              <button
                type="button"
                onClick={() => setReply(null)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          </div>
          <div className={cn("max-h-56 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-200 scrollbar-dark")}>
            <WaText text={reply} />
          </div>
        </div>
      )}
    </div>
  );
}
