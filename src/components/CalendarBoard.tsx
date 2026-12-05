"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Plane,
  ReceiptText,
  AlarmClock,
} from "lucide-react";
import { Card } from "./ui";
import { addDays, weekdayOf, WEEKDAYS } from "@/lib/time";
import { cn } from "@/lib/utils";

export type CalendarTone = "rose" | "amber" | "sky" | "violet" | "emerald";
export type CalendarKind = "task" | "followup" | "invoice" | "leave";

export type CalendarItem = {
  id: string;
  kind: CalendarKind;
  title: string;
  detail: string;
  /** Local YYYY-MM-DD in the workspace timezone. */
  date: string;
  time?: string;
  href: string;
  tone: CalendarTone;
};

const TONES: Record<CalendarTone, { chip: string; dot: string; soft: string }> = {
  rose: { chip: "border-rose-200 bg-rose-50 text-rose-700", dot: "bg-rose-500", soft: "bg-rose-50 text-rose-600" },
  amber: { chip: "border-amber-200 bg-amber-50 text-amber-700", dot: "bg-amber-500", soft: "bg-amber-50 text-amber-600" },
  sky: { chip: "border-sky-200 bg-sky-50 text-sky-700", dot: "bg-sky-500", soft: "bg-sky-50 text-sky-600" },
  violet: { chip: "border-violet-200 bg-violet-50 text-violet-700", dot: "bg-violet-500", soft: "bg-violet-50 text-violet-600" },
  emerald: { chip: "border-emerald-200 bg-emerald-50 text-emerald-700", dot: "bg-emerald-500", soft: "bg-emerald-50 text-emerald-600" },
};

const KIND_ICON: Record<CalendarKind, typeof ListChecks> = {
  task: ListChecks,
  followup: AlarmClock,
  invoice: ReceiptText,
  leave: Plane,
};

const KIND_LABEL: Record<CalendarKind, string> = {
  task: "Tasks",
  followup: "Follow-ups",
  invoice: "Invoices",
  leave: "Team leave",
};

const pad = (n: number) => String(n).padStart(2, "0");

function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

const monthLabel = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
};

const dayLabel = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
};

