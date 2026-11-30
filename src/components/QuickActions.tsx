"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2, FileText, Loader2, RefreshCw, Send } from "lucide-react";
import { btn } from "./ui";
import { cn } from "@/lib/utils";

type Toast = { ok: boolean; text: string } | null;

async function runAction(body: Record<string, unknown>) {
  const res = await fetch("/api/actions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
    error?: string;
    aiSynced?: number;
    sent?: number;
    summary?: { headline?: string };
  };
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

function ToastView({ toast }: { toast: Toast }) {
  if (!toast) return null;
  return (
    <div
      className={cn(
        "fixed bottom-20 right-4 z-50 max-w-sm animate-fade-in rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg lg:bottom-5 lg:right-5",
        toast.ok ? "bg-slate-900" : "bg-rose-600",
      )}
    >
      {toast.text}
    </div>
  );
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

export function QuickActions({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useToast();

  async function go(action: string) {
    setBusy(action);
    try {
      const res = await runAction({ action, aiOnly: action === "checkin" });
      const text =
        action === "checkin"
          ? res.aiSynced && res.aiSynced > 0
            ? `${res.aiSynced} teammates updated their status`
            : res.message || "Updates synced"
          : res.summary?.headline || res.message || "Daily report ready";
      setToast({ ok: true, text });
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
          title="Get instant progress updates from your AI teammates"
        >
          {busy === "checkin" ? (
            <Loader2 className="size-4 animate-spin text-emerald-600" />
          ) : (
            <RefreshCw className="size-4 text-emerald-600" />
          )}
          Sync Updates
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void go("summary")}
          className={btn.secondary}
          title="Generate a concise daily report"
        >
          {busy === "summary" ? (
            <Loader2 className="size-4 animate-spin text-slate-600" />
          ) : (
            <FileText className="size-4 text-slate-500" />
          )}
          Daily Report
        </button>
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
      <ToastView toast={null} />
    </div>
  );
}

export function AskUpdateButton({ memberId, name }: { memberId: number; name: string }) {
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
        className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />} Ping
      </button>
      <ToastView toast={toast} />
    </>
  );
}

export function SummaryNowButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useToast();
  return (
    <>
      <button
        onClick={async () => {
          setBusy(true);
          try {
            const res = await runAction({ action: "summary" });
            setToast({ ok: true, text: res.message || "Daily report ready" });
            router.refresh();
          } catch (err) {
            setToast({ ok: false, text: errText(err) });
          } finally {
            setBusy(false);
          }
        }}
        disabled={busy}
        className={btn.primary}
      >
        {busy ? <Loader2 className="animate-spin" /> : <FileText />} Generate & send now
      </button>
      <ToastView toast={toast} />
    </>
  );
}

export function SyncAiUpdatesButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useToast();
  return (
    <>
      <button
        onClick={async () => {
          setBusy(true);
          try {
            const res = await runAction({ action: "checkin", aiOnly: true });
            setToast({
              ok: true,
              text:
                res.aiSynced && res.aiSynced > 0
                  ? `${res.aiSynced} teammates updated`
                  : res.message || "Updates synced",
            });
            router.refresh();
          } catch (err) {
            setToast({ ok: false, text: errText(err) });
          } finally {
            setBusy(false);
          }
        }}
        disabled={busy}
        className={btn.primary}
      >
        {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync Updates
      </button>
      <ToastView toast={toast} />
    </>
  );
}
