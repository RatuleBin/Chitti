"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Briefcase,
  Brain,
  ClipboardList,
  Command,
  FolderKanban,
  Wallet,
  LayoutDashboard,
  ListChecks,
  Loader2,
  MessageCircle,
  MessagesSquare,
  NotebookPen,
  MonitorPlay,
  Search,
  Settings,
  Smartphone,
  Users,
  Video,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDay } from "@/lib/time";
import { useDialogDismiss } from "./useDialogDismiss";

type Group = "People" | "Clients" | "Tasks" | "Recordings" | "Navigate" | "Instant actions";

type Row = {
  id: string;
  label: string;
  sub: string;
  href?: string;
  action?: string;
  icon: LucideIcon;
  group: Group;
};

type SearchPayload = {
  people: { id: number; name: string; role: string; department: string }[];
  clients: { id: number; name: string; company: string; status: string }[];
  tasks: { id: number; title: string; status: string; dueDate: string | null }[];
  recordings?: { id: string; name: string; durationSec: number }[];
};

const GROUP_ORDER: Group[] = ["People", "Clients", "Tasks", "Recordings", "Navigate", "Instant actions"];

const STATUS_WORD: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
};

/**
 * ⌘K palette: jump to any page, or type to find a teammate, client or task instantly.
 */
