"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, Download, Loader2, MonitorSmartphone, Send, ShieldCheck, XCircle } from "lucide-react";
import type { SupportView } from "@/lib/support";

type Props = { view: SupportView };

const shell =
  "grid min-h-dvh place-items-center bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-10 text-slate-900";
const card = "w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm";

export default function SupportJoin({ view: initial }: Props) {
  const [view, setView] = useState<SupportView>(initial);
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [permanent, setPermanent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/support/session/${view.token}`, { cache: "no-store" });
      if (!res.ok) return;
      const d = (await res.json()) as { view?: SupportView };
      if (d.view) setView(d.view);
    } catch {
      // offline — the next poll picks it up
    }
  }, [view.token]);

  useEffect(() => {
    const t = setInterval(refresh, 8000);
    return () => clearInterval(t);
  }, [refresh]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/support/session/${view.token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, password, permanent }),
      });
      const d = (await res.json()) as { ok?: boolean; error?: string; status?: string };
      if (!d.ok) {
        setError(d.error || "Couldn't send that. Try again.");
        return;
      }
      setView((v) => ({ ...v, status: "ready" }));
    } catch {
      setError("No connection. Check your internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyId() {
    try {
      await navigator.clipboard.writeText(view.rustdeskId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked — the number is on screen anyway
    }
  }

  if (view.status === "expired" || view.status === "ended") {
    return (
      <main className={shell}>
        <div className={card}>
          <span className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500">
            <XCircle className="size-5" />
          </span>
          <h1 className="mt-3 text-center text-lg font-semibold">
            {view.status === "ended" ? "This request is finished" : "This request expired"}
          </h1>
          <p className="mt-1 text-center text-sm text-slate-600">
            {view.status === "ended"
              ? `${view.owner} closed the support request. Nothing is shared.`
              : `Nobody shared a code in time. Ask ${view.owner} for a new link when you are at your computer.`}
          </p>
        </div>
      </main>
    );
  }

  if (view.status === "ready") {
    return (
      <main className={shell}>
        <div className={card}>
          <span className="mx-auto grid size-11 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="size-5" />
          </span>
          <h1 className="mt-3 text-center text-lg font-semibold">Sent — {view.owner} is connecting</h1>
          <p className="mt-1 text-center text-sm text-slate-600">
            Keep RustDesk open on this computer. A window will appear asking to allow the connection — accept it and{" "}
            {view.owner} can see and control the screen.
          </p>
          <div className="mt-4 rounded-xl bg-slate-50 p-3 text-center">
            <p className="text-[11px] uppercase tracking-wide text-slate-400">Your ID</p>
            <p className="mt-0.5 font-mono text-lg font-semibold tracking-wide">{view.rustdeskId}</p>
          </div>
          <button
            type="button"
            onClick={copyId}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <Copy className="size-4" /> {copied ? "Copied" : "Copy my ID"}
          </button>
          <p className="mt-4 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
            You can stop it any time: close RustDesk or click “Disconnect” in its window. Nothing else on your computer
            is shared with anyone but {view.owner}.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className={shell}>
      <form onSubmit={submit} className={card}>
        <span className="mx-auto grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-600">
          <MonitorSmartphone className="size-5" />
        </span>
        <h1 className="mt-3 text-center text-lg font-semibold">{view.owner} needs to help on this computer</h1>
        <p className="mt-1 text-center text-sm text-slate-600">
          {view.note ? view.note : "A quick look at your screen to fix something together."}
        </p>

        <ol className="mt-5 space-y-2.5 text-sm">
          <li className="flex gap-2.5">
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
              1
            </span>
            <span className="text-slate-700">
              Install RustDesk (once, free) —{" "}
              <a
                href={view.download}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 font-semibold text-brand-700 underline"
              >
                <Download className="size-3.5" /> download
              </a>
              . Already have it? Open it.
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
              2
            </span>
            <span className="text-slate-700">
              On the RustDesk start screen you see <strong>Your ID</strong> and a <strong>password</strong>. Copy both
              below.
            </span>
          </li>
        </ol>

        <label className="mt-4 block text-xs font-medium text-slate-600" htmlFor="rd-id">
          RustDesk ID
        </label>
        <input
          id="rd-id"
          value={id}
          onChange={(e) => setId(e.target.value)}
          inputMode="numeric"
          autoComplete="off"
          placeholder="123 456 789"
          className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm outline-none focus:border-brand-500"
        />

        <label className="mt-3 block text-xs font-medium text-slate-600" htmlFor="rd-pw">
          Password shown under it
        </label>
        <input
          id="rd-pw"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="off"
          placeholder="e.g. 4x8k2m9q"
          className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm outline-none focus:border-brand-500"
        />

        <label className="mt-3 flex items-start gap-2 text-[11px] text-slate-600">
          <input
            type="checkbox"
            checked={permanent}
            onChange={(e) => setPermanent(e.target.checked)}
            className="mt-0.5 size-3.5 rounded border-slate-300"
          />
          <span>
            Use my saved permanent password, so {view.owner} does not have to ask again later. Leave this off to share a
            one-time password only.
          </span>
        </label>

        {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}

        <button
          type="submit"
          disabled={busy || !id.trim() || !password.trim()}
          className="mt-4 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:opacity-60"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          Send to {view.owner}
        </button>

        <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
          Nothing is shared until you send the code, and the code stops working when the session ends or after two
          hours.
        </p>
      </form>
    </main>
  );
}
