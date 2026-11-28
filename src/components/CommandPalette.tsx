"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BrainCircuit,
  Briefcase,
  ClipboardList,
  Command,
  FileText,
  HeartHandshake,
  LayoutDashboard,
  ListChecks,
  MessageSquareText,
  MessagesSquare,
  NotebookPen,
  Rocket,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

type PaletteItem = {
  id: string;
  label: string;
  sub: string;
  href?: string;
  action?: string;
  icon: LucideIcon;
  group: "Navigate" | "Instant actions";
};

export default function CommandPalette({ assistantName }: { assistantName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const items: PaletteItem[] = useMemo(
    () => [
      { id: "nav-today", label: "Today Overview", sub: "Executive command center, team status & live feed", href: "/", icon: LayoutDashboard, group: "Navigate" },
      { id: "nav-chat", label: `Talk to ${assistantName}`, sub: "Chat with Super Brain or simulate team & clients", href: "/chat", icon: MessageSquareText, group: "Navigate" },
      { id: "nav-clients", label: "Clients & Account Partner", sub: "Manage client projects, deliverables, updates & invoices", href: "/clients", icon: Briefcase, group: "Navigate" },
      { id: "nav-brain", label: "Super Brain & Gmail Collector", sub: "Synced Gmail products, subscriptions, domains & standing memory", href: "/brain", icon: BrainCircuit, group: "Navigate" },
      { id: "nav-messages", label: "WhatsApp Inbox", sub: "All team, client, and outside contact threads", href: "/messages", icon: MessagesSquare, group: "Navigate" },
      { id: "nav-deploy", label: "Auto Deploy Center", sub: "Deployment targets, webhooks, health checks & rollbacks", href: "/deploy", icon: Rocket, group: "Navigate" },
      { id: "nav-meetings", label: "Meeting Studio", sub: "Turn raw meeting notes into decisions & assigned tasks", href: "/meetings", icon: NotebookPen, group: "Navigate" },
      { id: "nav-pulse", label: "Team Pulse & 1-on-1 Coach", sub: "Morale, workload signals, kudos & coaching", href: "/pulse", icon: HeartHandshake, group: "Navigate" },
      { id: "nav-team", label: "Team Roster", sub: "Manage teammates, roles, WhatsApp numbers & time off", href: "/team", icon: Users, group: "Navigate" },
      { id: "nav-tasks", label: "Tasks & Deliverables", sub: "Track team tasks and client deliverables", href: "/tasks", icon: ListChecks, group: "Navigate" },
      { id: "nav-updates", label: "Work Updates", sub: "Daily completed work, plans & quality reviews", href: "/updates", icon: ClipboardList, group: "Navigate" },
      { id: "nav-summaries", label: "Daily Summaries", sub: "Historical executive reports sent to you", href: "/summaries", icon: FileText, group: "Navigate" },
      { id: "nav-connect", label: "WhatsApp Setup", sub: "Link QR code and configure WhatsApp numbers", href: "/connect", icon: Smartphone, group: "Navigate" },
      { id: "nav-settings", label: "Settings", sub: "Routine schedule, AI model, timezone & preferences", href: "/settings", icon: Settings, group: "Navigate" },
      { id: "act-ask", label: `Open Quick ${assistantName} Drawer`, sub: "Ask or command Chitti right on the current page", action: "open_assistant", icon: Sparkles, group: "Instant actions" },
      { id: "act-checkin", label: "Trigger Team Check-in Now", sub: "Ask every active team member for today's update", action: "checkin", icon: Sparkles, group: "Instant actions" },
      { id: "act-reminder", label: "Nudge Pending Teammates", sub: "Send a polite follow-up to teammates who haven't updated", action: "reminder", icon: Users, group: "Instant actions" },
      { id: "act-summary", label: "Compile & Send Today's Summary", sub: "Generate your executive summary immediately", action: "summary", icon: FileText, group: "Instant actions" },
    ],
    [assistantName],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) => it.label.toLowerCase().includes(q) || it.sub.toLowerCase().includes(q) || it.group.toLowerCase().includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => {
          const next = !prev;
          if (next) {
            setQuery("");
            setSelectedIndex(0);
          }
          return next;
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
    if (open) {
      const t = setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(t);
    }
  }, [open]);

  async function executeItem(item: PaletteItem) {
    if (item.href) {
      setOpen(false);
      router.push(item.href);
      return;
    }
    if (item.action === "open_assistant") {
      setOpen(false);
      window.dispatchEvent(new Event("chitti:open-assistant"));
      return;
    }
    if (item.action) {
      setBusy(item.id);
      try {
        await fetch("/api/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: item.action }),
        });
        setOpen(false);
        router.refresh();
      } finally {
        setBusy(null);
      }
    }
  }

  if (!open) return null;

  const activeIdx = Math.min(selectedIndex, Math.max(0, filtered.length - 1));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 p-4 pt-[12vh] backdrop-blur-xs"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-xl animate-fade-in overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5">
          <Search className="size-4.5 shrink-0 text-emerald-600" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
              } else if (e.key === "Enter" && filtered[activeIdx]) {
                e.preventDefault();
                void executeItem(filtered[activeIdx]);
              }
            }}
            placeholder={`Jump anywhere or run a ${assistantName} command...`}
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

        <div className="scrollbar-thin max-h-[380px] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">No matching destinations or actions.</div>
          ) : (
            (["Navigate", "Instant actions"] as const).map((group) => {
              const groupItems = filtered.filter((x) => x.group === group);
              if (!groupItems.length) return null;
              return (
                <div key={group} className="mb-2 last:mb-0">
                  <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                    {group}
                  </div>
                  {groupItems.map((item) => {
                    const globalIdx = filtered.indexOf(item);
                    const selected = globalIdx === activeIdx;
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setSelectedIndex(globalIdx)}
                        onClick={() => void executeItem(item)}
                        disabled={busy === item.id}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition",
                          selected ? "bg-emerald-50/90 text-slate-900" : "text-slate-700 hover:bg-slate-50",
                        )}
                      >
                        <div
                          className={cn(
                            "grid size-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset transition",
                            selected
                              ? "bg-emerald-600 text-white ring-emerald-600"
                              : "bg-slate-100 text-slate-500 ring-slate-200/70",
                          )}
                        >
                          <Icon className="size-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{item.label}</div>
                          <div className="truncate text-xs text-slate-400">{item.sub}</div>
                        </div>
                        {selected && (
                          <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">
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
            <Command className="size-3" /> Quick Command Bar
          </span>
          <span>↑↓ navigate · Enter open · Esc close</span>
        </div>
      </div>
    </div>
  );
}
