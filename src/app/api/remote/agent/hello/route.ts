import { NextResponse, type NextRequest } from "next/server";
import { agentSession } from "@/lib/remote-guard";
import { registerAgent } from "@/lib/remote";
import { markAgentLive } from "@/lib/support";

export const dynamic = "force-dynamic";

/** The helper announces itself: which machine, which OS. Public, guarded by the session token. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const token = typeof body.token === "string" ? body.token : "";
  const state = await agentSession(token);
  if (!state.ok) return NextResponse.json({ ok: false, error: "This support link is not active" }, { status: 410 });

  const os = typeof body.os === "string" ? body.os : "";
  const host = typeof body.host === "string" ? body.host : "";
  registerAgent(token, { os, host });
  await markAgentLive(token, { os, host }).catch(() => {});
  return NextResponse.json({ ok: true, intervalMs: 500 });
}
