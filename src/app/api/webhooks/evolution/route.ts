import { after, NextResponse, type NextRequest } from "next/server";
import { getEvolutionConfig, parseConnectionUpdate, parseEvolutionWebhook } from "@/lib/evolution";
import { processInbound } from "@/lib/manager";
import { getSettings } from "@/lib/settings";
import { recordConnection } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

function authorized(req: NextRequest) {
  const secret = process.env.WEBHOOK_SECRET?.trim();
  if (!secret) return true;
  const provided = req.nextUrl.searchParams.get("secret") || req.headers.get("x-webhook-secret") || "";
  return provided === secret;
}

export async function GET() {
  const evo = getEvolutionConfig();
  return NextResponse.json({
    ok: true,
    service: "Chitti — Evolution API webhook",
    evolutionConfigured: evo.configured,
    instance: evo.instance,
    subscribe: ["MESSAGES_UPSERT", "CONNECTION_UPDATE"],
  });
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "Invalid webhook secret" }, { status: 401 });
  }
  const evo = getEvolutionConfig();
  if (!evo.configured) {
    // Nothing can legitimately arrive here before WhatsApp is linked, so an anonymous
    // POST must not be able to inject threads or messages.
    return NextResponse.json({ ok: false, error: "WhatsApp is not configured yet" }, { status: 503 });
  }
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });

  const rawInstance = typeof (body as Record<string, unknown>).instance === "string" ? (body as Record<string, string>).instance : "";
  if (rawInstance && evo.instance && rawInstance !== evo.instance) {
    // Never drop a real message over a naming quirk: log it and keep going.
    console.warn(`[chitti] evolution webhook: instance "${rawInstance}" differs from configured "${evo.instance}"`);
  }

  // Chitti's WhatsApp linked / disconnected → keep the dashboard status accurate.
  const connection = parseConnectionUpdate(body);
  if (connection) {
    after(async () => {
      try {
        await recordConnection(await getSettings(), connection);
      } catch (err) {
        console.error("[chitti] failed to record connection update:", err);
      }
    });
    return NextResponse.json({ ok: true, connection: connection.state });
  }

  const parsed = parseEvolutionWebhook(body);
  if (!parsed.ok) return NextResponse.json({ ok: true, ignored: parsed.reason });

  const message = parsed.message;
  // Acknowledge immediately; the reply handling runs after the response is sent.
  after(async () => {
    try {
      await processInbound(message);
    } catch (err) {
      console.error("[chitti] failed to process WhatsApp message:", err);
    }
  });
  return NextResponse.json({ ok: true, queued: true, from: message.phone || message.replyTo, fromMe: message.fromMe });
}
