"use client";

import { useEffect, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Loader2,
  NotebookPen,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
} from "lucide-react";
import { PRIORITY_STYLES, cn } from "@/lib/utils";
import type { MeetingActionItem, Priority } from "@/db/schema";

type MeetingItem = {
  id: number;
  title: string;
  date: string;
  rawNotes: string;
  summary: string;
  decisions: string[];
  actionItems: MeetingActionItem[];
  sharedWithTeam: boolean;
  createdAt: string;
};

const SAMPLE_NOTES = [
  "Weekly product sync",
  "Decided to launch v2 checkout flow on Friday.",
  "Rafi pls fix payment webhook retry by tomorrow urgent",
  "Nusrat will polish mobile onboarding screens by Thursday",
  "Karim check staging server memory logs today",
];

export default function MeetingsStudio({
  assistantName,
  teamNames,
}: {
  assistantName: string;
  teamNames: string[];
}) {
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [rawNotes, setRawNotes] = useState("");
  const [createTasks, setCreateTasks] = useState(true);
  const [shareWithTeam, setShareWithTeam] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sharingId, setSharingId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/meetings", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { meetings?: MeetingItem[] };
        if (alive) setMeetings(data.meetings ?? []);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function handleExtract(e: React.FormEvent) {
    e.preventDefault();
    if (!rawNotes.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || undefined,
          rawNotes: rawNotes.trim(),
          createTasks,
          shareWithTeam,
        }),
      });
      const data = (await res.json()) as { meeting?: MeetingItem; error?: string };
      if (!res.ok || !data.meeting) {
        setError(data.error ?? "Could not process meeting notes.");
      } else {
        setMeetings((prev) => [data.meeting!, ...prev]);
        setTitle("");
        setRawNotes("");
        const count = data.meeting.actionItems.length;
        setNotice(
          `Saved "${data.meeting.title}"${
            createTasks && count
              ? `, created ${count} task${count === 1 ? "" : "s"}, and messaged assigned teammates`
              : ""
          }${shareWithTeam ? " plus shared the recap with the team." : "."}`,
        );
      }
    } catch {
      setError("Network error while processing meeting notes.");
    } finally {
      setSubmitting(false);
    }
  }

  async function shareRecap(id: number) {
    setSharingId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "share", id }),
      });
      const data = (await res.json()) as { meeting?: MeetingItem; sentCount?: number; error?: string };
      if (res.ok && data.meeting) {
        setMeetings((prev) => prev.map((m) => (m.id === id ? data.meeting! : m)));
        setNotice(`Shared clean human meeting recap with ${data.sentCount ?? 0} team members.`);
      } else {
        setError(data.error ?? "Could not share meeting recap.");
      }
    } finally {
      setSharingId(null);
    }
  }

  async function removeMeeting(id: number) {
    const res = await fetch(`/api/meetings?id=${id}`, { method: "DELETE" });
    if (res.ok) {
      setMeetings((prev) => prev.filter((m) => m.id !== id));
    }
  }

  function loadSample() {
    const sample = [...SAMPLE_NOTES];
    if (teamNames[0]) sample[2] = `${teamNames[0]} pls fix payment webhook retry by tomorrow urgent`;
    if (teamNames[1]) sample[3] = `${teamNames[1]} will polish mobile onboarding screens by Thursday`;
    if (teamNames[2]) sample[4] = `${teamNames[2]} check staging server memory logs today`;
    setTitle("Weekly Product Sync");
    setRawNotes(sample.slice(1).join("\n"));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Meeting Studio</h1>
          <p className="mt-1 text-sm text-slate-500">
            Paste rough call notes or quick shorthand. {assistantName} polishes grammar, writes a clean human recap, extracts decisions, and assigns tasks automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={loadSample}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-50"
        >
          <Sparkles className="size-3.5 text-emerald-600" />
          Try sample rough notes
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleExtract}
          className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:col-span-5"
        >
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
              <NotebookPen className="size-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">New Meeting or Call Notes</h2>
              <p className="text-xs text-slate-500">Typos and shorthand are cleaned up automatically</p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Meeting title (optional)</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Thursday Sprint Sync or Client Call"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Rough notes</label>
            <textarea
              rows={7}
              value={rawNotes}
              onChange={(e) => setRawNotes(e.target.value)}
              placeholder="Write naturally, e.g.&#10;decided we launch beta on monday&#10;rafi pls finish invoice pdf export by friday high priority&#10;nusrat check mobile navbar spacing tmrw"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="space-y-2.5 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700">
            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={createTasks}
                onChange={(e) => setCreateTasks(e.target.checked)}
                className="size-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Automatically create tasks on the board and message each assignee</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={shareWithTeam}
                onChange={(e) => setShareWithTeam(e.target.checked)}
                className="size-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Send the polished recap to everyone on the team right away</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting || !rawNotes.trim()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            {submitting ? "Turning notes into clean actions..." : "Extract Recap and Assign Tasks"}
          </button>
        </form>

        <div className="space-y-4 lg:col-span-7">
          {loading ? (
            <div className="flex items-center justify-center rounded-2xl border border-slate-200/80 bg-white p-12 text-sm text-slate-500">
              <Loader2 className="mr-2 size-4 animate-spin text-emerald-600" />
              Loading meeting recaps...
            </div>
          ) : meetings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center">
              <NotebookPen className="mx-auto size-8 text-slate-300" />
              <h3 className="mt-3 text-sm font-semibold text-slate-800">No meeting recaps logged yet</h3>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                Paste rough notes on the left or tell {assistantName} in chat starting with{" "}
                <span className="font-medium text-slate-700">meeting notes:</span> and every action item will be polished and tracked.
              </p>
            </div>
          ) : (
            meetings.map((m) => (
              <div
                key={m.id}
                className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs transition hover:border-slate-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-slate-900">{m.title}</h3>
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                        <Calendar className="size-3" />
                        {m.date}
                      </span>
                      {m.sharedWithTeam && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-600/15">
                          <CheckCircle2 className="size-3" />
                          Shared with team
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-700">{m.summary}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => shareRecap(m.id)}
                      disabled={sharingId === m.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {sharingId === m.id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Send className="size-3.5 text-emerald-600" />
                      )}
                      {m.sharedWithTeam ? "Resend recap" : "Share with team"}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeMeeting(m.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete recap"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>

                {m.decisions.length > 0 && (
                  <div className="mt-4 rounded-xl bg-amber-50/60 p-3.5">
                    <p className="text-xs font-semibold tracking-wide text-amber-900 uppercase">Key Decisions</p>
                    <ul className="mt-1.5 space-y-1 text-xs text-amber-950">
                      {m.decisions.map((d, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {d}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {m.actionItems.length > 0 && (
                  <div className="mt-4">
                    <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                      Action Items ({m.actionItems.length})
                    </p>
                    <div className="mt-2 space-y-2">
                      {m.actionItems.map((item, idx) => {
                        const prio = (item.priority || "medium") as Priority;
                        return (
                          <div
                            key={idx}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <UserCheck className="size-3.5 shrink-0 text-emerald-600" />
                              <span className="font-semibold text-slate-800">{item.member}:</span>
                              <span className="text-slate-700">{item.title}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              {item.dueDate && (
                                <span className="rounded-md bg-white px-2 py-0.5 text-slate-600 ring-1 ring-slate-200">
                                  Due {item.dueDate}
                                </span>
                              )}
                              <span
                                className={cn(
                                  "rounded-md px-2 py-0.5 font-medium capitalize",
                                  PRIORITY_STYLES[prio] ?? PRIORITY_STYLES.medium,
                                )}
                              >
                                {prio}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
