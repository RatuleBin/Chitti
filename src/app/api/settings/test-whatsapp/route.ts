import { NextResponse, type NextRequest } from "next/server";
import { getEvolutionConfig, sendWhatsAppText } from "@/lib/evolution";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!getEvolutionConfig().configured) {
    return NextResponse.json(
      { ok: false, error: "Set EVOLUTION_API_URL, EVOLUTION_API_KEY and EVOLUTION_INSTANCE first." },
      { status: 400 },
    );
  }
  const s = await getSettings();
  const body = (await req.json().catch(() => ({}))) as { number?: unknown };
  const number = (typeof body.number === "string" ? body.number : s.ownerPhone).replace(/[^\d]/g, "");
  if (number.length < 10 || number.length > 16) {
    return NextResponse.json(
      { ok: false, error: "Enter a full number with country code, e.g. 8801712345678" },
      { status: 400 },
    );
  }
  const result = await sendWhatsAppText(
    number,
    `Hi${s.ownerName ? ` ${s.ownerName}` : ""}, this is ${s.assistantName}, your team coordinator. WhatsApp is connected and I am ready to help around the clock.`,
  );
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
