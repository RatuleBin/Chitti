"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Bot,
  BrainCircuit,
  Briefcase,
  ClipboardList,
  FileText,
  HeartHandshake,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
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

function StatusRow({
  label,
  ok,
  okText,
  badText,
  pulse,
}: {
  label: string;
  ok: boolean;
  okText: string;
  badText: string;
  pulse?: boolean;
}) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-slate-400">{label}</span>
      <span className={cn("inline-flex items-center gap-1.5 font-medium", ok ? "text-emerald-400" : "text-amber-400")}>
        <span className="relative flex size-1.5">
          {pulse && ok && (
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          )}
          <span className={cn("relative inline-flex size-1.5 rounded-full", ok ? "bg-emerald-400" : "bg-amber-400")} />
        </span>
        {ok ? okText : badText}
      </span>
    </div>
  );
}

type NavItem = { href: string; label: string; icon: LucideIcon; badge?: boolean; accent?: string };
type NavGroup = { title: string; items: NavItem[] };

export default function Sidebar({
  assistantName,
  companyName,
  aiConfigured,
  whatsapp,
  authEnabled,
}: {
  assistantName: string;
  companyName?: string;
  aiConfigured: boolean;
  whatsapp: { ok: boolean; label: string };
  authEnabled: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [attention, setAttention] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);

  const groups: NavGroup[] = [
    {
      title: "Command Center",
      items: [
        { href: "/", label: "Today", icon: LayoutDashboard },
        { href: "/chat", label: `Talk to ${assistantName}`, icon: MessageSquareText },
        { href: "/messages", label: "WhatsApp inbox", icon: MessagesSquare, badge: true },
      ],
    },
    {
      title: "Clients & Intelligence",
      items: [
        { href: "/clients", label: "Clients", icon: Briefcase },
        { href: "/brain", label: "Super brain & Gmail", icon: BrainCircuit },
        { href: "/meetings", label: "Meeting studio", icon: NotebookPen },
      ],
    },
    {
      title: "Team & Delivery",
      items: [
        { href: "/team", label: "Team", icon: Users },
        { href: "/tasks", label: "Tasks & deliverables", icon: ListChecks },
        { href: "/updates", label: "Work updates", icon: ClipboardList },
        { href: "/pulse", label: "Team pulse", icon: HeartHandshake },
        { href: "/summaries", label: "Daily summaries", icon: FileText },
      ],
    },
    {
      title: "Ops & Config",
      items: [
        { href: "/deploy", label: "Auto deploy", icon: Rocket },
        { href: "/connect", label: "WhatsApp setup", icon: Smartphone },
        { href: "/settings", label: "Settings", icon: Settings },
      ],
    },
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

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  function openPalette() {
    window.dispatchEvent(new Event("chitti:open-palette"));
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const navContent = (onNavigate?: () => void) => (
    <>
      <div className="px-3 pb-3">
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            openPalette();
          }}
          className="flex w-full items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-left text-xs text-slate-400 transition hover:border-white/15 hover:bg-white/[0.08] hover:text-slate-200"
        >
          <Search className="size-3.5 text-slate-400" />
          <span className="flex-1 truncate">Search or jump...</span>
          <kbd className="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
            ⌘K
          </kbd>
        </button>
      </div>

      <nav className="scrollbar-dark flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {groups.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              {group.title}
            </div>
            {group.items.map((item) => {
              const active = isActive(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  className={cn(
                    "group relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-all duration-150",
                    active
                      ? "bg-linear-to-r from-emerald-500/18 to-teal-500/8 text-white ring-1 ring-inset ring-emerald-400/25"
                      : "text-slate-400 hover:bg-white/[0.05] hover:text-slate-100",
                  )}
                >
                  {active && (
                    <span className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-r bg-emerald-400" />
                  )}
                  <Icon
                    className={cn(
                      "size-4 shrink-0 transition-colors",
                      active ? "text-emerald-400" : "text-slate-500 group-hover:text-slate-300",
                    )}
                  />
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.badge && attention > 0 && (
                    <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white shadow-xs">
                      {attention}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="space-y-3 border-t border-white/[0.07] p-4">
        <div className="space-y-2 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3">
          <StatusRow label="Scheduler" ok okText="Active 24/7" badText="" pulse />
          <StatusRow label="Super brain" ok={aiConfigured} okText="Multi model AI" badText="Smart rule mode" />
          <Link href="/connect" onClick={onNavigate} className="block rounded-md transition hover:opacity-80">
            <StatusRow label="WhatsApp" ok={whatsapp.ok} okText={whatsapp.label} badText={whatsapp.label} />
          </Link>
        </div>
        {authEnabled && (
          <button
            onClick={logout}
            className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium text-slate-400 transition hover:bg-white/5 hover:text-white"
          >
            Log out
            <LogOut className="size-3.5" />
          </button>
        )}
      </div>
    </>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-slate-900 bg-slate-950 text-slate-300 lg:flex">
        <div className="flex items-center gap-3 px-5 pt-5 pb-4">
          <div className="relative grid size-10 shrink-0 place-items-center rounded-xl bg-linear-to-br from-emerald-400 via-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/25 ring-1 ring-white/20">
            <Bot className="size-5" />
            <span className="absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-full bg-slate-950">
              <Sparkles className="size-2.5 text-emerald-400" />
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-semibold tracking-tight text-white">{assistantName}</span>
              <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-300 ring-1 ring-inset ring-emerald-400/25">
                Founder
              </span>
            </div>
            <div className="truncate text-xs text-slate-400">{companyName || "AI Agency Founder"}</div>
          </div>
        </div>
        {navContent()}
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-white/10 bg-slate-950/95 px-3.5 text-slate-300 backdrop-blur-md lg:hidden">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="grid size-9 place-items-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
            aria-label="Open menu"
          >
            <Menu className="size-5" />
          </button>
          <Link href="/" className="flex items-center gap-2">
            <div className="grid size-7 place-items-center rounded-lg bg-linear-to-br from-emerald-400 to-teal-600 text-white">
              <Bot className="size-4" />
            </div>
            <span className="text-sm font-semibold text-white">{assistantName}</span>
          </Link>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={openPalette}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-300"
          >
            <Search className="size-3.5" /> Search
          </button>
          <Link
            href="/chat"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white"
          >
            <MessageSquareText className="size-3.5" /> Chat
          </Link>
        </div>
      </header>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-slate-950 text-slate-300 shadow-2xl">
            <div className="flex items-center justify-between px-4 py-4">
              <div className="flex items-center gap-2.5">
                <div className="grid size-9 place-items-center rounded-xl bg-linear-to-br from-emerald-400 to-teal-600 text-white">
                  <Bot className="size-4.5" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">{assistantName} · Agency Founder</div>
                  <div className="text-[11px] text-slate-400">{companyName || "AI Agency"}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                aria-label="Close menu"
              >
                <X className="size-4.5" />
              </button>
            </div>
            {navContent(() => setMobileOpen(false))}
          </div>
        </div>
      )}
    </>
  );
}
