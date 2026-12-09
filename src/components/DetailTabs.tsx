import Link from "next/link";
import { cn } from "@/lib/utils";

export type DetailTab = { id: string; label: string; href: string; active: boolean; count?: number };

/** Sections of a detail page, as links: the open one is in the address bar, so it survives a reload and can be shared. */
export default function DetailTabs({ items, label = "Sections" }: { items: DetailTab[]; label?: string }) {
  return (
    <nav aria-label={label} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 sm:flex-wrap">
      {items.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.active ? "page" : undefined}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition",
            t.active ? "bg-slate-900 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900",
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={cn("rounded-full px-1.5 text-[11px] font-semibold tabular-nums", t.active ? "bg-white/20 text-white" : "bg-white text-slate-500")}>{t.count}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}
