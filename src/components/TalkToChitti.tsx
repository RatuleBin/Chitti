"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Briefcase, Bot, Check, Copy, Crown, FlaskConical, Loader2, Send, Sparkles, User, Wand2, Zap } from "lucide-react";
import { Card, Pill, WaText, btn, inputCls } from "./ui";
import { DELIVERY_LABEL, KIND_LABEL, cn, formatTime } from "@/lib/utils";

type Member = { id: number; name: string; role: string };
type ClientOption = { id: number; name: string; company: string; project: string };
type Msg = { id: number; direction: "in" | "out"; kind: string; content: string; delivery: string | null; createdAt: string };
type Effect = { id: number; content: string; kind: string; delivery: string | null; createdAt: string; threadName: string; threadKind: string };
type As = "owner" | "member" | "client" | "contact";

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
  const [as, setAs] = useState<As>("owner");
  const [memberId, setMemberId] = useState<number | null>(members[0]?.id ?? null);
  const [clientId, setClientId] = useState<number | null>(clients[0]?.id ?? null);
  const [contactName, setContactName] = useState("Mr. Hasan (client)");
  const [contactPhone, setContactPhone] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [effects, setEffects] = useState<Effect[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [polishing, setPolishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftInput, setDraftInput] = useState("");
  const [polishedResult, setPolishedResult] = useState("");
  const [polishBusy, setPolishBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const member = members.find((m) => m.id === memberId) ?? null;
  const activeClient = clients.find((c) => c.id === clientId) ?? null;
  const other = members.find((m) => m.id !== memberId);
  const boss = ownerName.trim() || "your manager";
  const firstMember = members[0] ? members[0].name.split(" ")[0] : "Rafi";
  const firstClient = clients[0] ? clients[0].name : "Black Star Beauty";

  const examples: string[] =
    as === "owner"
      ? [
          `send update to client ${firstClient}: we finished the homepage hero layout and mobile menu today`,
          "how are my clients doing?",
          `pls tell ${firstMember} he dont sent login fix yet ask him finish tmrw`,
          "what are my gmail products and subscriptions?",
          "super brain briefing",
          "deploy now",
          "polish: i cant join metting today bcz client call pls move tmrw 11am",
          `kudos to ${firstMember} for shipping the checkout fix ahead of schedule`,
        ]
      : as === "member"
        ? [
            `yday i completd checkout page ui. today im working on payment api. stuck waiting for api keys from ${other ? other.name.split(" ")[0] : "Karim"}`,
            "finshed dashboard charts and now writing tests",
            "hi",
            "im feeling sick today cant work",
          ]
        : as === "client"
          ? [
              "Hi! How is the progress going on our website concept and next milestone?",
              "Please update the homepage hero headline and make the booking button larger on mobile.",
              `Could we hop on a quick call with ${boss} tomorrow regarding the invoice?`,
            ]
          : [
              `Hi, is ${boss} available for a quick call today? It is urgent regarding the invoice.`,
              "Assalamu alaikum, are you free later this afternoon?",
              "Congratulations! You won a prize, click here to claim",
            ];

  const load = useCallback(async () => {
    const params = new URLSearchParams({ as });
    if (as === "member" && memberId) params.set("memberId", String(memberId));
    if (as === "client" && clientId) params.set("clientId", String(clientId));
    if (as === "contact" && contactPhone) params.set("phone", contactPhone);
    if ((as === "member" && !memberId) || (as === "client" && !clientId)) {
      setMsgs([]);
      return;
    }
    try {
      const res = await fetch(`/api/simulate?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (res.ok) setMsgs(data.messages ?? []);
    } catch {
      // ignore
    }
  }, [as, memberId, clientId, contactPhone]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      setEffects([]);
      setError(null);
      return load();
    });
  }, [load]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [msgs.length, sending]);

  async function polishComposer() {
    const text = input.trim();
    if (!text || polishing) return;
    setPolishing(true);
    try {
      const res = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "polish", text }),
      });
      const data = (await res.json()) as { text?: string };
      if (res.ok && data.text) setInput(data.text);
    } finally {
      setPolishing(false);
    }
  }

  async function runStandalonePolish() {
    const text = draftInput.trim();
    if (!text || polishBusy) return;
    setPolishBusy(true);
    try {
      const res = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "polish", text }),
      });
      const data = (await res.json()) as { text?: string };
      if (res.ok && data.text) setPolishedResult(data.text);
    } finally {
      setPolishBusy(false);
    }
  }

  async function copyPolished() {
    if (!polishedResult) return;
    try {
      await navigator.clipboard.writeText(polishedResult);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  }

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || sending) return;
    if ((as === "member" && !memberId) || (as === "client" && !clientId)) return;
    setSending(true);
    setError(null);
    setInput("");
    const temp: Msg = { id: -Date.now(), direction: "in", kind: "chat", content: text, delivery: null, createdAt: new Date().toISOString() };
    setMsgs((prev) => [...prev, temp]);
    try {
      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ as, memberId, clientId, name: contactName, phone: contactPhone, text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong");
      setMsgs(data.messages ?? []);
      setEffects(data.effects ?? []);
      if (as === "contact" && data.sender?.phone) setContactPhone(data.sender.phone);
    } catch (err) {
      setMsgs((prev) => prev.filter((m) => m.id !== temp.id));
      setInput(text);
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setSending(false);
    }
  }

  const senderLabel =
    as === "owner"
      ? `You (${boss})`
      : as === "member"
        ? (member?.name ?? "Team member")
        : as === "client"
          ? `${activeClient?.name ?? "Client"} (client)`
          : contactName || "Outside contact";

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200/70 pb-4">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-700">Live Conversational Studio</div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Talk to {assistantName}</h1>
        <p className="mt-1 text-sm text-slate-500">
          Write in quick shorthand or rough grammar anytime. {assistantName} understands your intent, polishes outgoing messages into warm human prose, and never uses robotic symbols or emojis.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-white/80 p-2.5 shadow-2xs backdrop-blur-xs">
        <span className="px-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">Perspective</span>
        <button onClick={() => setAs("owner")} className={cn("inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition", as === "owner" ? "bg-violet-600 text-white shadow-xs" : "bg-slate-50 text-slate-600 ring-1 ring-inset ring-slate-200/80 hover:bg-slate-100")}>
          <Crown className="size-3.5" /> You (manager)
        </button>
        {members.map((m) => (
          <button
            key={m.id}
            onClick={() => {
              setAs("member");
              setMemberId(m.id);
            }}
            className={cn("rounded-xl px-3 py-1.5 text-xs font-semibold transition", as === "member" && memberId === m.id ? "bg-emerald-600 text-white shadow-xs" : "bg-slate-50 text-slate-600 ring-1 ring-inset ring-slate-200/80 hover:bg-slate-100")}
          >
            {m.name}
          </button>
        ))}
        {clients.map((c) => (
          <button
            key={`client-${c.id}`}
            onClick={() => {
              setAs("client");
              setClientId(c.id);
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition",
              as === "client" && clientId === c.id
                ? "bg-sky-600 text-white shadow-xs"
                : "bg-slate-50 text-slate-600 ring-1 ring-inset ring-slate-200/80 hover:bg-slate-100",
            )}
          >
            <Briefcase className="size-3.5" /> {c.name}
          </button>
        ))}
        <button onClick={() => setAs("contact")} className={cn("inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition", as === "contact" ? "bg-slate-900 text-white shadow-xs" : "bg-slate-50 text-slate-600 ring-1 ring-inset ring-slate-200/80 hover:bg-slate-100")}>
          <User className="size-3.5" /> Outside contact
        </button>
        {!members.length && <span className="text-xs text-slate-400">Add team members or load the demo team on the Team page to simulate them.</span>}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
        <Card className="flex h-[calc(100dvh-16rem)] min-h-[540px] flex-col overflow-hidden">
          <div className="flex items-center gap-3 bg-linear-to-r from-slate-950 via-slate-900 to-emerald-950 px-4 py-3.5 text-white">
            <div className="relative grid size-10 place-items-center rounded-xl bg-linear-to-br from-emerald-400 to-teal-600 text-white shadow-md shadow-emerald-500/20 ring-1 ring-white/25">
              <Bot className="size-5" />
              <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-300 ring-2 ring-slate-900" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold leading-tight">{assistantName}</div>
              <div className="truncate text-xs text-slate-300">
                {aiConfigured ? "Super Brain AI online" : "Smart human rule mode"} · chatting with {senderLabel}
              </div>
            </div>
            {as !== "owner" && (
              <Pill className="bg-white/10 text-emerald-200 ring-white/20">
                <FlaskConical className="size-3" /> sandbox
              </Pill>
            )}
          </div>
          {as === "contact" && (
            <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-2">
              <span className="text-xs text-slate-500">Contact name</span>
              <input
                value={contactName}
                onChange={(e) => {
                  setContactName(e.target.value);
                  setContactPhone("");
                }}
                className="flex-1 rounded-lg border border-slate-200 px-2 py-1 text-sm outline-none focus:border-emerald-400"
              />
            </div>
          )}
          <div ref={scrollRef} className="scrollbar-thin flex-1 space-y-3 overflow-y-auto bg-[#efeae2] px-4 py-5">
            {msgs.length === 0 && !sending && (
              <div className="mx-auto max-w-sm rounded-xl bg-white/85 p-4 text-center text-sm text-slate-600 shadow-sm">
                {as === "owner"
                  ? `This is your direct chat with ${assistantName}. Type rough instructions or messages and ${assistantName} will polish and deliver them smoothly.`
                  : as === "member"
                    ? `You are simulating ${member?.name ?? "a team member"} on WhatsApp. Send a quick work update or time off note.`
                    : "You are simulating an outside client or contact messaging your WhatsApp."}
              </div>
            )}
            {msgs.map((m) => {
              const mine = m.direction === "in";
              return (
                <div key={m.id} className={cn("flex animate-fade-in", mine ? "justify-end" : "justify-start")}>
                  <div className={cn("max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm", mine ? "rounded-tr-sm bg-[#d9fdd3] text-slate-900" : "rounded-tl-sm bg-white text-slate-800", m.id < 0 && "opacity-70")}>
                    {!mine && m.kind !== "chat" && (
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">{KIND_LABEL[m.kind] ?? m.kind}</div>
                    )}
                    <div className="whitespace-pre-wrap break-words">
                      <WaText text={m.content} />
                    </div>
                    <div className="mt-1 text-right text-[10px] text-slate-400">{formatTime(m.createdAt)}</div>
                  </div>
                </div>
              );
            })}
            {sending && (
              <div className="flex justify-start">
                <div className="flex gap-1 rounded-xl rounded-tl-sm bg-white px-4 py-3 shadow-sm">
                  {[0, 150, 300].map((d) => (
                    <span key={d} className="size-2 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: `${d}ms` }} />
                  ))}
                </div>
              </div>
            )}
          </div>
          {error && <div className="border-t border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-700">{error}</div>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
            className="flex items-end gap-2 border-t border-slate-200 bg-white p-3"
          >
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              rows={1}
              placeholder={as === "owner" ? `Tell ${assistantName} what to do (even in rough shorthand)...` : `Message as ${senderLabel}...`}
              className={cn(inputCls, "max-h-32 min-h-11 flex-1 resize-none")}
            />
            <button
              type="button"
              onClick={polishComposer}
              disabled={!input.trim() || polishing || sending}
              title="Fix grammar and polish into natural human wording"
              className={cn(btn.secondary, "h-11 px-3")}
            >
              {polishing ? <Loader2 className="animate-spin" /> : <Sparkles className="text-emerald-600" />}
              <span className="hidden sm:inline">Polish</span>
            </button>
            <button type="submit" disabled={!input.trim() || sending || (as === "member" && !memberId) || (as === "client" && !clientId)} className={cn(btn.primary, "h-11")}>
              {sending ? <Loader2 className="animate-spin" /> : <Send />}
            </button>
          </form>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Sparkles className="size-4 text-emerald-600" /> Human Message Polisher
            </div>
            <p className="mb-3 text-xs text-slate-500">
              Paste any rough or grammatically broken note and {assistantName} will turn it into clean, natural human wording.
            </p>
            <textarea
              rows={2}
              value={draftInput}
              onChange={(e) => setDraftInput(e.target.value)}
              placeholder="e.g. i cant join metting today pls move tmrw 11am"
              className={cn(inputCls, "text-xs")}
            />
            <div className="mt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={runStandalonePolish}
                disabled={!draftInput.trim() || polishBusy}
                className={cn(btn.secondary, "py-1.5 text-xs")}
              >
                {polishBusy ? <Loader2 className="animate-spin" /> : <Sparkles className="text-emerald-600" />} Fix & format
              </button>
            </div>
            {polishedResult && (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-slate-800">
                <p className="whitespace-pre-wrap leading-relaxed">{polishedResult}</p>
                <div className="mt-2 flex justify-end gap-2">
                  <button type="button" onClick={copyPolished} className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline">
                    {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Wand2 className="size-4 text-emerald-600" /> Try saying
            </div>
            <div className="flex flex-col gap-2">
              {examples.map((ex) => (
                <button
                  key={ex}
                  onClick={() => send(ex)}
                  disabled={sending || (as === "member" && !memberId) || (as === "client" && !clientId)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-50"
                >
                  {ex}
                </button>
              ))}
            </div>
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Zap className="size-4 text-emerald-600" /> What {assistantName} sent out
            </div>
            {effects.length === 0 ? (
              <p className="text-sm text-slate-400">Polished messages {assistantName} sends to teammates, contacts, or alerts to you appear here.</p>
            ) : (
              <ul className="space-y-2.5">
                {effects.map((e) => (
                  <li key={e.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-semibold text-slate-800">To {e.threadKind === "owner" ? "You" : e.threadName}</span>
                      <Pill>{KIND_LABEL[e.kind] ?? e.kind}</Pill>
                      {e.delivery && <span className="text-slate-400">{DELIVERY_LABEL[e.delivery] ?? e.delivery}</span>}
                    </div>
                    <p className="mt-1.5 line-clamp-4 whitespace-pre-wrap text-sm text-slate-600">
                      <WaText text={e.content} />
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
