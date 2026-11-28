import type { ReactNode } from "react";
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
    <div className="min-h-dvh bg-slate-50 lg:flex">
      <Sidebar
        assistantName={settings.assistantName}
        aiConfigured={getAIConfig().configured}
        whatsapp={whatsapp}
        authEnabled={isAuthEnabled()}
      />
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
