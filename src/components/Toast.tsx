"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastTone = "success" | "error" | "info";

type Row = { id: number; message: string; tone: ToastTone };

/**
 * Fire a toast from anywhere: `toast("Link copied")`.
 * The <Toaster /> in the admin layout renders them.
 */
export function toast(message: string, tone: ToastTone = "success") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("chitti:toast", { detail: { message, tone } }));
}

const ICONS = { success: CheckCircle2, error: AlertTriangle, info: Info } as const;

const TONES: Record<ToastTone, string> = {
  success: "border-emerald-200 bg-white text-emerald-600",
  error: "border-rose-200 bg-white text-rose-600",
  info: "border-slate-200 bg-white text-brand-600",
};

export default function Toaster() {
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    let seq = 0;
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string; tone?: ToastTone }>).detail;
      const message = detail?.message?.trim();
      if (!message) return;
      const id = (seq += 1);
      setRows((prev) => [...prev.slice(-2), { id, message, tone: detail.tone ?? "success" }]);
      window.setTimeout(() => setRows((prev) => prev.filter((row) => row.id !== id)), 3800);
    };
    window.addEventListener("chitti:toast", onToast);
    return () => window.removeEventListener("chitti:toast", onToast);
  }, []);

  if (rows.length === 0) return null;

  return (
    // bottom-36 on mobile: clears the fixed Ask Gonok button (bottom-[5.25rem]) and the
    // bottom navigation, so action feedback never lands on top of the question box.
    <div className="pointer-events-none fixed inset-x-4 bottom-36 z-[60] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:items-end">
      {rows.map((row) => {
        const Icon = ICONS[row.tone];
        return (
          <div
            key={row.id}
            className={cn(
              "pointer-events-auto flex w-full max-w-sm animate-fade-in items-center gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] font-medium shadow-lg",
              TONES[row.tone],
            )}
            role="status"
          >
            <Icon className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 text-slate-800">{row.message}</span>
            <button
              type="button"
              onClick={() => setRows((prev) => prev.filter((x) => x.id !== row.id))}
              className="grid size-5 shrink-0 place-items-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              aria-label="Dismiss"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
