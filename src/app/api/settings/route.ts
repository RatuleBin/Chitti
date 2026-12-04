import { NextResponse, type NextRequest } from "next/server";
import type { Settings } from "@/db/schema";
import { isAuthEnabled } from "@/lib/auth";
import { samePhone } from "@/lib/data";
import { getEvolutionConfig } from "@/lib/evolution";
import { getSettings, updateSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";

function integrations(s: Settings) {
  const evo = getEvolutionConfig();
  return {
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
  // The owner's number is only for reminders; it can never be the number Chitti runs on.
  if (
    typeof input.ownerPhone === "string" &&
    input.ownerPhone.trim() &&
    current.chittiNumber &&
    samePhone(input.ownerPhone, current.chittiNumber)
  ) {
    return NextResponse.json(
      { error: `That is ${current.assistantName}'s own number. Use a different number for your reminders.` },
      { status: 400 },
    );
  }
  const settings = await updateSettings(input);
  return NextResponse.json({ settings, integrations: integrations(settings) });
}
