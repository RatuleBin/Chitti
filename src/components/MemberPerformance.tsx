"use client";

import { useEffect, useRef, useState } from "react";
import { TrendingUp } from "lucide-react";
import { Card, Pill } from "@/components/ui";
import { cn } from "@/lib/utils";

/** One day of the report: what came back on WhatsApp and what landed on the board. */
export type PerformanceDay = {
  date: string;
  /** Day of month, the compact label under each column. */
  label: string;
  quality: number | null;
  updateStatus: string | null;
  hasUpdate: boolean;
  response: "responded" | "missed" | "pending" | "none";
};

type Props = {
  days: PerformanceDay[];
  /** Check-ins actually sent in the window; null when the member has never been asked. */
  response: { responded: number; asked: number } | null;
  /** Workdays in the window (clamped to when the member joined) vs days an update came in. */
  updates: { days: number; expected: number };
  progress: { done: number; total: number };
  score: number | null;
  onLeave: boolean;
  firstName: string;
  /** The member reading their own report: the empty state says "you", not their name. */
  self?: boolean;
};

const RESPONSE_DOT: Record<PerformanceDay["response"], { className: string; label: string }> = {
  responded: { className: "bg-emerald-500", label: "replied" },
  missed: { className: "bg-rose-500", label: "missed" },
  pending: { className: "bg-amber-400", label: "asked, waiting" },
  none: { className: "bg-slate-200", label: "not asked" },
};

/** The board's own status colours, so the bars match every other status pill in the app. */
const BAR_TONE: Record<string, string> = {
  "On Track": "bg-emerald-500",
  Completed: "bg-sky-500",
  "In Progress": "bg-amber-400",
  Blocked: "bg-rose-500",
};

