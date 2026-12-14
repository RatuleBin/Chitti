import type { Metadata } from "next";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import PortalApp from "@/components/PortalApp";
import { loadPortal } from "@/lib/portal";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  // No title or description: WhatsApp builds its link-preview card from these head tags,
  // and Chitti's messages should carry plain links. The page itself is unchanged.
  title: { absolute: "" },
  description: "",
  // The token in the URL is the credential: never hand it to another site in a referrer.
  referrer: "no-referrer",
  robots: { index: false, follow: false, nocache: true },
};

export default async function PortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const s = await getSettings();
  const view = await loadPortal(token, {
    companyName: s.companyName,
    ownerName: s.ownerName,
    ownerPhone: s.ownerPhone,
    timezone: s.timezone,
    workdays: s.workdays,
  });

  if (!view) {
    return (
      <main className="grid min-h-dvh place-items-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <span className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500">
            <KeyRound className="size-5" />
          </span>
          <h1 className="mt-3 text-lg font-semibold text-slate-900">This link is not active</h1>
          <p className="mt-1 text-sm text-slate-600">
            It may have been replaced with a new one. Ask {s.ownerName || "your manager"} for your latest link, the one
            sent on WhatsApp with your task.
          </p>
          <Link href="/login" className="mt-4 inline-block text-sm font-medium text-violet-700">
            Go to the dashboard
          </Link>
        </div>
      </main>
    );
  }

  return <PortalApp view={view} />;
}
