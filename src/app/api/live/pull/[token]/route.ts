import { NextResponse, type NextRequest } from "next/server";
import { readShot } from "@/lib/liveview";

export const dynamic = "force-dynamic";

/** Owner side of the fallback: the newest still frame, only behind the dashboard login. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const since = Number(req.nextUrl.searchParams.get("since") ?? 0) || 0;
  const state = readShot(token, since);
  if (!state.shot) return NextResponse.json({ ok: true, changed: false, live: false });
  return NextResponse.json({
    ok: true,
    changed: state.changed,
    live: state.live,
    seq: state.shot.seq,
    w: state.shot.w,
    h: state.shot.h,
    at: state.shot.at,
    jpeg: state.changed ? state.shot.jpeg : undefined,
  });
}
