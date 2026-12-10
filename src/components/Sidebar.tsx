"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BarChart3,
  Briefcase,
  ChevronsLeft,
  Brain,
  ChevronsRight,
  ClipboardList,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  MessageCircle,
  MessagesSquare,
  MonitorPlay,
  NotebookPen,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Users,
  Video,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandMark } from "./ui";
import ThemeToggle from "./ThemeToggle";
import { sectionLabel } from "./nav-labels";
import { useDialogDismiss } from "./useDialogDismiss";
import { readLocal, writeLocal } from "@/lib/storage";
import { CHAT_SEEN_KEY } from "@/lib/chat-client";

type CountKey = "inbox" | "tasks" | "chat";
type Counts = Record<CountKey, number>;
type NavItem = { href: string; label: string; icon: LucideIcon; count?: CountKey };

const ZERO: Counts = { inbox: 0, tasks: 0, chat: 0 };

/** Badge colours: what is owed to you is amber, what is overdue is red, new team chat lines are violet. */
const COUNT_STYLE: Record<CountKey, string> = {
  inbox: "bg-amber-500 text-white",
  tasks: "bg-rose-500 text-white",
  chat: "bg-brand-600 text-white",
};

/** Where you land every day. */
const WORK: NavItem[] = [
  { href: "/", label: "Home", icon: LayoutDashboard },
  { href: "/messages", label: "Inbox", icon: MessagesSquare, count: "inbox" },
  { href: "/chat", label: "Team chat", icon: MessageCircle, count: "chat" },
];

/** Recording and calling live next to each other — both are "open something and share it". */
const TOOLS: NavItem[] = [
  { href: "/recordings", label: "Recordings", icon: MonitorPlay },
  { href: "/call", label: "Calls", icon: Video },
];

/** The actual business: who does what, for whom. */
const PLAN: NavItem[] = [
  { href: "/tasks", label: "Tasks", icon: ListChecks, count: "tasks" },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/clients", label: "Clients", icon: Briefcase },
  { href: "/team", label: "Team", icon: Users },
  { href: "/updates", label: "Updates", icon: ClipboardList },
];

/** What came in and what it earned — money reads on its own. */
const MONEY: NavItem[] = [
  { href: "/payments", label: "Payments", icon: Wallet },
  { href: "/reports", label: "Reports", icon: BarChart3 },
];

/** The owner's own corner — private notes nobody else sees. */
const OWNER: NavItem[] = [
  { href: "/owner", label: "Notes", icon: NotebookPen },
  { href: "/memory", label: "Memory", icon: Brain },
];

