"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, MinusCircle, Stethoscope } from "lucide-react";

type StepState = "pass" | "fail" | "warn";
type Step = { id: string; title: string; state: StepState; detail: string; hint?: string };
type Report = { ok: boolean; headline: string; steps: Step[]; checkedAt: string };

const ICON = {
  pass: <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />,
  fail: <AlertTriangle className="size-4 shrink-0 text-rose-600" />,
  warn: <MinusCircle className="size-4 shrink-0 text-slate-400" />,
};

/**
 * Turns "WhatsApp is not working" into the one broken link in the chain, with the button that fixes
 * it. Everything it reports comes from the live Evolution API, not from saved settings.
 */
export default function WhatsAppDiagnose() {
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/whatsapp/diagnose", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as Report & { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not run the check");
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not run the check");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <Stethoscope className="size-4 text-brand-600" /> Why is WhatsApp not working?
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Checks the whole chain — saved details, the server, the instance, the linked number and the
            webhook — and names the first thing that is broken.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-60"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Stethoscope className="size-3.5" />}
          {report ? "Check again" : "Check connection"}
        </button>
      </div>

      {error ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p> : null}

      {report ? (
        <div className="mt-3 space-y-2">
          <p
            className={
              report.ok
                ? "rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
                : "rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
            }
          >
            {report.headline}
          </p>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {report.steps.map((step) => (
              <li key={step.id} className="flex items-start gap-2 px-3 py-2">
                {ICON[step.state]}
                <div className="min-w-0">
                  <p className={step.state === "pass" ? "text-[12px] font-medium text-slate-700" : "text-[12px] font-semibold text-slate-900"}>
                    {step.title}
                  </p>
                  <p className="text-[11px] leading-relaxed text-slate-500">{step.detail}</p>
                  {step.hint ? <p className="mt-0.5 text-[11px] leading-relaxed text-amber-800">{step.hint}</p> : null}
                </div>
              </li>
            ))}
          </ul>
          <p className="text-[10px] text-slate-400">Checked {new Date(report.checkedAt).toLocaleTimeString()}</p>
        </div>
      ) : null}
    </div>
  );
}
