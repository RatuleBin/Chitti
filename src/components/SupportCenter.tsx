"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  MonitorSmartphone,
  Play,
  Send,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import AssistPanel from "./AssistPanel";
import { Card } from "./ui";
import { toast } from "./Toast";
import { cn } from "@/lib/utils";
import type { SupportRow, SupportStatus } from "@/lib/support";

type Target = { id: number; name: string; role: string; phone: string };

const STATUS_STYLE: Record<SupportStatus, string> = {
  pending: "bg-slate-100 text-slate-600 ring-slate-200",
  opened: "bg-amber-50 text-amber-700 ring-amber-200",
  live: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  ended: "bg-slate-100 text-slate-500 ring-slate-200",
  expired: "bg-rose-50 text-rose-700 ring-rose-200",
};

const STATUS_LABEL: Record<SupportStatus, string> = {
  pending: "Sent",
  opened: "Link opened",
  live: "Live",
  ended: "Finished",
  expired: "Expired",
};

export default function SupportCenter({ targets }: { targets: Target[] }) {
  const [rows, setRows] = useState<SupportRow[]>([]);
  const [memberId, setMemberId] = useState<number | null>(targets[0]?.id ?? null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string>("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/support", { cache: "no-store" });
      if (!res.ok) return;
      const d = (await res.json()) as { sessions: SupportRow[] };
      setRows(d.sessions ?? []);
    } catch {
      // offline — the poll recovers
    }
  }, []);

  useEffect(() => {
    // Kick the first read out of the render path, then keep polling while the page is open.
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(load, 8000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  const pick = targets.find((t) => t.id === memberId) ?? null;

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!memberId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, note, baseUrl: window.location.origin }),
      });
      const d = (await res.json()) as { ok?: boolean; delivered?: boolean; error?: string };
      if (!d.ok) {
        toast(d.error || "Couldn't create the request", "error");
        return;
      }
      toast(
        d.delivered ? "Request sent on WhatsApp — waiting for their ID" : "Request saved, but WhatsApp couldn't deliver it",
        d.delivered ? "success" : "error",
      );
      setNote("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function end(id: number) {
    const res = await fetch(`/api/support/${id}`, { method: "PATCH" });
    if (res.ok) {
      toast("Request closed", "success");
      await load();
    } else {
      toast("Couldn't close that request", "error");
    }
  }

  async function copy(text: string, tag: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(tag);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      toast("Copy is blocked in this browser — select the text instead", "error");
    }
  }

  const active = rows.filter((r) => r.status === "live" || r.status === "pending" || r.status === "opened");
  const past = rows.filter((r) => r.status === "ended" || r.status === "expired");

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 px-4 py-3">
          <label htmlFor="sp-member" className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <UserRound className="size-3.5 text-slate-400" />
            Whose computer?
          </label>
          <select
            id="sp-member"
            value={memberId ?? ""}
            onChange={(e) => setMemberId(Number(e.target.value) || null)}
            className="h-8 min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 outline-none focus:border-brand-500 sm:w-64"
          >
            {targets.length === 0 && <option value="">No teammates yet</option>}
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.role ? ` · ${t.role}` : ""}
              </option>
            ))}
          </select>
          <span className="ml-auto hidden text-[11px] text-slate-400 sm:block">Nothing is installed on their PC — ever.</span>
        </div>

        <div className="grid divide-y divide-slate-100 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          {/* Path one: look, point, guide. */}
          <form onSubmit={ask} className="flex flex-col gap-2.5 p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">See their screen</p>
              <p className="mt-0.5 text-xs text-slate-500">
                A link on WhatsApp opens a page in their browser. You watch live, point at things and type one-line
                instructions.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <label htmlFor="sp-note" className="block text-[11px] font-medium text-slate-600">
                  What for? (optional, they see this)
                </label>
                <input
                  id="sp-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. the WordPress login keeps failing"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm outline-none focus:border-brand-500"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !memberId}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:opacity-60"
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                Ask for access
              </button>
            </div>
            <p className="flex items-start gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
              Single-purpose link, expires in two hours, nothing shared until they press the button.
            </p>
          </form>

          {/* Path two: real mouse and keyboard, through the Windows app that is already there. */}
          <div className="p-4">
            {pick ? (
              <AssistPanel
                memberId={pick.id}
                memberName={pick.name}
                helpCode={active.find((r) => r.memberId === pick.id)?.helpCode ?? ""}
                helpCodeAt={active.find((r) => r.memberId === pick.id)?.helpCodeAt ?? null}
              />
            ) : (
              <p className="text-xs text-slate-500">Pick a teammate above to take control.</p>
            )}
          </div>
        </div>
      </Card>

      {active.length > 0 && (
        <div className="space-y-2">
          {active.map((r) => (
            <div
              key={r.id}
              className={cn(
                "rounded-xl border bg-white p-4",
                r.status === "live" ? "border-emerald-200 ring-1 ring-emerald-100" : "border-slate-200",
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="grid size-8 place-items-center rounded-lg bg-slate-100 text-slate-600">
                  <UserRound className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">{r.memberName}</p>
                  <p className="truncate text-[11px] text-slate-500">
                    {r.note || "Remote support request"} · asked {new Date(r.createdAt).toLocaleTimeString()}
                  </p>
                </div>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1",
                    STATUS_STYLE[r.status],
                  )}
                >
                  {STATUS_LABEL[r.status]}
                </span>
                <button
                  type="button"
                  onClick={() => void end(r.id)}
                  className="grid size-7 place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  title="Close this request"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-slate-700">
                    {r.status === "live"
                      ? "Their screen is live — open it."
                      : r.status === "opened"
                        ? `${r.memberName.split(" ")[0]} opened the link and is choosing what to share.`
                        : `Waiting for ${r.memberName.split(" ")[0]} to open the WhatsApp link.`}
                  </p>
                  <p className="text-[10px] text-slate-400">The window opens here; keep both tabs open.</p>
                </div>
                <Link
                  href={r.viewerUrl}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-white transition",
                    r.status === "live" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-slate-900 hover:bg-slate-700",
                  )}
                >
                  <Play className="size-3.5" /> Open screen
                </Link>
                <button
                  type="button"
                  onClick={() => void copy(`${window.location.origin}${r.url}`, `link-${r.id}`)}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100"
                >
                  {copied === `link-${r.id}` ? <Check className="size-3" /> : <Copy className="size-3" />}
                  Copy link
                </button>
              </div>

              {r.helpCode ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-indigo-50/60 px-3 py-2 text-[11px] text-indigo-900 ring-1 ring-indigo-100">
                  <KeyRound className="size-3.5 shrink-0 text-indigo-600" />
                  <span className="font-mono text-xs font-semibold tracking-[0.15em]">
                    {r.helpCode.slice(0, 3)} {r.helpCode.slice(3)}
                  </span>
                  <span className="text-indigo-700/80">
                    full control · sent{" "}
                    {r.helpCodeAt
                      ? new Date(r.helpCodeAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                      : ""}
                  </span>
                  <span className="text-indigo-700/60">— pick “Take full control” in Quick Assist once they type it.</span>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {active.length === 0 && past.length === 0 && targets.length > 0 && (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white/60 p-8 text-center">
          <span className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500">
            <MonitorSmartphone className="size-5" />
          </span>
          <p className="mt-2 text-sm font-medium text-slate-700">No support requests yet</p>
          <p className="mt-0.5 text-xs text-slate-500">Pick a teammate above and send the first one.</p>
        </div>
      )}

      {targets.length === 0 && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Add a teammate with a phone number first — the link goes out over WhatsApp.
        </p>
      )}

      {past.length > 0 && (
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Earlier requests</p>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {past.slice(0, 8).map((r) => (
              <li key={r.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                <KeyRound className="size-3.5 text-slate-400" />
                <span className="min-w-0 flex-1 truncate text-slate-700">
                  {r.memberName}
                  <span className="text-slate-400"> · {r.note || "support"}</span>
                </span>
                <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-medium ring-1", STATUS_STYLE[r.status])}>
                  {STATUS_LABEL[r.status]}
                </span>
                <span className="text-[11px] text-slate-400">{new Date(r.createdAt).toLocaleDateString()}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
