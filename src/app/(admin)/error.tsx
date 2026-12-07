"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { btn } from "@/components/ui";

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [where, setWhere] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setWhere(window.location.pathname + window.location.search), 0);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="mx-auto max-w-lg py-12 text-center">
      <div className="mx-auto grid size-12 place-items-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
        <AlertTriangle className="size-5" />
      </div>
      <h1 className="mt-4 text-lg font-semibold text-slate-900">This page could not load</h1>
      <p className="mt-1 text-sm text-slate-500">
        Nothing was lost — the server just failed to answer. Try again; if it keeps happening, check the disk and
        backup cards in Settings, then the logs on the server.
      </p>
      {error.message && (
        <p className="mt-3 break-words rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-500">
          {error.message}
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            reset();
            window.location.reload();
          }}
          className={btn.primary}
        >
          <RotateCcw /> Reload the page
        </button>
        <Link href="/" className={btn.secondary}>
          Back to today
        </Link>
      </div>
    </div>
  );
}
