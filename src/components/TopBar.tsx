"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, ChevronRight, Command, MessageSquareText, MonitorPlay, Plus } from "lucide-react";
import ThemeToggle from "./ThemeToggle";
import { cn } from "@/lib/utils";

const LABELS: Record<string, string> = {
  "": "Home",
  tasks: "Tasks",
  calendar: "Calendar",
  clients: "Clients",
  team: "Team",
  messages: "Messages",
  updates: "Updates",
  followups: "Follow-ups",
  reports: "Reports",
  call: "Video call",
  recordings: "Recordings",
  connect: "WhatsApp setup",
  deploy: "Deploy",
  settings: "Settings",
};

function useCrumbs() {
  const pathname = usePathname();
  const parts = pathname.split("/").filter(Boolean);
  const crumbs = parts.map((part, i) => ({
    label: LABELS[part] ?? (Number.isFinite(Number(part)) ? `#${part}` : part.replace(/-/g, " ")),
    href: `/${parts.slice(0, i + 1).join("/")}`,
  }));
  return [{ label: "Workspace", href: "/" }, ...crumbs];
}

export default function TopBar({
  companyName,
  assistantName,
  attention,
  waOk,
}: {
  companyName: string;
  assistantName: string;
  attention: number;
  waOk: boolean;
}) {
  const crumbs = useCrumbs();
  const openPalette = () => window.dispatchEvent(new Event("chitti:open-palette"));

  return (
    <header className="sticky top-0 z-20 hidden h-14 items-center gap-3 border-b border-slate-200/90 bg-white/90 px-5 backdrop-blur lg:flex">
      <nav className="flex min-w-0 items-center gap-1 text-[13px]">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <span key={`${c.href}-${i}`} className="flex min-w-0 items-center gap-1">
              {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-slate-300" />}
              {last ? (
                <span className="truncate font-semibold text-slate-900">{c.label}</span>
              ) : (
                <Link href={c.href} className="truncate text-slate-500 transition hover:text-slate-900">
                  {c.label}
                </Link>
              )}
            </span>
          );
        })}
      </nav>

      <button
        type="button"
        onClick={openPalette}
        className="ml-auto flex h-8 w-64 items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-[12px] text-slate-500 transition hover:border-slate-300 hover:bg-white"
      >
        <Command className="size-3.5" />
        Search everything
        <kbd className="ml-auto rounded border border-slate-200 bg-white px-1 text-[10px] font-semibold text-slate-400">
          ⌘K
        </kbd>
      </button>

      <span
        className={cn(
          "hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium xl:inline-flex",
          waOk ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500",
        )}
        title={`WhatsApp ${waOk ? "connected" : "not connected"}`}
      >
        <span className={cn("size-1.5 rounded-full", waOk ? "bg-emerald-500" : "bg-slate-400")} />
        {waOk ? "WhatsApp live" : "WhatsApp off"}
      </span>

      <Link
        href="/messages?f=attention"
        className="relative grid size-8 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
        title="Messages needing a reply"
      >
        <MessageSquareText className="size-4" />
        {attention > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white">
            {attention}
          </span>
        )}
      </Link>

      <Link
        href="/recordings"
        className="grid size-8 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
        title="Record your screen with voice and camera"
      >
        <MonitorPlay className="size-4" />
      </Link>

      <Link
        href="/followups"
        className="grid size-8 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
        title="Follow-ups"
      >
        <Bell className="size-4" />
      </Link>

      <Link
        href="/tasks?new=1"
        className="hidden items-center gap-1.5 rounded-md bg-brand-600 px-2.5 py-1.5 text-[12px] font-semibold text-white transition hover:bg-brand-700 md:inline-flex"
      >
        <Plus className="size-3.5" /> New task
      </Link>

      <ThemeToggle />

      <Link
        href="/settings"
        className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-brand-400 to-brand-700 text-[11px] font-bold text-white"
        title={`${assistantName} · ${companyName}`}
      >
        {companyName.slice(0, 1).toUpperCase()}
      </Link>
    </header>
  );
}
