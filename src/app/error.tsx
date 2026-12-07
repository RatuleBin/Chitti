"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";

/**
 * Boundary for every route outside the dashboard shell — the teammate's portal, a call link, a
 * support link, a shared recording, the login screen. Without this they fell through to Next.js's
 * bare "This page couldn't load" screen with nothing to act on.
 */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [where, setWhere] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setWhere(window.location.pathname + window.location.search), 0);
    return () => clearTimeout(t);
  }, []);

  return (
    <main className="grid min-h-dvh place-items-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <span className="mx-auto grid size-12 place-items-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
          <AlertTriangle className="size-5" />
        </span>
        <h1 className="mt-4 text-lg font-semibold text-slate-900">This page did not load</h1>
        <p className="mt-1 text-sm text-slate-600">
          The link is fine — the page failed while drawing itself. Reload usually clears it.
        </p>
        {error.digest || where ? (
          <p className="mt-2 break-all text-[11px] text-slate-400">
            {where ? <span className="font-mono">{where}</span> : null}
            {where && error.digest ? " · " : ""}
            {error.digest ? `ref ${error.digest}` : ""}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              reset();
              window.location.reload();
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-brand-700"
          >
            <RefreshCw className="size-4" /> Reload
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            Go to Chitti
          </Link>
        </div>
      </div>
    </main>
  );
}
