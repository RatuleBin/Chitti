"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

/**
 * The one thing that turns "an error appears" into a fixable report: which page, what the error
 * actually said, and a button that copies all of it. Deliberately boring — it has to work while
 * something else on the page is broken.
 */
export default function ErrorDetails({ error }: { error: Error & { digest?: string } }) {
  const [where, setWhere] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setWhere(window.location.pathname + window.location.search), 0);
    return () => clearTimeout(t);
  }, []);

  const message = (error.message || "").trim();

  async function copy() {
    const lines = [
      `page: ${where || "(unknown)"}`,
      `time: ${new Date().toISOString()}`,
      `error: ${error.name || "Error"}${message ? `: ${message}` : ""}`,
      error.digest ? `reference: ${error.digest}` : "",
      typeof navigator !== "undefined" ? `browser: ${navigator.userAgent}` : "",
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked — the text is on screen anyway
    }
  }

  return (
    <div className="mt-4 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-left">
      <div className="flex items-center gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">What went wrong</p>
        <button
          type="button"
          onClick={() => void copy()}
          className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
        >
          {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
          {copied ? "Copied" : "Copy details"}
        </button>
      </div>
      <p className="mt-1.5 break-all font-mono text-[11px] leading-relaxed text-slate-700">
        {where ? <span className="text-slate-500">{where}</span> : null}
        {message ? <span className="block text-rose-700">{message}</span> : null}
        {error.digest ? <span className="block text-slate-400">reference {error.digest}</span> : null}
      </p>
    </div>
  );
}
