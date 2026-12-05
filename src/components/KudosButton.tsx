"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Award, Loader2, X } from "lucide-react";
import { btn, inputCls } from "./ui";
import { toast } from "./Toast";
import { useDialogDismiss } from "./useDialogDismiss";
import { cn } from "@/lib/utils";

/** Recognise a teammate. The note lands in their portal; no WhatsApp needed. */
export function KudosButton({ memberId, name, compact = false }: { memberId: number; name: string; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  useDialogDismiss(open, () => setOpen(false));

  async function save() {
    const note = reason.trim();
    if (!note) {
      toast("Write a quick note about what they did well.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/kudos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, reason: note, shareWithTeam: share }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not save that");
      toast(`Kudos saved for ${name}`);
      setOpen(false);
      setReason("");
      setShare(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save that", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`Recognise ${name}`}
        className={cn(btn.secondary, compact && "h-8 px-3 text-xs")}
      >
        <Award className="text-amber-500" />
        Kudos
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Send kudos to ${name}`}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Kudos for {name}</h2>
                <p className="mt-1 text-xs text-slate-500">This shows up in their portal as appreciation.</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <textarea
                autoFocus
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={4}
                placeholder={`What did ${name} do well? e.g. Caught the checkout bug before the client noticed.`}
                className={inputCls}
              />
              <label className="flex items-start gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={share}
                  onChange={(event) => setShare(event.target.checked)}
                  className="mt-0.5 size-4 rounded border-slate-300"
                />
                <span>
                  Share it with the whole team
                  <span className="block text-[11px] text-slate-400">Off means only {name} sees it.</span>
                </span>
              </label>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className={btn.secondary} disabled={busy}>
                Cancel
              </button>
              <button type="button" onClick={() => void save()} className={btn.primary} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Award />}
                Save kudos
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
