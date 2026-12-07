import { NextResponse, type NextRequest } from "next/server";
import { getSession, sessionView } from "@/lib/remote";

export const dynamic = "force-dynamic";

/** Owner's viewer polls this: the newest frame, plus whether the agent is alive. */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const session = getSession(token);
  if (!session) return NextResponse.json({ ok: false, ended: true }, { status: 404 });
  return NextResponse.json({ ok: true, ...sessionView(session) });
}
