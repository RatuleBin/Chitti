"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, Download, Loader2, MonitorSmartphone, Power, Send } from "lucide-react";
import { toast } from "./Toast";

type Started = { token: string; code: string; viewerUrl: string; downloadUrl: string; expiresAt: number; delivered?: boolean };

/**
 * Chitti Remote: our own agent, our own relay. The teammate runs the agent once and types the code;
 * from then on their screen is in the dashboard and their mouse and keyboard answer to it.
 */
export default function RemoteControlPanel({
  memberId,
  memberName,
  hasPhone,
}: {
  memberId: number | null;
  memberName: string;
  hasPhone: boolean;
}) {
  const first = memberName.split(" ")[0] || memberName;
  const [started, setStarted] = useState<Started | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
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
    setBusy(true);
    try {
      const res = await fetch("/api/remote/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, send }),
      });
      const d = (await res.json()) as Started & { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        toast(d.error || "Couldn't start a session", "error");
        return;
      }
      setStarted(d);
      if (send) {
        toast(d.delivered ? `Code sent to ${first} on WhatsApp` : "WhatsApp is not connected — send the code yourself", d.delivered ? "success" : "error");
      }
    } catch {
      toast("Couldn't start a session", "error");
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string, tag: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(tag);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      toast("Copy is blocked — read the code across yourself", "error");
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
    toast("Session closed");
  }

  const expired = left !== null && left <= 0;

  return (
    <div className="mt-2 border-t border-slate-100 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <MonitorSmartphone className="size-3.5 text-brand-600" />
          Take control · Chitti agent
        </p>
        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-500">
          ours
        </span>
        {!started ? (
          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void start(false)}
              disabled={busy || !memberId}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
              Get a code
            </button>
            {hasPhone ? (
              <button
                type="button"
                onClick={() => void start(true)}
                disabled={busy || !memberId}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <Send className="size-3.5" /> Send on WhatsApp
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {!started ? (
        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
          {memberName || "They"} runs the Chitti agent once — no admin, no third-party app, nothing left behind — and
          you get their screen with your own mouse and keyboard.
        </p>
      ) : (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
            <span className="text-[11px] text-slate-500">Code</span>
            <span className="font-mono text-lg font-semibold tracking-[0.2em] text-slate-900">
              {started.code.slice(0, 3)} {started.code.slice(3)}
            </span>
            <button
              type="button"
              onClick={() => void copy(started.code, "code")}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
            >
              {copied === "code" ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
              Copy
            </button>
            <span className={expired ? "text-[11px] font-medium text-rose-600" : "text-[11px] text-slate-500"}>
              {expired ? "code expired — start again" : left !== null ? `expires in ${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}` : ""}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={started.downloadUrl}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="size-3.5" /> ChittiAgent.exe
            </a>
            <Link
              href={started.viewerUrl}
              className="inline-flex h-8 items-center gap-2 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white transition hover:bg-brand-700"
            >
              Open control panel
            </Link>
            <button
              type="button"
              onClick={() => void stop()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium text-slate-500 hover:text-rose-600"
            >
              <Power className="size-3.5" /> End
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
            Send {first} the file and the code. Windows will warn about the file because it is new and unsigned —
            they should click <span className="font-medium text-slate-700">More info → Run anyway</span>. The panel
            comes alive once they type the code, and stops the moment either of you closes it.
          </p>
        </div>
      )}
    </div>
  );
}
