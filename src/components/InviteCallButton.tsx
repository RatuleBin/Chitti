"use client";

import { useState } from "react";
import { Check, Copy, Loader2, Send, Video } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One tap: a private room link goes out on WhatsApp, and the teammate lands straight in the call.
 * The link is per call, unguessable, and expires after 12 hours.
 */
export default function InviteCallButton({
  memberId,
  memberName,
  initialUrl,
  className,
}: {
  memberId: number;
  memberName: string;
  initialUrl?: string | null;
  className?: string;
}) {
  const first = memberName.split(" ")[0] || memberName;
  const [url, setUrl] = useState(initialUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function invite() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/call/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId }),
      });
      const data = (await res.json()) as { ok?: boolean; url?: string; delivered?: boolean; error?: string };
      if (!res.ok || !data.ok || !data.url) throw new Error(data.error || "Could not create the invite");
      setUrl(data.url);
      setSent(true);
      if (!data.delivered) setError("The link is ready, but WhatsApp did not confirm delivery — copy it across.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the invite");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Copy failed — select the link and copy it by hand.");
    }
  }

  return (
    <div className={cn("space-y-2", className)}>
      <button
        type="button"
        onClick={() => void invite()}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
        {sent ? "Send again" : "Send call link"}
      </button>

      {url ? (
        <div className="flex items-center gap-1.5">
          <input
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-[11px] text-slate-600"
          />
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
          >
            {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      ) : null}

      <p className="text-[11px] text-slate-500">
        {sent ? (
          <span className="inline-flex items-center gap-1 text-emerald-700">
            <Video className="size-3" /> Sent to {first} on WhatsApp — the room connects the moment they tap it.
          </span>
        ) : (
          <>Sends {first} a WhatsApp message with a link that opens this exact room. No install, no login.</>
        )}
      </p>
      {error ? <p className="text-[11px] text-rose-600">{error}</p> : null}
    </div>
  );
}
