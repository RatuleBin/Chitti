"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Loader2, Send } from "lucide-react";
import { Card, PageHeader, WaText, btn, inputCls } from "./ui";
import { cn, formatTime } from "@/lib/utils";

type Member = { id: number; name: string; role: string };
type ClientOption = { id: number; name: string; company: string; project: string };
type Msg = { id: number; direction: "in" | "out"; kind: string; content: string; delivery: string | null; createdAt: string };

export default function TalkToChitti({
  members,
  clients = [],
  ownerName,
  assistantName,
  aiConfigured,
}: {
  members: Member[];
  clients?: ClientOption[];
  ownerName: string;
  assistantName: string;
  aiConfigured: boolean;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const firstMember = members[0] ? members[0].name.split(" ")[0] : "Tanvir";
  const firstClient = clients[0] ? clients[0].name : "Black Star Beauty";

  const quickPrompts = [
    "Who gave an update today?",
    `Ask ${firstMember} for a quick status update`,
    `Send an update to ${firstClient}`,
    "Show my open tasks",
  ];

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/simulate?as=owner", { cache: "no-store" });
      const data = await res.json();
      if (res.ok) setMsgs(data.messages ?? []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [msgs.length, sending]);

  const tempCounterRef = useRef(1);

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || sending) return;
    setSending(true);
    setError(null);
    setInput("");
    tempCounterRef.current += 1;
    const temp: Msg = {
      id: -tempCounterRef.current,
      direction: "in",
      kind: "chat",
      content: text,
      delivery: null,
      createdAt: new Date().toISOString(),
    };
    setMsgs((prev) => [...prev, temp]);
    try {
      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ as: "owner", text }),
      });
      const data = (await res.json()) as { error?: string; status?: string; messages?: Msg[] };
      // 202 = "thinking": the brain is still working, so keep the bubble and poll.
      if (!res.ok && res.status !== 202) throw new Error(data.error || "Something went wrong");
      setMsgs(data.messages ?? []);

      if (data.status === "thinking") {
        const prevMaxOut = (data.messages ?? []).reduce(
          (max, m) => (m.direction === "out" ? Math.max(max, m.id) : max),
          0,
        );
        for (let i = 0; i < 45; i += 1) {
          await new Promise((r) => setTimeout(r, 2000));
          const poll = await fetch("/api/simulate?as=owner", { cache: "no-store" });
          if (!poll.ok) continue;
          const next = (await poll.json()) as { messages?: Msg[] };
          const msgs2 = next.messages ?? [];
          const maxOut = msgs2.reduce((max, m) => (m.direction === "out" ? Math.max(max, m.id) : max), 0);
          setMsgs(msgs2);
          if (maxOut > prevMaxOut) break;
        }
      }
    } catch (err) {
      setMsgs((prev) => prev.filter((m) => m.id !== temp.id));
      setError(err instanceof Error ? err.message : "Failed to send");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title={`Ask ${assistantName}`}
        description={`Chat directly with ${assistantName} to assign tasks, check team updates, or message anyone on WhatsApp.`}
      />

      {!aiConfigured && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <span>Add your OpenRouter API key in Settings so {assistantName} can reply with AI.</span>
          <Link href="/settings#ai" className="font-semibold underline">
            Open Settings
          </Link>
        </div>
      )}

      <Card className="flex h-[calc(100dvh-14rem)] min-h-[460px] flex-col overflow-hidden">
        {/* Chat history */}
        <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-5 scrollbar-thin">
          {msgs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
                <Bot className="size-6" />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900">
                Hi{ownerName ? ` ${ownerName.split(" ")[0]}` : ""}, how can I help today?
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Tell me what to ask your team, assign a task, or check today&apos;s progress.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {quickPrompts.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => send(p)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            msgs.map((m) => {
              const mine = m.direction === "in";
              return (
                <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                  <div
                    className={cn(
                      "max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
                      mine
                        ? "rounded-br-md bg-emerald-600 text-white"
                        : "rounded-bl-md border border-slate-200/80 bg-slate-50 text-slate-800",
                    )}
                  >
                    <WaText text={m.content} />
                    <div className={cn("mt-1 text-[10px]", mine ? "text-emerald-100" : "text-slate-400")}>
                      {formatTime(m.createdAt)}
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md border border-slate-200/80 bg-slate-50 px-4 py-2.5 text-xs text-slate-500">
                <Loader2 className="size-3.5 animate-spin text-emerald-600" /> {assistantName} is replying...
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="border-t border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-700">{error}</div>
        )}

        {/* Quick 1-click commands */}
        {msgs.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 bg-slate-50/70 px-3.5 py-2">
            {quickPrompts.map((p) => (
              <button
                key={p}
                type="button"
                disabled={sending}
                onClick={() => void send(p)}
                className="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50"
              >
                {p}
              </button>
            ))}
          </div>
        )}

        {/* Simple message input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
          className="flex items-center gap-2.5 border-t border-slate-100 bg-white p-3.5"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Message ${assistantName}...`}
            className={cn(inputCls, "flex-1")}
          />
          <button type="submit" disabled={sending || !input.trim()} className={btn.primary}>
            {sending ? <Loader2 className="animate-spin" /> : <Send />} Send
          </button>
        </form>
      </Card>
    </div>
  );
}
