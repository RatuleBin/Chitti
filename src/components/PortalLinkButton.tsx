"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, Loader2, RefreshCw, X } from "lucide-react";
import { toast } from "./Toast";
import { btn } from "./ui";

/**
 * The teammate's private page: one tap to copy the link, one to send it on
 * WhatsApp, and a refresh button that quietly kills every old copy of it.
 */
export default function PortalLinkButton({
  memberId,
  memberName,
  phone,
  compact = false,
}: {
  memberId: number;
  memberName: string;
  phone?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function load(rotate = false) {
    setBusy(true);
    const res = await fetch(`/api/members/${memberId}/portal`, { method: rotate ? "POST" : "GET" });
    const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    setBusy(false);
    if (!res.ok || !data.url) {
      toast(data.error || "Could not reach that teammate's link.", "error");
      return;
    }
    setUrl(data.url);
    if (rotate) toast("New link ready. The old one no longer works.", "info");
  }

  async function openPanel() {
    setOpen(true);
    setCopied(false);
    if (!url) await load(false);
  }

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast("Portal link copied");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast("Could not copy. Select the link and copy it by hand.", "error");
    }
  }

  const first = memberName.trim().split(/\s+/)[0] || memberName;
  const waPhone = (phone ?? "").replace(/[^\d]/g, "");
  const waText = `Hi ${first}, here is your own page with your tasks, payments and clips: ${url ?? ""}`;

  return (
    <>
      <button
        onClick={() => void openPanel()}
        title={`Private portal link for ${memberName}`}
        className={
          compact
            ? "grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            : btn.secondary
        }
      >
        <KeyRound className="size-4" />
        {!compact && " Portal link"}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-4 sm:items-center"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${memberName} portal link`}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{memberName}&rsquo;s own page</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Their tasks, projects, payment history, job clips and a video room. Nothing about anyone else.
                </p>
              </div>
              <button onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="size-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-2">
              <code className="min-w-0 flex-1 truncate text-xs text-slate-600">{url ?? "Preparing the link"}</code>
              {busy && <Loader2 className="size-4 animate-spin text-slate-400" />}
            </div>

            <div className="flex flex-wrap gap-2">
              <button onClick={() => void copy()} disabled={!url} className={btn.primary}>
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? "Copied" : "Copy link"}
              </button>
              {waPhone && url && (
                <a
                  href={`https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`}
                  target="_blank"
                  rel="noreferrer"
                  className={btn.secondary}
                >
                  Send on WhatsApp
                </a>
              )}
              <button onClick={() => void load(true)} disabled={busy} className={btn.secondary}>
                <RefreshCw className="size-4" /> New link
              </button>
            </div>

            <p className="text-xs text-slate-500">
              The link is unguessable. If it ever leaks, hit New link and every old copy stops working instantly.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
