"use client";

import { useCallback, useEffect, useState } from "react";
import { MonitorSmartphone, ShieldCheck, StopCircle, XCircle } from "lucide-react";
import SupportShare from "./SupportShare";
import type { SupportView } from "@/lib/support";

/**
 * The teammate's side: open the link, press one button, share the screen.
 * No download, no install, no account — the browser does the work.
 */
export default function SupportJoin({ view: initial }: { view: SupportView }) {
  const [view, setView] = useState<SupportView>(initial);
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
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [refresh]);

  async function stop() {
    setBusy(true);
    try {
      await fetch(`/api/support/session/${view.token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stop: true }),
      });
      setView((v) => ({ ...v, status: "ended" }));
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

  return (
    <main className={shell}>
      <div className={card}>
        <span className="mx-auto grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-600">
          <MonitorSmartphone className="size-5" />
        </span>
        <h1 className="mt-3 text-center text-lg font-semibold">{view.owner} needs to see this computer</h1>
        <p className="mt-1 text-center text-sm text-slate-600">
          {view.note || "A quick look at your screen to fix something together."}
        </p>

        <SupportShare token={view.token} owner={view.owner} onStop={() => void stop()} />

        <div className="mt-5 flex items-start gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
          <span>
            You choose exactly what to share — one window, a tab or the whole screen — and the browser shows a “Stop
            sharing” bar the whole time. The link stops working in two hours.
          </span>
        </div>

        <button
            type="button"
            onClick={() => void stop()}
            disabled={busy}
          className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 transition hover:text-rose-600 disabled:opacity-50"
        >
          <StopCircle className="size-3.5" /> Close this request instead
        </button>
      </div>
    </main>
  );
}
