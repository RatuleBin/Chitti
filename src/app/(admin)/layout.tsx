import type { ReactNode } from "react";
import CommandPalette from "@/components/CommandPalette";
import Sidebar from "@/components/Sidebar";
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
    <div className="app-canvas min-h-dvh pb-16 lg:flex lg:pb-0">
      <Sidebar
        assistantName={settings.assistantName}
        companyName={settings.companyName}
        whatsapp={whatsapp}
        authEnabled={isAuthEnabled(settings.adminPassword)}
      />
      <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
        <div className="animate-fade-in">{children}</div>
      </main>
      <CommandPalette assistantName={settings.assistantName} />
    </div>
  );
}
