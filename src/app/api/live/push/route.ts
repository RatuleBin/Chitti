import { NextResponse, type NextRequest } from "next/server";
import { pushShot } from "@/lib/liveview";
import { effectiveStatus, getSupportSession } from "@/lib/support";

export const dynamic = "force-dynamic";

/**
 * The teammate's browser posts a still frame here while a support session runs. Public on
 * purpose (the session token is the credential) — it is the fallback when a direct WebRTC
 * line cannot be established between two networks.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const token = typeof body.token === "string" ? body.token : "";
  const row = token ? await getSupportSession(token) : null;
  if (!row) return NextResponse.json({ ok: false, error: "Unknown session" }, { status: 404 });
  const status = effectiveStatus(row);
  if (status === "ended" || status === "expired") {
    return NextResponse.json({ ok: false, stop: true, error: "Session closed" }, { status: 410 });
  }
  const result = pushShot(token, {
    jpeg: typeof body.jpeg === "string" ? body.jpeg : "",
    w: Number(body.w) || 0,
    h: Number(body.h) || 0,
  });
  return NextResponse.json({ ok: result.ok, stop: false, error: result.error }, { status: result.ok ? 200 : 413 });
}
