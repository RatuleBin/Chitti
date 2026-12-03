import type { ReactNode } from "react";
import CommandPalette from "@/components/CommandPalette";
import Sidebar from "@/components/Sidebar";
import Toaster from "@/components/Toast";
import TopBar from "@/components/TopBar";
import { isAuthEnabled } from "@/lib/auth";
import { getEvolutionConfig } from "@/lib/evolution";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const settings = await getSettings();
  const evo = getEvolutionConfig();
  const whatsapp = !evo.configured
    ? { ok: false, label: "Not set up" }
    : settings.waState === "open"
      ? { ok: true, label: "Connected" }
      : settings.waState === "close" && settings.chittiNumber
        ? { ok: false, label: "Disconnected" }
        : { ok: false, label: "Not linked" };
  return (
    <div className="app-canvas min-h-dvh pb-14 lg:flex lg:pb-0">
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
          attention={0}
          waOk={whatsapp.ok}
        />
        <main className="w-full min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-7">
          <div className="mx-auto w-full max-w-6xl animate-fade-in">{children}</div>
        </main>
      </div>
      <CommandPalette assistantName={settings.assistantName} />
      <Toaster />
    </div>
  );
}
