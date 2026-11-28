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
  MessageSquareText,
  MessagesSquare,
  NotebookPen,
  Rocket,
  Settings,
  Smartphone,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

function StatusRow({ label, ok, okText, badText, pulse }: { label: string; ok: boolean; okText: string; badText: string; pulse?: boolean }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-slate-400">{label}</span>
      <span className={cn("inline-flex items-center gap-1.5 font-medium", ok ? "text-emerald-400" : "text-amber-400")}>
        <span className="relative flex size-1.5">
          {pulse && ok && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />}
          <span className={cn("relative inline-flex size-1.5 rounded-full", ok ? "bg-emerald-400" : "bg-amber-400")} />
        </span>
        {ok ? okText : badText}
      </span>
    </div>
  );
}

export default function Sidebar({
  assistantName,
  aiConfigured,
  whatsapp,
  authEnabled,
}: {
  assistantName: string;
  aiConfigured: boolean;
  whatsapp: { ok: boolean; label: string };
  authEnabled: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [attention, setAttention] = useState(0);

  const nav: { href: string; label: string; icon: LucideIcon; badge?: boolean }[] = [
    { href: "/", label: "Today", icon: LayoutDashboard },
    { href: "/chat", label: `Talk to ${assistantName}`, icon: MessageSquareText },
    { href: "/clients", label: "Clients", icon: Briefcase },
    { href: "/brain", label: "Super brain & Gmail", icon: BrainCircuit },
    { href: "/deploy", label: "Auto deploy", icon: Rocket },
    { href: "/meetings", label: "Meeting studio", icon: NotebookPen },
    { href: "/pulse", label: "Team pulse", icon: HeartHandshake },
    { href: "/team", label: "Team", icon: Users },
    { href: "/updates", label: "Work updates", icon: ClipboardList },
    { href: "/tasks", label: "Tasks", icon: ListChecks },
    { href: "/messages", label: "WhatsApp inbox", icon: MessagesSquare, badge: true },
    { href: "/summaries", label: "Daily summaries", icon: FileText },
    { href: "/connect", label: "WhatsApp setup", icon: Smartphone },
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

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-slate-950 text-slate-300 lg:flex">
        <div className="flex items-center gap-3 px-5 py-6">
          <div className="grid size-10 place-items-center rounded-xl bg-linear-to-br from-emerald-400 to-teal-600 text-white shadow-lg shadow-emerald-500/20">
            <Bot className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="truncate font-semibold text-white">{assistantName}</div>
            <div className="text-xs text-slate-400">AI Team Manager</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3">
          {nav.map((item) => {
            const active = isActive(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
                  active ? "bg-white/10 text-white" : "text-slate-400 hover:bg-white/5 hover:text-slate-200",
                )}
              >
                <Icon className={cn("size-4.5", active && "text-emerald-400")} />
                <span className="flex-1 truncate">{item.label}</span>
                {item.badge && attention > 0 && (
                  <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-semibold text-white">{attention}</span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-white/5 p-4">
          <div className="space-y-2 rounded-xl bg-white/5 p-3">
            <StatusRow label="Scheduler" ok okText="On duty 24/7" badText="" pulse />
            <StatusRow label="AI brain" ok={aiConfigured} okText="Connected" badText="Offline mode" />
            <Link href="/connect" className="block rounded-md transition hover:opacity-80">
              <StatusRow label="WhatsApp" ok={whatsapp.ok} okText={whatsapp.label} badText={whatsapp.label} />
            </Link>
          </div>
          {authEnabled && (
            <button
              onClick={logout}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm text-slate-400 transition hover:bg-white/5 hover:text-white"
            >
              Log out
              <LogOut className="size-4" />
            </button>
          )}
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 bg-slate-950 px-3 text-slate-300 lg:hidden">
        <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-linear-to-br from-emerald-400 to-teal-600 text-white">
          <Bot className="size-4" />
        </div>
        <nav className="flex flex-1 items-center gap-1 overflow-x-auto">
          {nav.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                className={cn(
                  "relative grid size-10 shrink-0 place-items-center rounded-lg transition",
                  active ? "bg-white/10 text-emerald-400" : "text-slate-400 hover:text-white",
                )}
              >
                <Icon className="size-5" />
                {item.badge && attention > 0 && <span className="absolute right-1 top-1 size-2 rounded-full bg-rose-500" />}
              </Link>
            );
          })}
        </nav>
      </header>
    </>
  );
}
