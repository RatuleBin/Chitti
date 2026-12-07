import { Download, Lock, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { AGENT_TAG, agentAssetUrl, agentDownloadUrl } from "@/lib/remoteDownload";

export const dynamic = "force-dynamic";
export const metadata = { title: "Chitti Agent for Windows" };

const STEPS = [
  "Ask whoever sent you here for the 6-digit code — it comes from Chitti and lasts 10 minutes.",
  "Download the file below and open it. Windows will warn you because the file is new and unsigned: click More info, then Run anyway.",
  "Type the code into the black window. Keep that window open while they help you. Closing it ends the session.",
];

/**
 * The page a teammate lands on instead of a bare .exe link: what the file is, why Windows is about
 * to complain, and what closes the session. Public on purpose — they have no Chitti login.
 */
export default function AgentPage() {
  const version = AGENT_TAG.replace(/^agent-v/, "");
  return (
    <main className="mx-auto grid min-h-dvh max-w-xl place-items-center px-4 py-10">
      <div className="w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <span className="grid size-12 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
          <MonitorSmartphone className="size-6" />
        </span>
        <h1 className="mt-4 text-xl font-semibold text-slate-900">Chitti Agent for Windows</h1>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">
          A small Chitti program that lets the person helping you see your screen and use your mouse for a
          few minutes. One file, no installer, nothing left on your PC afterwards.
        </p>

        <a
          href={agentDownloadUrl()}
          className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700"
        >
          <Download className="size-4" /> Download ChittiAgent.exe · {version}
        </a>
        <p className="mt-2 text-center text-[11px] text-slate-500">
          5 MB · Windows 10 or 11 · checksum in the{" "}
          <a href={agentAssetUrl(AGENT_TAG, "ChittiAgent.exe.sha256")} className="underline hover:text-slate-700">
            .sha256 file
          </a>
        </p>

        <ol className="mt-6 space-y-3">
          {STEPS.map((step, i) => (
            <li key={i} className="flex gap-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">
                {i + 1}
              </span>
              <p className="text-sm leading-relaxed text-slate-600">{step}</p>
            </li>
          ))}
        </ol>

        <div className="mt-6 space-y-2 rounded-xl bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
          <p className="flex items-start gap-1.5">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
            Everything travels through the same Chitti server your team already uses. No third-party
            remote-desktop service is involved.
          </p>
          <p className="flex items-start gap-1.5">
            <Lock className="mt-0.5 size-3.5 shrink-0 text-slate-500" />
            The code works once, expires in 10 minutes, and the session stops the moment either side closes it.
          </p>
        </div>

        <p className="mt-5 text-[11px] text-slate-400">
          Nothing to install: delete the file after the session and it is gone.
        </p>
      </div>
    </main>
  );
}
