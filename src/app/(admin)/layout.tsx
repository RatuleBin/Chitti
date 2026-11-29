import type { ReactNode } from "react";
import CommandPalette from "@/components/CommandPalette";
import FloatingAssistant from "@/components/FloatingAssistant";
import Sidebar from "@/components/Sidebar";
import { getAIConfig } from "@/lib/ai";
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
    <div className="app-canvas min-h-dvh lg:flex">
      <Sidebar
        assistantName={settings.assistantName}
        companyName={settings.companyName}
        aiConfigured={getAIConfig().configured}
        whatsapp={whatsapp}
        authEnabled={isAuthEnabled(settings.adminPassword)}
      />
      <CommandPalette assistantName={settings.assistantName} />
      <FloatingAssistant assistantName={settings.assistantName} />
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
