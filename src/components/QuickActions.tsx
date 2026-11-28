"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BellRing, Clock, FileText, Loader2, Megaphone, Send, Sparkles, Users } from "lucide-react";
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
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);
  return [toast, setToast] as const;
}

function ToastView({ toast }: { toast: Toast }) {
  if (!toast) return null;
  return (
    <div
      className={cn(
        "fixed bottom-5 right-5 z-50 max-w-sm animate-fade-in rounded-xl px-4 py-3 text-sm font-medium text-white shadow-xl",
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
  const [open, setOpen] = useState<"broadcast" | "followup" | null>(null);
  const [text, setText] = useState("");
  const [remNote, setRemNote] = useState("");
  const [remWhen, setRemWhen] = useState("tomorrow");
  const [remTime, setRemTime] = useState("10:00");

  async function go(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    try {
      const res = await runAction({ action, ...extra });
      setToast({ ok: true, text: res.message || "Done" });
      if (action === "broadcast") {
        setText("");
        setOpen(null);
      }
      router.refresh();
    } catch (err) {
      setToast({ ok: false, text: errText(err) });
    } finally {
      setBusy(null);
    }
  }

  async function polishDraft() {
    if (!text.trim() || busy !== null) return;
    setBusy("polish");
    try {
      const res = await runAction({ action: "polish", text, recipientRole: "team" });
      if (res.text) setText(res.text);
      setToast({ ok: true, text: "Grammar and phrasing polished." });
    } catch (err) {
      setToast({ ok: false, text: errText(err) });
    } finally {
      setBusy(null);
    }
  }

  async function saveFollowup() {
    if (!remNote.trim() || busy !== null) return;
    setBusy("followup");
    try {
      const res = await fetch("/api/followups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType: "owner", note: remNote, dueDate: remWhen, dueTime: remTime }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not schedule reminder");
      setRemNote("");
      setOpen(null);
      setToast({ ok: true, text: "Reminder scheduled." });
      router.refresh();
    } catch (err) {
      setToast({ ok: false, text: errText(err) });
    } finally {
      setBusy(null);
    }
  }

  const items = [
    { action: "checkin", label: "Check in with everyone", hint: "Ask active teammates for today's update", icon: Send },
    { action: "reminder", label: "Nudge pending teammates", hint: "Polite follow-up to anyone who hasn't replied", icon: BellRing },
    { action: "standup", label: "Share standup roundup", hint: "Send today's team progress digest to everyone", icon: Users },
    { action: "summary", label: "Send my daily summary", hint: "Compile and send your executive report now", icon: FileText },
  ];

  return (
    <div className="space-y-2">
      {items.map(({ action, label, hint, icon: Icon }) => (
        <button
          key={action}
          onClick={() => go(action)}
          disabled={busy !== null}
          className="group flex w-full items-start gap-3 rounded-xl border border-slate-200/85 bg-white p-3 text-left transition-all hover:border-emerald-300/80 hover:bg-emerald-50/35 disabled:opacity-50"
        >
          <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-200/70 transition-colors group-hover:bg-emerald-100">
            {busy === action ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-slate-800 group-hover:text-slate-950">{label}</div>
            <div className="text-xs text-slate-400">{hint}</div>
          </div>
        </button>
      ))}
      {open === "broadcast" ? (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/50 p-3">
          <textarea
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Write a quick note to the whole team (Chitti automatically fixes grammar before sending)..."
            className={inputCls}
            autoFocus
          />
          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" onClick={polishDraft} disabled={!text.trim() || busy !== null} className={cn(btn.secondary, "px-3 py-1.5 text-xs")}>
              {busy === "polish" ? <Loader2 className="animate-spin" /> : <Sparkles className="text-emerald-600" />} Preview polish
            </button>
            <div className="flex gap-2">
              <button onClick={() => setOpen(null)} className={btn.ghost}>
                Cancel
              </button>
              <button onClick={() => go("broadcast", { text })} disabled={!text.trim() || busy !== null} className={btn.primary}>
                {busy === "broadcast" ? <Loader2 className="animate-spin" /> : <Megaphone />} Send
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setOpen("broadcast")}
          disabled={busy !== null}
          className="group flex w-full items-start gap-3 rounded-xl border border-slate-200/85 bg-white p-3 text-left transition-all hover:border-emerald-300/80 hover:bg-emerald-50/35 disabled:opacity-50"
        >
          <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-600 ring-1 ring-inset ring-sky-200/70">
            <Megaphone className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-slate-800">Broadcast an announcement</div>
            <div className="text-xs text-slate-400">Auto-polished message sent to every teammate</div>
          </div>
        </button>
      )}

      {open === "followup" ? (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/50 p-3">
          <input
            value={remNote}
            onChange={(e) => setRemNote(e.target.value)}
            placeholder="What should Chitti remind you about?"
            className={inputCls}
            autoFocus
          />
          <div className="grid grid-cols-2 gap-2">
            <select value={remWhen} onChange={(e) => setRemWhen(e.target.value)} className={inputCls}>
              <option value="today">Today</option>
              <option value="tomorrow">Tomorrow</option>
              <option value="in 2 days">In 2 days</option>
              <option value="next week">Next week</option>
            </select>
            <input type="time" value={remTime} onChange={(e) => setRemTime(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setOpen(null)} className={btn.ghost}>
              Cancel
            </button>
            <button onClick={saveFollowup} disabled={!remNote.trim() || busy !== null} className={btn.primary}>
              {busy === "followup" ? <Loader2 className="animate-spin" /> : <Clock />} Schedule
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setOpen("followup")}
          disabled={busy !== null}
          className="group flex w-full items-start gap-3 rounded-xl border border-slate-200/85 bg-white p-3 text-left transition-all hover:border-emerald-300/80 hover:bg-emerald-50/35 disabled:opacity-50"
        >
          <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-200/70">
            <Clock className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-slate-800">Schedule a reminder</div>
            <div className="text-xs text-slate-400">Have Chitti ping you at a specific date & time</div>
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
        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-50"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />} Check in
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

/** Keeps server-rendered dashboards fresh. */
export function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
