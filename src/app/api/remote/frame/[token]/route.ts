import { NextResponse, type NextRequest } from "next/server";
import { remoteState } from "@/lib/remote";

export const dynamic = "force-dynamic";

/** Just the picture, so the viewer can poll cheaply and draw immediately. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const since = Number(req.nextUrl.searchParams.get("since") ?? 0) || 0;
  const state = remoteState(token);
  if (!state.frame) return NextResponse.json({ ok: true, changed: false, live: false });
  if (state.frame.seq === since) return NextResponse.json({ ok: true, changed: false, live: state.live });
  return NextResponse.json({
    ok: true,
    changed: true,
    live: state.live,
    seq: state.frame.seq,
    w: state.frame.w,
    h: state.frame.h,
    at: state.frame.at,
    jpeg: state.frame.jpeg,
  });
}
