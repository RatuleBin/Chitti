"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Bot,
  Briefcase,
  ChevronDown,
  ClipboardList,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  MessagesSquare,
  AlarmClock,
  Rocket,
  Search,
  Settings,
  Smartphone,
  Users,
  Video,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: LucideIcon; badge?: boolean };

export default function Sidebar({
  assistantName,
  companyName,
  whatsapp,
  authEnabled,
}: {
  assistantName: string;
  companyName?: string;
  whatsapp: { ok: boolean; label: string };
  authEnabled: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [attention, setAttention] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const workItems: NavItem[] = [
    { href: "/", label: "Home", icon: LayoutDashboard },
    { href: "/call", label: "Video Call", icon: Video },
    { href: "/messages", label: "Messages", icon: MessagesSquare, badge: true },
  ];

  const agencyItems: NavItem[] = [
    { href: "/team", label: "Team", icon: Users },
    { href: "/tasks", label: "Tasks", icon: ListChecks },
    { href: "/clients", label: "Clients", icon: Briefcase },
    { href: "/updates", label: "Updates", icon: ClipboardList },
    { href: "/followups", label: "Follow-ups", icon: AlarmClock },
  ];

  const moreItems: NavItem[] = [{ href: "/deploy", label: "Deploy", icon: Rocket }];

  const setupItems: NavItem[] = [
    { href: "/connect", label: "WhatsApp", icon: Smartphone },
    { href: "/settings", label: "Settings", icon: Settings },
  ];

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/threads?filter=attention&limit=1", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { counts?: { attention?: number } };
        if (alive) setAttention(data.counts?.attention ?? 0);
      } catch {
        // ignore
      }
    };
    load();
    const timer = setInterval(load, 20000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const openPalette = () => {
    setMobileOpen(false);
    window.dispatchEvent(new Event("chitti:open-palette"));
  };

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname.startsWith(href);
  };

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const renderLinks = (items: NavItem[], onNavigate?: () => void) =>
    items.map(({ href, label, icon: Icon, badge }) => {
      const active = isActive(href);
      return (
        <Link
          key={href}
          href={href}
          onClick={onNavigate}
          className={cn(
            "group flex items-center gap-3 rounded-xl px-3.5 py-2 text-sm font-medium transition-all",
            active
              ? "bg-emerald-50 font-semibold text-emerald-700"
              : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900",
          )}
        >
          <Icon className={cn("size-4 shrink-0", active ? "text-emerald-600" : "text-slate-400 group-hover:text-slate-600")} />
          <span className="truncate">{label}</span>
          {badge && attention > 0 && (
            <span className="ml-auto rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-semibold text-white">
              {attention}
            </span>
          )}
        </Link>
      );
    });

  const navContent = (onNavigate?: () => void) => (
    <>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2 scrollbar-thin">
        <div className="space-y-0.5">{renderLinks(workItems, onNavigate)}</div>

        <div>
          <p className="mb-1 px-3.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Workspace</p>
          <div className="space-y-0.5">{renderLinks(agencyItems, onNavigate)}</div>
        </div>

        <div>
          <p className="mb-1 px-3.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Setup</p>
          <div className="space-y-0.5">{renderLinks(setupItems, onNavigate)}</div>
        </div>

        <div>
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className="flex w-full items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold uppercase tracking-wider text-slate-400 transition hover:text-slate-600"
          >
            More tools
            <ChevronDown className={cn("size-3.5 transition-transform", moreOpen && "rotate-180")} />
          </button>
          {moreOpen && <div className="mt-0.5 space-y-0.5">{renderLinks(moreItems, onNavigate)}</div>}
        </div>
      </nav>

      <div className="border-t border-slate-100 p-3">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs">
          <Link href="/settings" className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900">
            <Settings className="size-3.5" /> Settings
          </Link>
          <span className="text-slate-300">·</span>
          <Link href="/connect" className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900">
            <span className={cn("size-2 rounded-full", whatsapp.ok ? "bg-emerald-500" : "bg-slate-300")} />
            {whatsapp.ok ? "WA Live" : "WhatsApp"}
          </Link>
        </div>

        {authEnabled && (
          <button
            type="button"
            onClick={logout}
            className="mt-1.5 flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <LogOut className="size-3.5" /> Sign out
          </button>
        )}
      </div>
    </>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden w-58 shrink-0 border-r border-slate-200/75 bg-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
        <Link href="/" className="flex items-center gap-3 px-5 py-5">
          <div className="grid size-9 place-items-center rounded-xl bg-emerald-600 text-white shadow-xs">
            <Bot className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{assistantName}</p>
            <p className="truncate text-xs text-slate-500">{companyName || "RansTech Digital"}</p>
          </div>
        </Link>
        <div className="px-3 pb-2">
          <button
            type="button"
            onClick={openPalette}
            className="flex w-full items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-2 text-xs font-medium text-slate-500 transition hover:border-slate-300 hover:bg-white hover:text-slate-700"
          >
            <Search className="size-3.5" />
            Search…
            <kbd className="ml-auto rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
              ⌘K
            </kbd>
          </button>
        </div>
        {navContent()}
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur-sm lg:hidden">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="grid size-8 place-items-center rounded-xl bg-emerald-600 text-white">
            <Bot className="size-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">{assistantName}</p>
            <p className="text-[11px] text-slate-500">{companyName || "RansTech Digital"}</p>
          </div>
        </Link>
        <div className="flex items-center gap-2">
          {attention > 0 && (
            <Link
              href="/messages"
              className="rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-semibold text-white"
            >
              {attention}
            </Link>
          )}
          <button
            type="button"
            onClick={openPalette}
            className="grid size-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            aria-label="Search"
          >
            <Search className="size-4.5" />
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="grid size-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            aria-label="Open menu"
          >
            <Menu className="size-4.5" />
          </button>
        </div>
      </header>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex h-full w-64 max-w-[82vw] flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
              <div className="flex items-center gap-2.5">
                <div className="grid size-8 place-items-center rounded-xl bg-emerald-600 text-white">
                  <Bot className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">{assistantName}</p>
                  <p className="text-[11px] text-slate-500">{companyName || "RansTech Digital"}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close menu"
              >
                <X className="size-4" />
              </button>
            </div>
            {navContent(() => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Mobile quick bottom navigation bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200/80 bg-white/95 px-1 py-1.5 backdrop-blur-md lg:hidden">
        {[
          { href: "/", label: "Home", icon: LayoutDashboard },
          { href: "/call", label: "Call", icon: Video },
          { href: "/messages", label: "Inbox", icon: MessagesSquare },
          { href: "/team", label: "Team", icon: Users },
          { href: "/tasks", label: "Tasks", icon: ListChecks },
        ].map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-medium transition",
                active ? "text-emerald-600 font-semibold" : "text-slate-500 hover:text-slate-900",
              )}
            >
              <Icon className="size-4" />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
