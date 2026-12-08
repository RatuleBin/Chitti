import crypto from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { getEvolutionConfig, parseConnectionUpdate, parseEvolutionWebhook } from "@/lib/evolution";
import { processInbound } from "@/lib/manager";
import { getSettings } from "@/lib/settings";
import { recordConnection, webhookSecret } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/**
 * Every call must carry the secret that the registered webhook URL contains. Without it anyone
 * could post a message as a teammate and move their tasks, so a call is refused when the secret
 * cannot be read, never waved through.
 */
async function authorized(req: NextRequest): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  let secret: string;
  try {
    secret = await webhookSecret();
  } catch {
    return { ok: false, error: "Webhook secret unavailable", status: 503 };
  }
  const provided = req.nextUrl.searchParams.get("secret") || req.headers.get("x-webhook-secret") || "";
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  const same = a.length === b.length && crypto.timingSafeEqual(a, b);
  return same ? { ok: true } : { ok: false, error: "Invalid webhook secret", status: 401 };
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
  const auth = await authorized(req);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  // Never refuse a message just because the API credentials are missing or stale: storing an
  // inbound reply needs nothing from Evolution, and dropping it is exactly how a teammate's
  // answer disappeared from the owner's inbox. Sends will fail harmlessly instead.
  const evo = getEvolutionConfig();
  if (!evo.configured) {
    console.warn("[chitti] evolution webhook: received a message while WhatsApp credentials are empty — storing it anyway");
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
