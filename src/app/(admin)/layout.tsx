import type { ReactNode } from "react";
import CommandPalette from "@/components/CommandPalette";
import Gonok from "@/components/Gonok";
import Sidebar from "@/components/Sidebar";
import Toaster from "@/components/Toast";
import TopBar from "@/components/TopBar";
import WhatsAppBanner from "@/components/WhatsAppBanner";
import { isAuthEnabled } from "@/lib/auth";
import { getEvolutionConfig } from "@/lib/evolution";
import { whatsAppDown } from "@/lib/wa-state";
import { attentionCount } from "@/lib/data";
import { getSettings } from "@/lib/settings";
import { GONOK_SUGGESTIONS } from "@/lib/gonok";
import { learnedStats } from "@/lib/gonok-learn";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const [settings, attention, brain] = await Promise.all([
    getSettings(),
    attentionCount().catch(() => 0),
    learnedStats().catch(() => null),
  ]);
  const evo = getEvolutionConfig();
  const whatsapp = !evo.configured
    ? { ok: false, label: "Not set up" }
    : whatsAppDown()
      ? { ok: false, label: "Disconnected" }
      : settings.waState === "open"
        ? { ok: true, label: "Connected" }
        : settings.waState === "close" && settings.chittiNumber
          ? { ok: false, label: "Disconnected" }
          : { ok: false, label: "Not linked" };
  return (
    <div className="app-canvas min-h-dvh pb-[calc(4.5rem_+_env(safe-area-inset-bottom))] lg:flex lg:pb-0">
      <Sidebar
        assistantName={settings.assistantName}
        companyName={settings.companyName}
        whatsapp={whatsapp}
        authEnabled={isAuthEnabled(settings.adminPassword)}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          companyName={settings.companyName || settings.assistantName}
          assistantName={settings.assistantName}
          attention={attention}
          waOk={whatsapp.ok}
        />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-brand-600 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
        >
          Skip to content
        </a>
        <main id="main" className="w-full min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-7">
          <div className="mx-auto w-full max-w-6xl">
            {!whatsapp.ok && <WhatsAppBanner label={whatsapp.label} />}
            {children}
          </div>
        </main>
      </div>
      <CommandPalette assistantName={settings.assistantName} />
      <Gonok ownerName={settings.ownerName} suggestions={GONOK_SUGGESTIONS} brain={brain} />
      <Toaster />
    </div>
  );
}