export default function CalendarBoard({ items, today }: { items: CalendarItem[]; today: string }) {
  const [cursor, setCursor] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);

  const byDate = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of items) {
      const list = map.get(item.date);
      if (list) list.push(item);
      else map.set(item.date, [item]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.time ?? "99:99").localeCompare(b.time ?? "99:99"));
    }
    return map;
  }, [items]);

  const cells = useMemo(() => {
    const first = `${cursor}-01`;
    const offset = weekdayOf(first);
    const start = addDays(first, -offset);
    const monthDays = Number(addDays(shiftMonth(cursor, 1) + "-01", -1).slice(8, 10));
    const total = Math.ceil((offset + monthDays) / 7) * 7;
    return Array.from({ length: total }, (_, i) => {
      const date = addDays(start, i);
      return { date, inMonth: date.startsWith(cursor) };
    });
  }, [cursor]);

  const monthItems = useMemo(() => items.filter((item) => item.date.startsWith(cursor)), [items, cursor]);
  const counts = useMemo(() => {
    const out: Record<CalendarKind, number> = { task: 0, followup: 0, invoice: 0, leave: 0 };
    for (const item of monthItems) out[item.kind] += 1;
    return out;
  }, [monthItems]);

  const selectedItems = byDate.get(selected) ?? [];
  const goToday = () => {
    setCursor(today.slice(0, 7));
    setSelected(today);
  };

  /** Moving months moves the day pane too, so it never shows a day from the month you left. */
  const goMonth = (delta: number) => {
    const next = shiftMonth(cursor, delta);
    setCursor(next);
    setSelected(next === today.slice(0, 7) ? today : `${next}-01`);
  };

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card className="overflow-hidden lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="size-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-slate-900">{monthLabel(cursor)}</h2>
            <span className="rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-600">
              {monthItems.length}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={goToday}
              className="rounded-md px-2 py-1 text-[11px] font-semibold text-brand-600 transition hover:bg-brand-50"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => goMonth(-1)}
              className="grid size-7 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              aria-label="Previous month"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => goMonth(1)}
              className="grid size-7 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              aria-label="Next month"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 border-b border-slate-100 bg-slate-50/60 px-1 py-1.5">
          {WEEKDAYS.map((day) => (
            <p key={day} className="text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              {day.slice(0, 3)}
            </p>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-px bg-slate-100 p-px">
          {cells.map(({ date, inMonth }) => {
            const dayItems = byDate.get(date) ?? [];
            const isToday = date === today;
            const isSelected = date === selected;
            return (
              <button
                key={date}
                type="button"
                onClick={() => setSelected(date)}
                className={cn(
                  "flex min-h-[74px] flex-col gap-1 bg-white p-1.5 text-left transition hover:bg-slate-50 sm:min-h-[92px]",
                  !inMonth && "bg-slate-50/40 text-slate-400",
                  isSelected && "ring-2 ring-inset ring-brand-400",
                )}
              >
                <span className="flex items-center justify-between">
                  <span
                    className={cn(
                      "grid size-5 place-items-center rounded-full text-[11px] font-semibold",
                      isToday ? "bg-brand-600 text-white" : inMonth ? "text-slate-600" : "text-slate-400",
                    )}
                  >
                    {Number(date.slice(8, 10))}
                  </span>
                  {dayItems.length > 2 && (
                    <span className="text-[9px] font-semibold text-slate-400">+{dayItems.length - 2}</span>
                  )}
                </span>

                <span className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                  {dayItems.slice(0, 2).map((item) => (
                    <span
                      key={item.id}
                      className={cn(
                        "truncate rounded border px-1 py-0.5 text-[10px] font-medium leading-tight",
                        TONES[item.tone].chip,
                      )}
                    >
                      {item.title}
                    </span>
                  ))}
                </span>

                <span className="flex gap-0.5 sm:hidden">
                  {dayItems.slice(0, 3).map((item) => (
                    <span key={item.id} className={cn("size-1.5 rounded-full", TONES[item.tone].dot)} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 px-4 py-2.5">
          {(Object.keys(KIND_LABEL) as CalendarKind[]).map((kind) => (
            <span key={kind} className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <span
                className={cn(
                  "size-2 rounded-full",
                  kind === "task"
                    ? "bg-sky-500"
                    : kind === "followup"
                      ? "bg-amber-500"
                      : kind === "invoice"
                        ? "bg-rose-500"
                        : "bg-violet-500",
                )}
              />
              {KIND_LABEL[kind]} · {counts[kind]}
            </span>
          ))}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-600">
            {selected === today ? "Today" : "Selected day"}
          </p>
          <h2 className="text-sm font-semibold text-slate-900">{dayLabel(selected)}</h2>
          <p className="text-[11px] text-slate-500">
            {selectedItems.length === 0
              ? "Nothing scheduled"
              : `${selectedItems.length} item${selectedItems.length === 1 ? "" : "s"} on this day`}
          </p>
        </div>

        {selectedItems.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-xs text-slate-500">A clear day — nothing due, nothing scheduled.</p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <Link href="/tasks?new=1" className="text-[11px] font-semibold text-brand-600 hover:text-brand-700">
                Add a task
              </Link>
              <span className="text-slate-300">·</span>
              <Link href="/followups" className="text-[11px] font-semibold text-brand-600 hover:text-brand-700">
                Schedule a follow-up
              </Link>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {selectedItems.map((item) => {
              const Icon = KIND_ICON[item.kind];
              return (
                <li key={item.id}>
                  <Link href={item.href} className="flex items-start gap-2.5 px-4 py-2.5 transition hover:bg-slate-50">
                    <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg", TONES[item.tone].soft)}>
                      <Icon className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-slate-800">{item.title}</span>
                      <span className="block truncate text-[11px] text-slate-500">
                        {item.time ? `${item.time} · ` : ""}
                        {item.detail}
                      </span>
                    </span>
                    <ArrowRight className="mt-1 size-3.5 shrink-0 text-slate-300" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        <div className="border-t border-slate-100 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">Jump to</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[
              { href: "/tasks", label: "Tasks" },
              { href: "/followups", label: "Follow-ups" },
              { href: "/clients", label: "Invoices" },
              { href: "/team", label: "Team" },
            ].map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}
