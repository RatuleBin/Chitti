import { NextResponse, type NextRequest } from "next/server";
import { queueInput, remoteState, type InputEvent } from "@/lib/remote";
import { endSupportRequest, effectiveStatus, getSupportSession } from "@/lib/support";

export const dynamic = "force-dynamic";

/** Owner side: the latest frame plus whether the teammate's helper is still connected. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await getSupportSession(token);
  if (!row) return NextResponse.json({ ok: false, error: "Unknown session" }, { status: 404 });
  const state = remoteState(token);
  const status = effectiveStatus(row);
  return NextResponse.json({
    ok: true,
    status,
    live: state.live,
    agent: state.agent,
    frame: state.frame ? { seq: state.frame.seq, at: state.frame.at, w: state.frame.w, h: state.frame.h } : null,
  });
}

/** Owner side: input events in frame coordinates (the frame is the screen, scaled). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await getSupportSession(token);
  if (!row) return NextResponse.json({ ok: false, error: "Unknown session" }, { status: 404 });
  const status = effectiveStatus(row);
  if (status === "ended" || status === "expired") {
    return NextResponse.json({ ok: false, error: "This session is closed" }, { status: 410 });
  }

  const body = (await req.json().catch(() => ({}))) as { events?: InputEvent[]; stop?: boolean };
  if (body.stop === true) {
    await endSupportRequest(token);
    return NextResponse.json({ ok: true, stopped: true });
  }
  const events = Array.isArray(body.events) ? body.events.slice(0, 50) : [];
  const allowed = new Set(["move", "down", "up", "click", "wheel", "key", "text"]);
  const safe = events.filter((e) => e && typeof e === "object" && allowed.has((e as { type?: string }).type ?? ""));
  if (safe.length) queueInput(token, safe);
  return NextResponse.json({ ok: true, queued: safe.length });
}
