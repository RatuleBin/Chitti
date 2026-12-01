"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, MonitorPlay, RefreshCw, Send } from "lucide-react";
import { btn } from "./ui";
import { cn } from "@/lib/utils";

type Toast = { ok: boolean; text: string } | null;

async function runAction(body: Record<string, unknown>) {
  const res = await fetch("/api/actions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string; sent?: number };
  if (!res.ok) throw new Error(data.error || "Action failed");
  return data;
}

function useToast() {
  const [toast, setToast] = useState<Toast>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  return [toast, setToast] as const;
}

const errText = (err: unknown) => (err instanceof Error ? err.message : "Action failed");

export function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

/** One-tap WhatsApp check-in and reminder for the whole team. */
export function QuickActions({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useToast();

  async function go(action: "checkin" | "reminder") {
    setBusy(action);
    try {
      const res = await runAction({ action });
      setToast({ ok: true, text: res.message || "Done" });
      router.refresh();
    } catch (err) {
      setToast({ ok: false, text: errText(err) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={compact ? "inline-flex flex-wrap items-center gap-2" : "space-y-2"}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void go("checkin")}
          className={btn.secondary}
          title="Ask every active teammate for today's update on WhatsApp"
        >
          {busy === "checkin" ? (
            <Loader2 className="size-4 animate-spin text-emerald-600" />
          ) : (
            <RefreshCw className="size-4 text-emerald-600" />
          )}
          Send check-in
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void go("reminder")}
          className={btn.secondary}
          title="Politely nudge everyone who has not reported yet"
        >
          {busy === "reminder" ? (
            <Loader2 className="size-4 animate-spin text-slate-600" />
          ) : (
            <Send className="size-4 text-slate-500" />
          )}
          Nudge pending
        </button>
        <Link
          href="/recordings"
          className={btn.secondary}
          title="Record your screen, voice and camera"
        >
          <MonitorPlay className="size-4 text-brand-600" />
          Record screen
        </Link>
      </div>
      {toast && (
        <div
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium",
            toast.ok
              ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/80"
              : "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
          )}
        >
          {toast.ok && <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}

type AskUpdateProps = { memberId: number; name: string; compact?: boolean };

/** Small inline button that asks one teammate for today's update. */
export function AskUpdateButton({ memberId, name, compact = false }: AskUpdateProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useToast();
  return (
    <>
      <button
        onClick={async () => {
          setBusy(true);
          try {
            const res = await runAction({ action: "checkin", memberIds: [memberId] });
            setToast({ ok: true, text: res.message || `Asked ${name} for an update` });
            router.refresh();
          } catch (err) {
            setToast({ ok: false, text: errText(err) });
          } finally {
            setBusy(false);
          }
        }}
        disabled={busy}
        title={`Ask ${name} for an update now`}
        className={cn(
          "inline-flex items-center gap-1 rounded-lg font-semibold text-slate-600 ring-1 ring-slate-200 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50",
          compact ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-xs",
        )}
      >
        {busy ? <Loader2 className={cn("animate-spin", compact ? "size-3.5" : "size-4")} /> : <Send className={cn(compact ? "size-3.5" : "size-4")} />}
        Ping
      </button>
      {toast && (
        <span
          className={cn(
            "rounded-lg px-2 py-1 text-[11px] font-medium",
            toast.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700",
          )}
        >
          {toast.text}
        </span>
      )}
    </>
  );
}
