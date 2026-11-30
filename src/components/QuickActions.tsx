"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FileText, Loader2, Megaphone, Send } from "lucide-react";
import { btn, inputCls } from "./ui";
import { cn } from "@/lib/utils";

type Toast = { ok: boolean; text: string } | null;

async function runAction(body: Record<string, unknown>) {
  const res = await fetch("/api/actions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string; text?: string };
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
        "fixed bottom-5 right-5 z-50 max-w-sm animate-fade-in rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg",
        toast.ok ? "bg-slate-900" : "bg-rose-600",
      )}
    >
      {toast.text}
    </div>
  );
}

const errText = (err: unknown) => (err instanceof Error ? err.message : "Action failed");

export function QuickActions() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useToast();
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [text, setText] = useState("");

  async function go(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    try {
      const res = await runAction({ action, ...extra });
      setToast({ ok: true, text: res.message || "Done" });
      if (action === "broadcast") {
        setText("");
        setBroadcastOpen(false);
      }
      router.refresh();
    } catch (err) {
      setToast({ ok: false, text: errText(err) });
    } finally {
      setBusy(null);
    }
  }

  const items = [
    {
      action: "checkin_ai",
      payload: { action: "checkin", aiOnly: true },
      label: "Sync AI team updates",
      hint: "Instant standup from all 12 AI teammates (no WhatsApp sent)",
      icon: Send,
    },
    {
      action: "summary",
      payload: { action: "summary" },
      label: "Generate daily summary",
      hint: "Compile today's full work report across your agency",
      icon: FileText,
    },
  ];

  return (
    <div className="space-y-2.5">
      {items.map(({ action, payload, label, hint, icon: Icon }) => (
        <button
          key={action}
          onClick={() => go(payload.action, payload)}
          disabled={busy !== null}
          className="group flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-emerald-300 hover:bg-emerald-50/30 disabled:opacity-50"
        >
          <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
            {busy === payload.action ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-slate-900">{label}</div>
            <div className="text-xs text-slate-500">{hint}</div>
          </div>
        </button>
      ))}

      {broadcastOpen ? (
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <textarea
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Write a message to the whole team..."
            className={inputCls}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setBroadcastOpen(false)} className={btn.ghost}>
              Cancel
            </button>
            <button onClick={() => go("broadcast", { text })} disabled={!text.trim() || busy !== null} className={btn.primary}>
              {busy === "broadcast" ? <Loader2 className="animate-spin" /> : <Megaphone />} Send to all
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setBroadcastOpen(true)}
          disabled={busy !== null}
          className="group flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
        >
          <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-600">
            <Megaphone className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-slate-900">Message everyone</div>
            <div className="text-xs text-slate-500">Send one announcement to all teammates</div>
          </div>
        </button>
      )}

      <ToastView toast={toast} />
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
            setToast({ ok: true, text: res.message || "Sent" });
            router.refresh();
          } catch (err) {
            setToast({ ok: false, text: errText(err) });
          } finally {
            setBusy(false);
          }
        }}
        disabled={busy}
        title={`Ask ${name} for an update now`}
        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-50"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />} Ping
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
            setToast({ ok: true, text: res.message || "AI updates collected" });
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
        {busy ? <Loader2 className="animate-spin" /> : <Send />} Sync AI Updates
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
            setToast({ ok: true, text: res.message || "Generated" });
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

export function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