const ratingOf = (score: number): { label: string; tone: string } =>
  score >= 85
    ? { label: "Excellent", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" }
    : score >= 70
      ? { label: "Strong", tone: "bg-brand-50 text-brand-700 ring-brand-200" }
      : score >= 50
        ? { label: "Steady", tone: "bg-amber-50 text-amber-700 ring-amber-200" }
        : { label: "Needs attention", tone: "bg-rose-50 text-rose-700 ring-rose-200" };

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Count a number up once the card mounts — skipped entirely for reduced-motion users. */
function useCountUp(target: number | null, run: boolean, delay = 0): number {
  const [value, setValue] = useState(0);
  const frame = useRef(0);
  useEffect(() => {
    if (!run || target === null) return;
    if (prefersReducedMotion()) {
      // Still scheduled, never synchronous: reduced motion means no tween, not no render.
      frame.current = requestAnimationFrame(() => setValue(target));
      return () => cancelAnimationFrame(frame.current);
    }
    const duration = 900;
    let start = 0;
    const tick = (now: number) => {
      if (!start) start = now + delay;
      const p = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(Math.round(target * eased));
      if (p < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [target, run, delay]);
  return target === null ? 0 : value;
}

/** A progress ring that sweeps from empty to its share when the card appears. */
function Ring({
  pct,
  color,
  delay,
  valueLabel,
  label,
  sub,
}: {
  pct: number | null;
  color: string;
  delay: number;
  valueLabel: string;
  label: string;
  sub: string;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const R = 34;
  const C = 2 * Math.PI * R;
  const share = pct === null ? 0 : Math.max(0, Math.min(100, pct)) / 100;
  return (
    <div className="flex flex-col items-center gap-1.5 text-center">
      <div className="relative size-[86px]">
        <svg viewBox="0 0 80 80" className="size-[86px] -rotate-90" aria-hidden>
          <circle cx="40" cy="40" r={R} fill="none" stroke="currentColor" strokeWidth="7" className="text-slate-100" />
          <circle
            cx="40"
            cy="40"
            r={R}
            fill="none"
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            className={cn("transition-[stroke-dashoffset] duration-[900ms] ease-out motion-reduce:transition-none", color)}
            strokeDasharray={C}
            strokeDashoffset={mounted ? C * (1 - share) : C}
            style={{ transitionDelay: `${delay}ms` }}
          />
        </svg>
        <span className="absolute inset-0 grid place-items-center text-lg font-bold tabular-nums text-slate-900">
          {valueLabel}
        </span>
      </div>
      <p className="text-xs font-semibold text-slate-700">{label}</p>
      <p className="text-[10px] leading-tight text-slate-400">{sub}</p>
    </div>
  );
}

/**
 * The member's performance report: three animated rings for the three signals the owner
 * asked about — message replies, work updates, task progress — a14-day chart under them
 * (quality bars coloured by the update's status, a response dot per day) and one weighted
 * overall score. Pure SVG + CSS transitions: nothing draws until the card is on screen.
 */
export default function MemberPerformance({ days, response, updates, progress, score, onLeave, firstName, self }: Props) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const responsePct = response ? Math.round((response.responded / response.asked) * 100) : null;
  const updatePct = updates.expected > 0 ? Math.min(100, Math.round((updates.days / updates.expected) * 100)) : null;
  const progressPct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : null;

  const countedScore = useCountUp(score, mounted, 150);
  const countedResponse = useCountUp(responsePct, mounted, 250);
  const countedUpdates = useCountUp(updatePct, mounted, 350);
  const countedProgress = useCountUp(progressPct, mounted, 450);

  const empty = score === null && !days.some((d) => d.hasUpdate || d.response !== "none");
  const rating = score === null ? null : ratingOf(score);

  const tooltipFor = (d: PerformanceDay) => {
    const when = new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    const board = d.hasUpdate ? `update ${d.updateStatus ?? ""}${d.quality !== null ? `, quality ${d.quality}/5` : ", no score"}` : "no update";
    return `${when} · ${board} · check-in ${RESPONSE_DOT[d.response].label}`;
  };

  return (
    <Card className="p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <TrendingUp className="size-4 text-brand-500" /> Performance report
        </h2>
        <p className="text-xs text-slate-400">Last 14 days · replies, updates, progress</p>
      </div>

      {empty ? (
        <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
          Nothing to chart yet.{" "}
          {self
            ? "Once you start answering check-ins and sending updates, your report fills in automatically."
            : `Once ${firstName} starts answering check-ins and sending updates, this report fills in automatically.`}
        </p>
      ) : (
        <>
          <div className="mt-4 grid gap-6 md:grid-cols-[minmax(0,220px)_minmax(0,1fr)] md:items-center">
            {/* The one number to take away, counted up from zero. */}
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Overall score</p>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-4xl font-bold tabular-nums tracking-tight text-slate-900">
                  {score === null ? "—" : countedScore}
                </span>
                {score !== null && <span className="text-sm font-medium text-slate-400">/100</span>}
                {rating && <Pill className={cn("ml-1", rating.tone)}>{rating.label}</Pill>}
              </div>
              <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={score ?? undefined} aria-valuemin={0} aria-valuemax={100} aria-label="Overall performance score">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-brand-500 via-brand-400 to-emerald-500 transition-[width] duration-1000 ease-out motion-reduce:transition-none"
                  style={{ width: mounted && score !== null ? `${score}%` : "0%" }}
                />
              </div>
              <p className="mt-2 text-[11px] leading-snug text-slate-400">
                Weighted from check-in replies (40%), work updates (30%) and task progress (30%).
              </p>
            </div>

            {/* The three signals, each with its own sweep. */}
            <div className="grid grid-cols-3 gap-2 sm:gap-4">
              <Ring
                pct={responsePct}
                color="text-emerald-500"
                delay={200}
                valueLabel={responsePct === null ? "—" : `${countedResponse}`}
                label="Message response"
                sub={response ? `${response.responded} of ${response.asked} replied` : "not asked yet"}
              />
              <Ring
                pct={updatePct}
                color="text-sky-500"
                delay={320}
                valueLabel={updatePct === null ? "—" : `${countedUpdates}`}
                label="Work updates"
                sub={updates.expected > 0 ? `${updates.days} of ${updates.expected} workdays` : "no baseline yet"}
              />
              <Ring
                pct={progressPct}
                color="text-brand-500"
                delay={440}
                valueLabel={progressPct === null ? "—" : `${countedProgress}`}
                label="Work progress"
                sub={progress.total > 0 ? `${progress.done} of ${progress.total} tasks done` : "no tasks yet"}
              />
            </div>
          </div>

          {onLeave && (
            <p className="mt-4 rounded-lg bg-violet-50 px-3 py-2 text-[11px] text-violet-700 ring-1 ring-violet-100">
              On leave — check-ins are paused, so blank reply days here are expected.
            </p>
          )}

          {/*14 days: a response dot over a quality bar, one column per day. */}
          <div className="mt-5 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-slate-500">
              {(Object.keys(RESPONSE_DOT) as Array<keyof typeof RESPONSE_DOT>).map((k) => (
                <span key={k} className="inline-flex items-center gap-1">
                  <span className={cn("size-2 rounded-full", RESPONSE_DOT[k].className)} />
                  {RESPONSE_DOT[k].label[0].toUpperCase() + RESPONSE_DOT[k].label.slice(1)}
                </span>
              ))}
              <span className="hidden h-3 w-px bg-slate-200 sm:block" />
              <span>Bar height = update quality (0–5)</span>
              {Object.entries(BAR_TONE).map(([status, tone]) => (
                <span key={status} className="inline-flex items-center gap-1">
                  <span className={cn("h-2.5 w-2 rounded-sm", tone)} />
                  {status}
                </span>
              ))}
            </div>

            <div className="mt-3 grid grid-cols-[repeat(14,minmax(0,1fr))] gap-1">
              {days.map((d, i) => {
                const height = d.quality !== null ? Math.max(4, (d.quality / 5) * 100) : d.hasUpdate ? 22 : 4;
                const tone = d.quality !== null ? (BAR_TONE[d.updateStatus ?? ""] ?? "bg-slate-300") : d.hasUpdate ? (BAR_TONE[d.updateStatus ?? ""] ?? "bg-slate-300") : "bg-slate-100";
                const isToday = i === days.length - 1;
                return (
                  <div
                    key={d.date}
                    title={tooltipFor(d)}
                    className="group flex min-w-0 flex-col items-center gap-1.5 rounded-md transition-colors hover:bg-slate-50"
                  >
                    <span className="flex h-4 items-center justify-center">
                      <span
                        className={cn(
                          "size-2.5 rounded-full transition-transform duration-500 ease-out motion-reduce:transition-none",
                          RESPONSE_DOT[d.response].className,
                          d.response === "pending" && "animate-pulse",
                        )}
                        style={{ transform: mounted ? "scale(1)" : "scale(0)", transitionDelay: `${260 + i * 40}ms` }}
                      />
                    </span>
                    <span className="flex h-28 w-full flex-col justify-end">
                      <span
                        className={cn(
                          "w-full rounded-t-sm origin-bottom transition-transform duration-700 ease-out motion-reduce:transition-none",
                          tone,
                          d.quality === null && d.hasUpdate && "opacity-40",
                        )}
                        style={{ height: `${height}%`, transform: mounted ? "scaleY(1)" : "scaleY(0)", transitionDelay: `${i * 45}ms` }}
                      />
                    </span>
                    <span className={cn("text-[9px] tabular-nums sm:text-[10px]", isToday ? "font-semibold text-slate-700" : "text-slate-400")}>
                      {d.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