export default function CommandPalette({ assistantName }: { assistantName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<SearchPayload | null>(null);
  const [searching, setSearching] = useState(false);
  // Why the last action did not run, shown instead of silently closing the palette.
  const [actionError, setActionError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const navRows: Row[] = useMemo(
    () => [
      { id: "nav-home", label: "Home", sub: "Team status, tasks due and messages", href: "/", icon: LayoutDashboard, group: "Navigate" },
      { id: "nav-messages", label: "Inbox", sub: "WhatsApp inbox for your team, clients and contacts", href: "/messages", icon: MessagesSquare, group: "Navigate" },
      { id: "nav-chat", label: "Team chat", sub: "What the team said, and what Chitti remembered from it", href: "/chat", icon: MessageCircle, group: "Navigate" },
      { id: "nav-memory", label: "Memory", sub: "What Chitti keeps in mind, and what it forgot", href: "/memory", icon: Brain, group: "Navigate" },
      { id: "nav-tasks", label: "Tasks", sub: "Assign work and track what is done", href: "/tasks", icon: ListChecks, group: "Navigate" },
      { id: "nav-projects", label: "Projects", sub: "Client engagements, milestones and project health", href: "/projects", icon: FolderKanban, group: "Navigate" },
      { id: "nav-clients", label: "Clients", sub: "Projects, milestones, invoices and updates", href: "/clients", icon: Briefcase, group: "Navigate" },
      { id: "nav-team", label: "Team", sub: "Teammates, roles, numbers and time off", href: "/team", icon: Users, group: "Navigate" },
      { id: "nav-updates", label: "Updates", sub: "Who reported today and who is missing", href: "/updates", icon: ClipboardList, group: "Navigate" },
      { id: "nav-payments", label: "Payments", sub: "Invoices, what is paid and what is late", href: "/payments", icon: Wallet, group: "Navigate" },
      { id: "nav-reports", label: "Reports", sub: "Agency health: pipeline, workload, invoices, comms", href: "/reports", icon: BarChart3, group: "Navigate" },
      { id: "nav-recordings", label: "Recordings", sub: "Screen + voice + camera recorder and library", href: "/recordings", icon: MonitorPlay, group: "Navigate" },
      { id: "nav-call", label: "Calls", sub: "Call a teammate and share your screen", href: "/call", icon: Video, group: "Navigate" },
      { id: "nav-owner", label: "Owner notes", sub: "Your private notes: leads, ideas, things for later", href: "/owner", icon: NotebookPen, group: "Navigate" },
      { id: "nav-connect", label: "WhatsApp setup", sub: "Link the QR code and set your numbers", href: "/connect", icon: Smartphone, group: "Navigate" },
      { id: "nav-settings", label: "Settings", sub: "Agency details, schedule, WhatsApp, storage and password", href: "/settings", icon: Settings, group: "Navigate" },
      {
        id: "act-checkin",
        label: "Ask the team for an update",
        sub: "Sends today's check-in over WhatsApp",
        action: "checkin",
        icon: ClipboardList,
        group: "Instant actions",
      },
      {
        id: "act-reminder",
        label: "Nudge everyone who has not replied",
        sub: "Polite reminder to pending teammates",
        action: "reminder",
        icon: Users,
        group: "Instant actions",
      },
    ],
    [],
  );

  const searchRows: Row[] = useMemo(() => {
    if (!results) return [];
    return [
      ...results.people.map((p) => ({
        id: `person-${p.id}`,
        label: p.name,
        sub: [p.role, p.department].filter(Boolean).join(" · ") || "Team member",
        href: `/team/${p.id}`,
        icon: Users,
        group: "People" as const,
      })),
      ...results.clients.map((c) => ({
        id: `client-${c.id}`,
        label: c.name,
        sub: c.company || "Client",
        href: `/clients?client=${c.id}`,
        icon: Briefcase,
        group: "Clients" as const,
      })),
      ...(results.recordings ?? []).map((r) => ({
        id: `rec-${r.id}`,
        label: r.name,
        sub: `Recording · ${Math.floor(r.durationSec / 60)}:${String(Math.floor(r.durationSec % 60)).padStart(2, "0")}`,
        href: `/recordings?play=${r.id}`,
        icon: MonitorPlay,
        group: "Recordings" as const,
      })),
      ...results.tasks.map((t) => ({
        id: `task-${t.id}`,
        label: t.title,
        sub: [STATUS_WORD[t.status] ?? t.status, t.dueDate ? `due ${formatDay(t.dueDate)}` : null].filter(Boolean).join(" · "),
        href: "/tasks",
        icon: ListChecks,
        group: "Tasks" as const,
      })),
    ];
  }, [results]);

  useDialogDismiss(open, () => setOpen(false));

  const trimmed = query.trim();

  const rows: Row[] = useMemo(() => {
    const matchesNav = trimmed
      ? navRows.filter(
          (r) =>
            r.label.toLowerCase().includes(trimmed.toLowerCase()) ||
            r.sub.toLowerCase().includes(trimmed.toLowerCase()),
        )
      : navRows;
    return trimmed.length >= 2 ? [...searchRows, ...matchesNav] : matchesNav;
  }, [navRows, searchRows, trimmed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => {
          if (!prev) {
            setQuery("");
            setSelectedIndex(0);
          }
          return !prev;
        });
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    const onOpenEvent = () => {
      setQuery("");
      setSelectedIndex(0);
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("chitti:open-palette", onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("chitti:open-palette", onOpenEvent);
    };
  }, []);

  useEffect(() => {
    if (!open || trimmed.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal, cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<SearchPayload>) : null))
        .then((data) => {
          if (data) setResults(data);
        })
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 160);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [open, trimmed]);

  function changeQuery(value: string) {
    setQuery(value);
    setSelectedIndex(0);
    setActionError(null);
    if (value.trim().length < 2) {
      setResults(null);
      setSearching(false);
    } else {
      setSearching(true);
    }
  }

  async function execute(row: Row) {
    if (row.href) {
      setOpen(false);
      router.push(row.href);
      return;
    }
    if (row.action) {
      setBusy(row.id);
      try {
        const res = await fetch("/api/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: row.action }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        // A check-in that could not be delivered must not look as if it went out: stay open and say why.
        if (!res.ok || data.ok === false) {
          setActionError(data.error || "That did not run. Try again from the dashboard.");
          return;
        }
        setActionError(null);
        setOpen(false);
        router.refresh();
      } catch {
        setActionError("That did not run. Check your connection and try again.");
      } finally {
        setBusy(null);
      }
    }
  }

  if (!open) return null;

  const safeIndex = Math.min(selectedIndex, Math.max(0, rows.length - 1));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/45 p-4 pt-[10vh] backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-xl animate-fade-in overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5">
          {searching ? (
            <Loader2 className="size-4.5 shrink-0 animate-spin text-emerald-600" />
          ) : (
            <Search className="size-4.5 shrink-0 text-emerald-600" />
          )}
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIndex((i) => (rows.length ? (i + 1) % rows.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIndex((i) => (rows.length ? (i - 1 + rows.length) % rows.length : 0));
              } else if (e.key === "Enter" && rows[safeIndex]) {
                e.preventDefault();
                void execute(rows[safeIndex]);
              }
            }}
            placeholder="Search people, clients, tasks — or jump to a page"
            aria-label="Search everything"
            className="flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        {actionError && (
          <p role="alert" className="border-b border-rose-100 bg-rose-50 px-4 py-2.5 text-sm leading-relaxed text-rose-700">
            {actionError}
          </p>
        )}

        <div className="scrollbar-thin max-h-[52vh] overflow-y-auto p-2">
          {rows.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-medium text-slate-700">Nothing found for “{trimmed}”</p>
              <p className="mt-1 text-xs text-slate-400">Try a teammate&apos;s name, a client, or part of a task title.</p>
            </div>
          ) : (
            GROUP_ORDER.map((group) => {
              const groupRows = rows.filter((r) => r.group === group);
              if (!groupRows.length) return null;
              return (
                <div key={group} className="mb-1 last:mb-0">
                  <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                    {group}
                  </div>
                  {groupRows.map((row) => {
                    const index = rows.indexOf(row);
                    const selected = index === safeIndex;
                    const Icon = row.icon;
                    return (
                      <button
                        key={row.id}
                        type="button"
                        onMouseEnter={() => setSelectedIndex(index)}
                        onClick={() => void execute(row)}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition",
                          selected ? "bg-brand-50" : "hover:bg-slate-50",
                        )}
                      >
                        <div
                          className={cn(
                            "grid size-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset transition",
                            selected
                              ? "bg-brand-600 text-white ring-brand-600"
                              : "bg-slate-100 text-slate-500 ring-slate-200/70",
                          )}
                        >
                          {busy === row.id ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-slate-900">{row.label}</div>
                          <div className="truncate text-xs text-slate-400">{row.sub}</div>
                        </div>
                        {selected && (
                          <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-medium text-brand-700 ring-1 ring-brand-200">
                            Enter
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/80 px-4 py-2 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Command className="size-3" /> {assistantName} quick search
          </span>
          <span>↑↓ move · Enter open · Esc close</span>
        </div>
      </div>
    </div>
  );
}
