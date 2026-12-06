"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Loader2,
  MonitorSmartphone,
  Play,
  ShieldCheck,
  SquareTerminal,
  XCircle,
} from "lucide-react";
import type { SupportView } from "@/lib/support";

/**
 * The teammate's side. Nothing is installed and no third-party app is involved: they download
 * our small helper (or paste one line into PowerShell) and press play. Closing it — or pressing
 * Stop here — ends the session immediately.
 */
export default function SupportJoin({ view: initial }: { view: SupportView }) {
  const [view, setView] = useState<SupportView>(initial);
  const [copied, setCopied] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/support/session/${initial.token}`, { cache: "no-store" });
      if (!res.ok) return;
      const d = (await res.json()) as { view?: SupportView };
      if (d.view) setView(d.view);
    } catch {
      // offline — the next poll picks it up
    }
  }, [initial.token]);

  useEffect(() => {
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [refresh]);

  const scriptUrl = `${typeof window === "undefined" ? "" : window.location.origin}${view.downloadUrl}`;
  const oneLiner = useMemo(
    () =>
      `powershell -ExecutionPolicy Bypass -Command "& { $p=Join-Path $env:TEMP 'chitti-support.ps1'; Invoke-WebRequest '${scriptUrl}' -UseBasicParsing -OutFile $p; & $p }"`,
    [scriptUrl],
  );

  async function copy(text: string, tag: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(tag);
      setTimeout(() => setCopied(""), 1800);
    } catch {
      // clipboard blocked — the text is on screen to select by hand
    }
  }

  async function stop() {
    setBusy(true);
    try {
      await fetch(`/api/support/session/${view.token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stop: true }),
      });
      setView((v) => ({ ...v, status: "ended", live: false }));
    } finally {
      setBusy(false);
    }
  }

  const shell = "grid min-h-dvh place-items-center bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-10 text-slate-900";
  const card = "w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm";

  if (view.status === "ended" || view.status === "expired") {
    return (
      <main className={shell}>
        <div className={card}>
          <span className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500">
            <XCircle className="size-5" />
          </span>
          <h1 className="mt-3 text-center text-lg font-semibold">
            {view.status === "ended" ? "Support is finished" : "This request expired"}
          </h1>
          <p className="mt-1 text-center text-sm text-slate-600">
            {view.status === "ended"
              ? `${view.owner} closed the session. Nothing is being shared any more.`
              : `Nobody connected in time. Ask ${view.owner} for a new link when you are at your computer.`}
          </p>
        </div>
      </main>
    );
  }

  if (view.live) {
    return (
      <main className={shell}>
        <div className={card}>
          <span className="mx-auto grid size-11 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
            <Check className="size-5" />
          </span>
          <h1 className="mt-3 text-center text-lg font-semibold">{view.owner} is looking at your screen</h1>
          <p className="mt-1 text-center text-sm text-slate-600">
            Keep the helper window open. You can see the arrow move and the typing appear — that is {view.owner}.
          </p>
          <div className="mt-4 rounded-xl bg-slate-50 p-3 text-center text-xs text-slate-600">
            {view.agentOs || "Windows"}
            {view.agentHost ? ` · ${view.agentHost}` : ""}
          </div>
          <button
            type="button"
            onClick={() => void stop()}
            disabled={busy}
            className="mt-4 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />}
            Stop sharing now
          </button>
          <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
            Closing the helper window stops it too. Nothing is recorded, and everything in this session stays between
            you and {view.owner}.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className={shell}>
      <div className={card}>
        <span className="mx-auto grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-600">
          <MonitorSmartphone className="size-5" />
        </span>
        <h1 className="mt-3 text-center text-lg font-semibold">{view.owner} needs to help on this computer</h1>
        <p className="mt-1 text-center text-sm text-slate-600">
          {view.note || "A quick look at your screen to fix something together."}
        </p>

        <a
          href={view.downloadUrl}
          className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-semibold text-white transition hover:bg-slate-700"
        >
          <Download className="size-4" /> Download the helper
        </a>
        <p className="mt-1.5 text-center text-[11px] text-slate-500">
          Small script, no installer, no third-party app. It only talks to this dashboard.
        </p>

        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
            <SquareTerminal className="size-3.5" /> Windows: right-click the file → <span>Run with PowerShell</span>
          </p>
          <p className="mt-2 text-[11px] text-slate-500">Or paste this one line into PowerShell:</p>
          <div className="mt-1 flex items-start gap-1.5">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-white px-2 py-1.5 font-mono text-[10px] leading-relaxed text-slate-700 ring-1 ring-slate-200">
              {oneLiner}
            </code>
            <button
              type="button"
              onClick={() => void copy(oneLiner, "cmd")}
              className="grid size-7 shrink-0 place-items-center rounded-md border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100"
              title="Copy the command"
            >
              {copied === "cmd" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </button>
          </div>
        </div>

        <ol className="mt-4 space-y-2 text-xs text-slate-600">
          <li className="flex gap-2">
            <span className="grid size-4 shrink-0 place-items-center rounded-full bg-slate-900 text-[10px] font-bold text-white">
              1
            </span>
            Run it. A console window opens and says it is sharing.
          </li>
          <li className="flex gap-2">
            <span className="grid size-4 shrink-0 place-items-center rounded-full bg-slate-900 text-[10px] font-bold text-white">
              2
            </span>
            Keep that window open while {view.owner} works. This page turns green when they connect.
          </li>
          <li className="flex gap-2">
            <span className="grid size-4 shrink-0 place-items-center rounded-full bg-slate-900 text-[10px] font-bold text-white">
              3
            </span>
            Close the window (or press Stop here) to cut them off instantly.
          </li>
        </ol>

        {view.status === "opened" && (
          <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
            <Play className="size-3.5" /> Waiting for the helper to start…
          </p>
        )}
        <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
          The link is single-purpose and expires in two hours. Nothing runs in the background: when the window closes,
          sharing stops.
        </p>
      </div>
    </main>
  );
}
