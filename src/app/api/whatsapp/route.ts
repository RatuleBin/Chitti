import { NextResponse, type NextRequest } from "next/server";
import { digits } from "@/lib/data";
import { getEvolutionConfig } from "@/lib/evolution";
import { lastInboxSync, syncWhatsAppInbox } from "@/lib/inbox-sync";
import { getSettings } from "@/lib/settings";
import { cleanBaseUrl, configureWebhook, getWhatsAppStatus, startLinking, unlinkWhatsApp } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/** Live status of the linked WhatsApp number (Option A: Chitti's own number · Option B: yours). */
export async function GET() {
  const s = await getSettings();
  return NextResponse.json({ ...(await getWhatsAppStatus(s)), inboxSync: lastInboxSync() });
}

/** Setup actions: link (QR / pairing code), configure webhook, unlink. */
export async function POST(req: NextRequest) {
  const s = await getSettings();
  if (!getEvolutionConfig().configured) {
    return NextResponse.json(
      { ok: false, error: "Enter your Evolution API Server URL and API Key first." },
      { status: 400 },
    );
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  try {
    switch (body.action) {
      case "connect": {
        const number = typeof body.number === "string" ? digits(body.number) : "";
        if (number && (number.length < 10 || number.length > 15)) {
          return NextResponse.json({ ok: false, error: "Enter the number with country code, e.g. 8801712345678" }, { status: 400 });
        }
        const result = await startLinking(s, {
          number: number || undefined,
          baseUrl: cleanBaseUrl(body.baseUrl) || undefined,
          allowOwnerNumber: body.allowOwnerNumber === true,
        });
        return NextResponse.json(result, { status: result.ok ? 200 : 502 });
      }
      case "webhook": {
        const baseUrl = cleanBaseUrl(body.baseUrl);
        if (!baseUrl) return NextResponse.json({ ok: false, error: "Enter this app's public URL, e.g. https://chitti.example.com" }, { status: 400 });
        const result = await configureWebhook(baseUrl);
        return NextResponse.json(result, { status: result.ok ? 200 : 502 });
      }
      case "sync_inbox": {
        const result = await syncWhatsAppInbox({ force: body.force === true });
        return NextResponse.json(result, { status: result.ok ? 200 : 502 });
      }
      case "logout": {
        const result = await unlinkWhatsApp(s);
        return NextResponse.json(result, { status: result.ok ? 200 : 502 });
      }
      default:
        return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
    }
  } catch (err) {
    console.error("[chitti] whatsapp setup action failed:", err);
    return NextResponse.json({ ok: false, error: "Something went wrong talking to Evolution API." }, { status: 500 });
  }
}
