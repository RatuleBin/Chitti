import { NextResponse, type NextRequest } from "next/server";
import { applyChatAction, ownerActor } from "@/lib/chat";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** Edit, delete, react, pin: what the owner may do to any line. */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Unknown message." }, { status: 404 });
  const body = ((await req.json().catch(() => ({}))) as Record<string, unknown>) ?? {};
  const r = await applyChatAction(id, ownerActor(await getSettings()), body);
  return NextResponse.json(r.body, { status: r.status });
}
