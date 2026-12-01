import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Clock, Download, Sparkles } from "lucide-react";
import { findByShareToken, type Recording } from "@/lib/recordings";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ token: string }> };

const fmtDuration = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { token } = await params;
  const found = await findByShareToken(token).catch(() => null);
  if (!found) return { title: "Recording not found" };
  const r: Recording = found.recording;
  return {
    title: r.name,
    description: `A ${fmtDuration(r.durationSec)} screen recording shared with Chitti.`,
    openGraph: {
      title: r.name,
      description: `A ${fmtDuration(r.durationSec)} screen recording shared with Chitti.`,
      type: "video.other",
    },
    robots: { index: false, follow: false },
  };
}

export default async function SharedRecordingPage({ params }: Params) {
  const { token } = await params;
  const found = await findByShareToken(token).catch(() => null);
  const settings = await getSettings().catch(() => null);
  const brand = settings?.companyName || settings?.assistantName || "Chitti";

  if (!found) {
    return (
      <main className="grid min-h-dvh place-items-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-400">
            <Sparkles className="size-5" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-slate-900">This link is not available</h1>
          <p className="mt-1 text-sm text-slate-500">
            The recording may have been deleted, or the person who shared it turned the link off.
          </p>
        </div>
      </main>
    );
  }

  const r = found.recording;

  return (
    <main className="min-h-dvh bg-slate-900">
      <div className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-4 py-6 sm:px-6 sm:py-10">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-sm">
              <Sparkles className="size-4" />
            </span>
            <div>
              <p className="text-[13px] font-semibold leading-tight text-white">{brand}</p>
              <p className="text-[11px] leading-tight text-slate-400">Shared recording</p>
            </div>
          </div>
          <a
            href={`/api/share/${token}?download=1`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/10"
          >
            <Download className="size-3.5" /> Download
          </a>
        </header>

        <div className="mt-6 overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl">
          <video
            src={`/api/share/${token}`}
            controls
            autoPlay
            playsInline
            preload="metadata"
            className="aspect-video w-full bg-black"
          >
            Your browser cannot play this recording. Use the download button instead.
          </video>
        </div>

        <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold leading-snug text-white sm:text-xl">{r.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="size-3.5" /> {fmtDuration(r.durationSec)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-3.5" /> {fmtDate(r.createdAt)}
              </span>
              {(r.views ?? 0) > 0 && <span>{r.views} view{(r.views ?? 0) === 1 ? "" : "s"}</span>}
            </div>
          </div>
          <p className="rounded-lg bg-white/[0.06] px-3 py-2 text-[11px] leading-relaxed text-slate-400">
            Anyone with this link can watch. No account needed.
          </p>
        </div>

        <footer className="mt-auto pt-10 text-center text-[11px] text-slate-500">
          Shared from{" "}
          <Link href="/" className="font-medium text-slate-400 underline underline-offset-2 hover:text-white">
            {brand}
          </Link>
        </footer>
      </div>
    </main>
  );
}
