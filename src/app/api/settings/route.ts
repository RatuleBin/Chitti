import { NextResponse, type NextRequest } from "next/server";
import type { Settings } from "@/db/schema";
import { getAIConfig } from "@/lib/ai";
import { isAuthEnabled } from "@/lib/auth";
import { samePhone } from "@/lib/data";
import { getEvolutionConfig } from "@/lib/evolution";
import { getSettings, updateSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";

function integrations(s: Settings) {
  const ai = getAIConfig();
  const evo = getEvolutionConfig();
  return {
    ai: {
      configured: ai.configured,
      provider: ai.provider,
      envModel: ai.envModel,
      keySource: ai.source,
      maskedKey: ai.maskedKey,
      baseUrl: ai.baseUrl,
    },
    evolution: { configured: evo.configured, url: evo.url, instance: evo.instance },
    whatsapp: { state: s.waState, number: s.chittiNumber, profileName: s.chittiProfileName },
    webhookSecret: Boolean(process.env.WEBHOOK_SECRET?.trim()),
    cronSecret: Boolean(process.env.CRON_SECRET?.trim()),
    adminPassword: isAuthEnabled(s.adminPassword),
    now: zonedNow(s.timezone),
  };
}

export async function GET() {
  const settings = await getSettings();
  return NextResponse.json({ settings, integrations: integrations(settings) });
}

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  const current = await getSettings();
  const mode = input.whatsappMode === "personal" || input.whatsappMode === "dedicated" ? input.whatsappMode : current.whatsappMode;
  if (
    mode === "dedicated" &&
    typeof input.ownerPhone === "string" &&
    input.ownerPhone.trim() &&
    current.chittiNumber &&
    samePhone(input.ownerPhone, current.chittiNumber)
  ) {
    return NextResponse.json(
      { error: `That's ${current.assistantName}'s own WhatsApp number. With Option A, enter your personal number here.` },
      { status: 400 },
    );
  }
  const settings = await updateSettings(input);
  return NextResponse.json({ settings, integrations: integrations(settings) });
}
