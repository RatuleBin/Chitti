import { NextResponse, type NextRequest } from "next/server";
import { agentSession } from "@/lib/remote-guard";
import { pollInput } from "@/lib/remote";

export const dynamic = "force-dynamic";

/** The helper long-polls here for mouse and keyboard events. */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const since = Number(req.nextUrl.searchParams.get("since") ?? 0) || 0;
  const wait = Number(req.nextUrl.searchParams.get("wait") ?? 0) || 0;

  const state = await agentSession(token);
  if (!state.ok) return NextResponse.json({ stop: true, events: [], seq: since }, { status: 410 });

  const result = await pollInput(token, since, wait);
  return NextResponse.json(result);
}
