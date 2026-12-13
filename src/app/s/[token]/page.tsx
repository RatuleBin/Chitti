import type { Metadata } from "next";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import SupportJoin from "@/components/SupportJoin";
import { loadSupportView } from "@/lib/support";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  // No title or description: WhatsApp builds its link-preview card from these head tags,
  // and Chitti's messages should carry plain links. The page itself is unchanged.
  title: { absolute: "" },
  description: "",
  // The token is the credential: never leak it as a referrer to another site.
  referrer: "no-referrer",
  robots: { index: false, follow: false, nocache: true },
};

export default async function SupportJoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await loadSupportView(token);
  const s = await getSettings();

  if (!view) {
    return (
      <main className="grid min-h-dvh place-items-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <span className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500">
            <KeyRound className="size-5" />
          </span>
          <h1 className="mt-3 text-lg font-semibold text-slate-900">This link is not active</h1>
          <p className="mt-1 text-sm text-slate-600">
            Ask {s.ownerName || "your manager"} for a fresh link — each request has its own.
          </p>
          <Link href="/login" className="mt-4 inline-block text-sm font-medium text-brand-700">
            Go to the dashboard
          </Link>
        </div>
      </main>
    );
  }

  return <SupportJoin view={view} />;
}
