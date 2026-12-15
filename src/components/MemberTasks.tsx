"use client";

import { useState } from "react";
import { Check, Loader2, Paperclip, Play, RotateCcw } from "lucide-react";
import { toast } from "./Toast";
import { Pill } from "./ui";
import { DuePill } from "./ProjectsBoard";
import { cn } from "@/lib/utils";

export type MemberTask = {
  id: number;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  /** The task's Resource links — shown as tap-through chips under the task. */
  resources?: { title: string; url: string }[] | null;
};

/**
 * The tasks of one person, movable from where you are looking at them. Opening a task page to
 * tick it done was the slowest part of the single-member screen.
 */
export default function MemberTasks({ tasks, today }: { tasks: MemberTask[]; today: string }) {
  const [rows, setRows] = useState(tasks);
  const [busy, setBusy] = useState<number | null>(null);
  const [showDone, setShowDone] = useState(false);

  const open = rows.filter((t) => t.status !== "done");
  const done = rows.filter((t) => t.status === "done");
  const overdue = open.filter((t) => t.dueDate && t.dueDate < today).length;

  async function move(id: number, status: string) {
    setBusy(id);
    try {
      const res = await fetch(`/api/tasks/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, notify: false }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not update that task.");
      setRows((list) => list.map((t) => (t.id === id ? { ...t, status } : t)));
      toast(status === "done" ? "Marked done" : status === "in_progress" ? "Marked in progress" : "Reopened");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update that task.", "error");
    } finally {
      setBusy(null);
    }
  }

  if (rows.length === 0)
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-8 text-center">
        <p className="text-sm font-semibold text-slate-700">No tasks yet</p>
        <p className="mt-1 text-xs text-slate-500">Assign work from the task board and it lands here.</p>
      </div>
    );

  return (
    <div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
        <Pill className="bg-sky-50 text-sky-700 ring-sky-200">{open.length} open</Pill>
        {overdue > 0 && <Pill className="bg-rose-50 text-rose-700 ring-rose-200">{overdue} overdue</Pill>}
        <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">{done.length} done</Pill>
      </div>

      <ul className="mt-3 space-y-2">
        {open.map((t) => {
          return (
            <li key={t.id} className="rounded-xl border border-slate-100 p-3">
              <p className="break-words text-sm font-medium text-slate-800">{t.title}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {t.dueDate ? (
                  <DuePill dueDate={t.dueDate} today={today} />
                ) : (
                  <Pill>no date</Pill>
                )}
                {t.priority !== "medium" && <Pill>{t.priority}</Pill>}
                {t.status === "in_progress" && (
                  <Pill className="bg-brand-50 text-brand-700 ring-brand-200">in progress</Pill>
                )}
                <div className="ml-auto flex items-center gap-1">
                  {t.status !== "in_progress" && (
                    <button
                      type="button"
                      onClick={() => void move(t.id, "in_progress")}
                      disabled={busy === t.id}
                      title="Mark in progress"
                      aria-label={`Mark ${t.title} in progress`}
                      className="grid size-7 place-items-center rounded-lg text-slate-400 transition hover:bg-brand-50 hover:text-brand-700 disabled:opacity-50"
                    >
                      {busy === t.id ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void move(t.id, "done")}
                    disabled={busy === t.id}
                    title="Mark done"
                    aria-label={`Mark ${t.title} done`}
                    className="grid size-7 place-items-center rounded-lg text-emerald-600 transition hover:bg-emerald-50 disabled:opacity-50"
                  >
                    <Check className="size-3.5" />
                  </button>
                </div>
              </div>
              {(t.resources?.length ?? 0) > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {t.resources!.map((r) => (
                    <a
                      key={r.url}
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={r.url}
                      className="inline-flex max-w-[240px] items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 transition hover:bg-brand-100"
                    >
                      <Paperclip className="size-3 shrink-0" />
                      <span className="truncate">{r.title}</span>
                    </a>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {done.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setShowDone((v) => !v)}
            className="mt-2 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            {showDone ? "Hide" : "Show"} {done.length} finished
          </button>
          {showDone && (
            <ul className="mt-2 space-y-1.5">
              {done.map((t) => (
                <li key={t.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                  <p className="min-w-0 flex-1 truncate text-xs text-slate-500 line-through">{t.title}</p>
                  <button
                    type="button"
                    onClick={() => void move(t.id, "todo")}
                    disabled={busy === t.id}
                    title="Reopen"
                    aria-label={`Reopen ${t.title}`}
                    className={cn("grid size-7 place-items-center rounded-lg text-slate-400 hover:bg-white hover:text-slate-700", busy === t.id && "opacity-50")}
                  >
                    <RotateCcw className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
