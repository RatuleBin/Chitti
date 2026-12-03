import Link from "next/link";
import { Compass, LayoutDashboard, MonitorPlay } from "lucide-react";
import { btn } from "@/components/ui";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="app-canvas grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto grid size-12 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
          <Compass className="size-5" />
        </div>
        <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">That page does not exist</h1>
        <p className="mt-1 text-sm text-slate-500">
          The link may be old or mistyped. Everything else is still where you left it.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Link href="/" className={btn.primary}>
            <LayoutDashboard /> Back home
          </Link>
          <Link href="/recordings" className={btn.secondary}>
            <MonitorPlay /> Recordings
          </Link>
        </div>
      </div>
    </div>
  );
}
