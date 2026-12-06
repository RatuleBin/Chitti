"use client";

import { useEffect, useState } from "react";
import { Check, ExternalLink, KeyRound, Loader2, ShieldAlert, X } from "lucide-react";
import { toast } from "./Toast";

const TTL_MS = 10 * 60_000;

function mmss(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Full mouse-and-keyboard control with nothing to install.
 *
 * Windows already ships Quick Assist. The owner opens it on their own PC and Microsoft gives them
 * a six-digit code; that code is pasted here, and Chitti puts it in front of the teammate on
 * WhatsApp together with the four clicks. The code is single-use and dies after ten minutes.
 */
export default function AssistPanel({
  memberId,
  memberName,
  helpCode,
  helpCodeAt,
}: {
  memberId: number;
  memberName: string;
  helpCode: string;
  helpCodeAt: string | null;
}) {
  const first = memberName.split(" ")[0] || memberName;
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ code: string; at: string } | null>(
    helpCode && helpCodeAt ? { code: helpCode, at: helpCodeAt } : null,
  );
  const [now, setNow] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    const first = setTimeout(() => setNow(Date.now()), 0);
    return () => {
      clearInterval(t);
      clearTimeout(first);
    };
  }, []);

  const left = sent && now ? new Date(sent.at).getTime() + TTL_MS - now : null;
  const expired = left !== null && left <= 0;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/support/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, code }),
      });
      const d = (await res.json()) as { ok?: boolean; delivered?: boolean; sentAt?: string; error?: string };
      if (!res.ok || !d.ok) {
        toast(d.error || "Couldn't send the code", "error");
        return;
      }
      const digits = code.replace(/\D/g, "");
      setSent({ code: digits, at: d.sentAt ?? new Date().toISOString() });
      setCode("");
      toast(
        d.delivered
          ? `Code sent to ${first} on WhatsApp — they have 10 minutes to type it`
          : `${first} has no live WhatsApp session — read them the code yourself`,
        d.delivered ? "success" : "error",
      );
    } catch {
      toast("Couldn't send the code", "error");
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    setBusy(true);
    try {
      await fetch("/api/support/assist", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId }),
      });
      setSent(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
      <div className="flex items-center gap-1.5">
        <KeyRound className="size-3.5 text-indigo-600" />
        <p className="text-[11px] font-semibold text-indigo-900">Full control · Windows Quick Assist</p>
        <span className="rounded-full bg-white px-1.5 py-0.5 text-[9px] font-semibold text-indigo-600 ring-1 ring-indigo-200">
          no install
        </span>
      </div>

      <ol className="mt-1.5 list-decimal space-y-0.5 pl-4 text-[11px] leading-relaxed text-slate-600">
        <li>
          On <strong className="font-semibold text-slate-700">your own Windows PC</strong>, press the Windows key, type{" "}
          <strong className="font-semibold text-slate-700">Quick Assist</strong>, press Enter.
        </li>
        <li>
          Click <strong className="font-semibold text-slate-700">Assist another person</strong> and sign in with your
          Microsoft account — it shows a six-digit code.
        </li>
        <li>Paste the code here and press Send. {first} gets the steps on WhatsApp.</li>
        <li>
          When they type it, choose{" "}
          <strong className="font-semibold text-slate-700">Take full control</strong> in Quick Assist. Their mouse and
          keyboard are yours.
        </li>
      </ol>

      <form onSubmit={send} className="mt-2 flex flex-wrap items-center gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123 456"
          aria-label="Quick Assist code"
          className="h-8 w-28 rounded-lg border border-slate-300 bg-white px-2 text-center font-mono text-sm tracking-[0.15em] text-slate-900 outline-none focus:border-indigo-400"
        />
        <button
          type="submit"
          disabled={busy || code.replace(/\D/g, "").length !== 6}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {sent ? "Send new code" : "Send code"}
        </button>
        <a
          href="ms-quick-assist:"
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50"
          title="Opens Quick Assist if this PC runs Windows"
        >
          <ExternalLink className="size-3" /> Open Quick Assist
        </a>
        {sent ? (
          <button
            type="button"
            onClick={() => void clear()}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium text-slate-500 hover:text-slate-700"
          >
            <X className="size-3" /> Clear
          </button>
        ) : null}
      </form>

      {sent ? (
        <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
          <Check className="size-3 text-emerald-600" />
          <span className="font-mono text-xs font-semibold tracking-[0.15em] text-slate-800">
            {sent.code.slice(0, 3)} {sent.code.slice(3)}
          </span>
          <span className="text-slate-500">
            sent at {new Date(sent.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
          {left !== null ? (
            <span className={expired ? "font-medium text-rose-600" : "text-slate-500"}>
              · {expired ? "expired — send a new one" : `dies in ${mmss(left)}`}
            </span>
          ) : null}
        </p>
      ) : (
        <p className="mt-1.5 flex items-start gap-1 text-[10px] text-slate-500">
          <ShieldAlert className="mt-0.5 size-3 shrink-0" />
          The code is one-shot and expires after 10 minutes. Nothing is installed on their PC and they can close Quick
          Assist at any moment. Quick Assist needs Windows on your own PC too — from a phone or Mac, use the screen
          share above.
        </p>
      )}

      {expired ? (
        <p className="mt-1 text-[10px] text-slate-500">
          Codes die quickly. Open Quick Assist again, take the fresh code, and paste it above.
        </p>
      ) : null}
    </div>
  );
}