const SETUP: NavItem[] = [
  { href: "/connect", label: "WhatsApp setup", icon: Smartphone },
  { href: "/settings", label: "Settings", icon: Settings },
];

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
  const [counts, setCounts] = useState<Counts>(ZERO);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    void Promise.resolve().then(() => {
      if (readLocal("chitti:sidebar") === "collapsed") setCollapsed(true);
    });
  }, []);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      // Hidden tabs do not poll; the badge catches up the moment the tab is back.
      if (document.visibilityState === "hidden") return;
      try {
        const since = Number(readLocal(CHAT_SEEN_KEY)) || 0;
        const res = await fetch(`/api/nav/counts${since ? `?chatSince=${since}` : ""}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as Partial<Counts>;
        if (alive) setCounts({ ...ZERO, ...data });
      } catch {
        // offline — the next tick recovers
      }
    };
    void Promise.resolve().then(load);
    const timer = setInterval(load, 20000);
    document.addEventListener("visibilitychange", load);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);

  useDialogDismiss(mobileOpen, () => setMobileOpen(false));

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      writeLocal("chitti:sidebar", next ? "collapsed" : "open");
      return next;
    });
  }

  const openPalette = () => {
    setMobileOpen(false);
    window.dispatchEvent(new Event("chitti:open-palette"));
  };

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const link = ({ href, label, icon: Icon, count }: NavItem, onNavigate?: () => void) => {
    const active = isActive(href);
    const n = count ? counts[count] : 0;
    return (
      <Link
        key={href}
        href={href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        title={collapsed ? label : undefined}
        className={cn(
          "group relative flex items-center gap-2.5 rounded-md py-1.5 text-[13px] font-medium transition-colors",
          collapsed ? "justify-center px-0" : "px-2.5",
          active
            ? "bg-brand-50 text-brand-700"
            : "text-slate-700 hover:bg-slate-100 hover:text-slate-900",
        )}
      >
        {active && !collapsed && (
          <span className="absolute inset-y-1 left-0 w-[3px] rounded-full bg-brand-400" />
        )}
        <Icon className={cn("size-4 shrink-0", active ? "text-brand-600" : "text-slate-400 group-hover:text-slate-600")} />
        {!collapsed && <span className="truncate">{label}</span>}
        {!collapsed && count && n > 0 && (
          <span
            className={cn(
              "ml-auto grid min-w-5 place-items-center rounded-full px-1.5 text-[10px] font-bold tabular-nums",
              COUNT_STYLE[count],
            )}
          >
            {n > 99 ? "99+" : n}
          </span>
        )}
        {collapsed && count && n > 0 && (
          <span
            className={cn(
              "absolute right-1.5 top-1 size-1.5 rounded-full",
              count === "inbox" ? "bg-amber-400" : "bg-rose-400",
            )}
          />
        )}
      </Link>
    );
  };

  const section = (label: string, items: NavItem[], onNavigate?: () => void) => (
    <div className="space-y-0.5">
      {!collapsed ? (
        <p className="px-2.5 pb-1 pt-3 text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">{label}</p>
      ) : (
        <div className="mx-auto my-2 h-px w-6 bg-slate-200" />
      )}
      {items.map((item) => link(item, onNavigate))}
    </div>
  );

  const navContent = (onNavigate?: () => void, isMobile = false) => (
    <>
      <nav className="scrollbar-shell flex-1 overflow-y-auto px-2 pb-2">
        <div className="pt-1">{section("Workspace", WORK, onNavigate)}</div>
        {section("Plan & deliver", PLAN, onNavigate)}
        {section("Money", MONEY, onNavigate)}
        {section("Tools", TOOLS, onNavigate)}
        {section("Owner", OWNER, onNavigate)}
        {section("Setup", SETUP, onNavigate)}
      </nav>

      <div className={cn("border-t border-slate-200 p-2", collapsed && !isMobile && "space-y-1")}>
        <Link
          href="/connect"
          onClick={onNavigate}
          title={collapsed ? `WhatsApp: ${whatsapp.label}` : undefined}
          className={cn(
            "flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900",
            collapsed && "justify-center px-0",
          )}
        >
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              whatsapp.ok ? "bg-emerald-400 shadow-[0_0_0_3px_rgba(52,211,153,0.15)]" : "bg-slate-500",
            )}
          />
          {!collapsed && (
            <span className={whatsapp.ok ? "text-emerald-700" : "text-slate-500"}>
              {whatsapp.ok ? "WhatsApp live" : `WhatsApp · ${whatsapp.label}`}
            </span>
          )}
        </Link>

        <ThemeToggle className={collapsed ? "mx-auto" : "w-full"} showLabel={!collapsed} />

        {authEnabled && (
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            className={cn(
              "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[11px] font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-900",
              collapsed && "justify-center px-0",
            )}
          >
            <LogOut className="size-3.5" />
            {!collapsed && "Sign out"}
          </button>
        )}
      </div>
    </>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex",
          collapsed ? "w-[68px]" : "w-[248px]",
        )}
      >
        <div className={cn("flex items-center gap-2.5 px-3 py-3", collapsed && "justify-center px-0")}>
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <BrandMark size={8} />
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold leading-tight text-slate-900">
                  {companyName || "Workspace"}
                </p>
                <p className="truncate text-[11px] leading-tight text-slate-500">{assistantName} workspace</p>
              </div>
            )}
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              className="ml-auto grid size-6 place-items-center rounded text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              aria-label="Collapse sidebar"
            >
              <ChevronsLeft className="size-4" />
            </button>
          )}
        </div>

        {collapsed ? (
          <button
            type="button"
            onClick={toggleCollapsed}
            className="mx-auto mb-2 grid size-8 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            aria-label="Expand sidebar"
          >
            <ChevronsRight className="size-4" />
          </button>
        ) : (
          <div className="px-2 pb-1">
            <button
              type="button"
              onClick={openPalette}
              className="flex w-full items-center gap-2 rounded-md bg-slate-100 px-2.5 py-1.5 text-[12px] text-slate-500 transition hover:bg-slate-200 hover:text-slate-900"
            >
              <Search className="size-3.5" />
              Search
              <kbd className="ml-auto rounded border border-slate-200 px-1 py-0.5 text-[10px] font-semibold text-slate-500">
                ⌘K
              </kbd>
            </button>
          </div>
        )}

        {navContent(undefined, false)}

        {collapsed && (
          <button
            type="button"
            onClick={openPalette}
            className="mx-auto mb-2 grid size-8 place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-900"
            aria-label="Search"
          >
            <Search className="size-4" />
          </button>
        )}
      </aside>

      {/* Mobile header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="grid size-9 place-items-center rounded-md text-slate-600 hover:bg-slate-100"
            aria-label="Open menu"
          >
            <Menu className="size-5" />
          </button>
          <Link href="/" className="flex min-w-0 items-center gap-2">
            <div className="grid size-7 shrink-0 place-items-center rounded-md bg-gradient-to-br from-brand-400 to-brand-700 text-white">
              <Sparkles className="size-3.5" />
            </div>
            <span className="min-w-0">
              <span className="block truncate text-[10px] font-medium uppercase leading-tight tracking-wide text-slate-500">
                {companyName || assistantName}
              </span>
              <span className="block truncate text-sm font-semibold leading-tight text-slate-900">
                {sectionLabel(pathname)}
              </span>
            </span>
          </Link>
        </div>
        <div className="flex items-center gap-1">
          {counts.inbox > 0 && (
            <Link
              href="/messages"
              title={`${counts.inbox} conversation${counts.inbox === 1 ? "" : "s"} waiting on you`}
              className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums"
            >
              {counts.inbox > 99 ? "99+" : counts.inbox}
            </Link>
          )}
          <ThemeToggle className="size-9" />
          <button
            type="button"
            onClick={openPalette}
            className="grid size-9 place-items-center rounded-md text-slate-600 hover:bg-slate-100"
            aria-label="Search"
          >
            <Search className="size-4.5" />
          </button>
        </div>
      </header>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex h-full w-[268px] max-w-[85vw] flex-col border-r border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between px-3 py-3">
              <div className="flex items-center gap-2.5">
                <div className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-brand-400 to-brand-700 text-white">
                  <Sparkles className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-slate-900">{companyName || "Workspace"}</p>
                  <p className="truncate text-[11px] text-slate-500">{assistantName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="grid size-8 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Close menu"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="px-2 pb-1">
              <button
                type="button"
                onClick={openPalette}
                className="flex w-full items-center gap-2 rounded-md bg-slate-100 px-2.5 py-1.5 text-[12px] text-slate-500"
              >
                <Search className="size-3.5" /> Search
              </button>
            </div>
            {navContent(() => setMobileOpen(false), true)}
          </aside>
        </div>
      )}

      {/* Mobile bottom nav — six destinations, so six columns and a home-bar safe area */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/97 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden">
        <div className="grid grid-cols-6 gap-0.5 px-1 py-1">
          {[
            { href: "/", label: "Home", icon: LayoutDashboard },
            { href: "/tasks", label: "Tasks", icon: ListChecks },
            { href: "/projects", label: "Projects", icon: FolderKanban },
            { href: "/messages", label: "Inbox", icon: MessagesSquare },
            { href: "/clients", label: "Clients", icon: Briefcase },
            { href: "/recordings", label: "Record", icon: MonitorPlay },
          ].map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            const dot = href === "/messages" ? counts.inbox : href === "/tasks" ? counts.tasks : 0;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[10px] font-medium transition",
                  active ? "bg-brand-50 text-brand-700" : "text-slate-500 hover:bg-slate-100 hover:text-slate-900",
                )}
              >
                <span className="relative">
                  <Icon className={cn("size-[18px] shrink-0", active && "text-brand-600")} />
                  {dot > 0 && (
                    <span className="absolute -right-2 -top-1.5 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-amber-500 px-0.5 text-[8px] font-bold leading-none text-white">
                      {dot > 9 ? "9+" : dot}
                    </span>
                  )}
                </span>
                <span className="w-full truncate text-center leading-none">{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
