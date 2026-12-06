import { NextResponse, type NextRequest } from "next/server";
import { agentSession } from "@/lib/remote-guard";
import { pushFrame, registerAgent } from "@/lib/remote";
import { markAgentLive } from "@/lib/support";

export const dynamic = "force-dynamic";

/** One screen frame from the teammate's PC. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const token = typeof body.token === "string" ? body.token : "";
  const state = await agentSession(token);
  if (!state.ok) return NextResponse.json({ ok: false, stop: true, error: "Session ended" }, { status: 410 });

  const jpeg = typeof body.jpeg === "string" ? body.jpeg : "";
  const w = Number(body.w) || 0;
  const h = Number(body.h) || 0;
  const os = typeof body.os === "string" ? body.os : "";
  const host = typeof body.host === "string" ? body.host : "";

  const pushed = pushFrame(token, { jpeg, w, h });
  if (!pushed.ok) return NextResponse.json({ ok: false, error: pushed.error }, { status: 413 });

  if (os || host) {
    registerAgent(token, { os, host });
    await markAgentLive(token, { os, host }).catch(() => {});
  }
  return NextResponse.json({ ok: true, stop: false });
}
