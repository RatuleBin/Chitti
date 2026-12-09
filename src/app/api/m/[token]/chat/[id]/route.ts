import { NextResponse, type NextRequest } from "next/server";
import { applyChatAction, memberActor } from "@/lib/chat";
import { findPortalMember } from "@/lib/portal";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string; id: string }> };

/** Edit, delete, react: a teammate's own lines only (the action handler enforces it). */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { token, id: idParam } = await ctx.params;
  const member = await findPortalMember(token);
  if (!member) return NextResponse.json({ error: "This link is not active any more." }, { status: 404 });
  const id = Number(idParam);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Unknown message." }, { status: 404 });
  const body = ((await req.json().catch(() => ({}))) as Record<string, unknown>) ?? {};
  const r = await applyChatAction(id, memberActor(member), body);
  return NextResponse.json(r.body, { status: r.status });
}
