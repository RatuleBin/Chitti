"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, Loader2, MonitorSmartphone, Send, ShieldCheck, X } from "lucide-react";
import RemoteScreen from "./RemoteScreen";
import { toast } from "./Toast";
import { cn } from "@/lib/utils";

type Started = { token: string; code: string; expiresAt: number; downloadUrl: string; delivered?: boolean };

/**
 * "Control their computer" from inside a call. The teammate runs the Chitti agent once and types a
 * code; from then on their screen is here and your mouse and keyboard answer to it. The video
 * call keeps running alongside — you talk while you fix.
 */
export default function CallRemotePanel({
  memberId,
  memberName,
  phone,
  onClose,
}: {
  memberId: number | null;
  memberName: string;
  phone: string | null;
  onClose: () => void;
}) {
  const first = memberName.split(" ")[0] || memberName || "They";
  const [started, setStarted] = useState<Started | null>(null);
  const [busy, setBusy] = useState<"code" | "send" | null>(null);
  const [copied, setCopied] = useState(false);
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!started) return;
    const tick = () => setLeft(started.expiresAt - Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [started]);

  async function start(send: boolean) {
    if (!memberId) return;
    setBusy(send ? "send" : "code");
    try {
      const res = await fetch("/api/remote/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, send }),
      });
      const d = (await res.json().catch(() => ({}))) as Started & { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        toast(d.error || "Could not start a control session", "error");
        return;
      }
      setStarted(d);
      setCopied(false);
      if (send) {
        toast(
          d.delivered ? `Code sent to ${first} on WhatsApp` : "WhatsApp is not connected — read the code out or send it yourself",
          d.delivered ? "success" : "error",
        );
      }
    } catch {
      toast("Could not start a control session", "error");
    } finally {
      setBusy(null);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast("Copy is blocked — read the code out instead", "error");
    }
  }

  async function stop() {
    if (!started) return;
    await fetch("/api/remote/end", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: started.token }),
    }).catch(() => null);
    setStarted(null);
    setLeft(null);
  }

  const expired = left !== null && left <= 0;
  const code = started?.code ?? "";

  return (
    <div className="flex h-full min-h-0 flex-col bg-white text-slate-900">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <MonitorSmartphone className="size-4 shrink-0 text-brand-600" />
            Control {first}&apos;s computer
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
            Your mouse and keyboard on their PC, through Chitti&apos;s own relay. Nothing third-party — and it stops the
            moment either of you ends it. The call keeps running while you work.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close remote control"
          className="grid size-8 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {!started ? (
          <>
            <ol className="space-y-2 text-xs text-slate-600">
              <li className="flex gap-2.5">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-50 text-[10px] font-bold text-brand-700">1</span>
                <span>
                  <span className="font-semibold text-slate-800">{first} runs the Chitti agent once.</span> A small program from this
                  server — no admin rights, nothing installed, nothing left behind.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-50 text-[10px] font-bold text-brand-700">2</span>
                <span>
                  <span className="font-semibold text-slate-800">They type the code</span> the agent asks for. It appears here as soon as you start.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-50 text-[10px] font-bold text-brand-700">3</span>
                <span>
                  <span className="font-semibold text-slate-800">You take over.</span> Their screen opens in this panel with your cursor on it.
                </span>
              </li>
            </ol>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void start(true)}
                disabled={busy !== null || !memberId || !phone}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 text-xs font-semibold text-white shadow-[0_1px_2px_rgba(106,84,230,0.28)] transition hover:bg-brand-700 disabled:opacity-50"
              >
                {busy === "send" ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                Send code on WhatsApp
              </button>
              <button
                type="button"
                onClick={() => void start(false)}
                disabled={busy !== null || !memberId}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                {busy === "code" ? <Loader2 className="size-3.5 animate-spin" /> : <MonitorSmartphone className="size-3.5" />}
                Get a code only
              </button>
            </div>
            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
              {phone
                ? `The code and the download link go to ${first} on WhatsApp. Windows may warn about the file — More info → Run anyway.`
                : `${first} has no WhatsApp number in Chitti, so read the code out to them and send the agent file yourself.`}
            </p>
          </>
        ) : (
          <>
            <div
              className={cn(
                "flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2.5",
                expired ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-slate-50",
              )}
            >
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Code for {first}</p>
                <p className="font-mono text-2xl font-semibold tracking-[0.3em] text-slate-900">
                  {code.slice(0, 3)} {code.slice(3)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copy(code)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100"
              >
                {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
              <span className={cn("ml-auto text-[11px] font-medium", expired ? "text-rose-600" : "text-slate-500")}>
                {expired
                  ? "Code expired — start a new one"
                  : left !== null
                    ? `Expires in ${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}`
                    : ""}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={started.downloadUrl}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Download className="size-3.5" /> ChittiAgent.exe
              </a>
              {expired ? (
                <button
                  type="button"
                  onClick={() => void start(Boolean(phone))}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-[11px] font-semibold text-white transition hover:bg-brand-700"
                >
                  New code
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void stop()}
                className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium text-slate-500 transition hover:text-rose-600"
              >
                End session
              </button>
            </div>

            <RemoteScreen token={started.token} />
          </>
        )}
      </div>
    </div>
  );
}
