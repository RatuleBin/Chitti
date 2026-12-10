import { NextResponse, type NextRequest } from "next/server";
import { isPeerId, isRoomName, joinRoom, leaveRoom, postSignal, readRoom, type SignalKind } from "@/lib/callSignaling";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const SIGNAL_KINDS: SignalKind[] = ["offer", "answer", "ice", "note"];

/**
 * Signalling only: this moves small offers, answers and ICE candidates between
 * browsers in the same room. Video and audio themselves stay peer to peer.
 */
/** Rooms are unguessable, but the endpoint is public: keep a lid on volume anyway. */
function limited(req: NextRequest) {
  // Last X-Forwarded-For entry = the IP your proxy appended; the first is client-supplied.
  const ip =
    (req.headers.get("x-forwarded-for") ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .pop() || "local";
  return !rateLimit(`call:${ip}`, 600, 60_000).ok;
}

export async function GET(req: NextRequest) {
  if (limited(req)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const room = req.nextUrl.searchParams.get("room") ?? "";
  const peer = req.nextUrl.searchParams.get("peer") ?? "";
  const since = Number(req.nextUrl.searchParams.get("since") ?? "0");
  if (!isRoomName(room) || !isPeerId(peer)) {
    return NextResponse.json({ error: "Invalid room" }, { status: 400 });
  }
  const state = readRoom(room, peer, Number.isFinite(since) ? since : 0);
  return NextResponse.json(state, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  if (limited(req)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const room = typeof body.room === "string" ? body.room : "";
  const peer = typeof body.peer === "string" ? body.peer : "";
  if (!isRoomName(room) || !isPeerId(peer)) {
    return NextResponse.json({ error: "Invalid room" }, { status: 400 });
  }
  const action = body.action;

  if (action === "join") {
    const name = typeof body.name === "string" ? body.name : "";
    return NextResponse.json(joinRoom(room, peer, name));
  }
  if (action === "leave") {
    leaveRoom(room, peer);
    return NextResponse.json({ ok: true });
  }
  if (action === "signal") {
    const kind = body.kind as SignalKind;
    if (!SIGNAL_KINDS.includes(kind)) return NextResponse.json({ error: "Invalid signal" }, { status: 400 });
    const to = typeof body.to === "string" && isPeerId(body.to) ? body.to : null;
    return NextResponse.json(postSignal(room, peer, to, kind, body.data ?? null));
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
