import Link from "next/link";
import { Compass, LayoutDashboard } from "lucide-react";
import { btn } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * For a record that was deleted or a mistyped link inside the admin. Rendered within the admin
 * layout, so the sidebar and top bar stay put — the root not-found is for URLs outside the app.
 */
export default function AdminNotFound() {
  return (
    <div className="flex min-h-[55vh] animate-fade-in flex-col items-center justify-center px-4 text-center">
      <div className="grid size-12 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
        <Compass className="size-5" />
      </div>
      <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">That page does not exist</h1>
      <p className="mt-1 max-w-sm text-sm text-slate-500">
        The link may be old or mistyped, or the record was deleted. Everything else is still where you left it.
      </p>
      <Link href="/" className={cn(btn.primary, "mt-5")}>
        <LayoutDashboard /> Back home
      </Link>
    </div>
  );
}
