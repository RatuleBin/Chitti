import { NextResponse, type NextRequest } from "next/server";
import { setNotice } from "@/lib/remote";

export const dynamic = "force-dynamic";

/**
 * The agent has no cookie; it identifies itself with the key it got when pairing. This is how the
 * teammate's PC can say "Windows won't let me read the screen" instead of leaving a black rectangle.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const agentKey = typeof body.agentKey === "string" ? body.agentKey : "";
  const message = typeof body.message === "string" ? body.message : "";
  if (!agentKey) return NextResponse.json({ ok: false, error: "Missing agent key" }, { status: 400 });
  return NextResponse.json({ ok: setNotice(agentKey, message) });
}
