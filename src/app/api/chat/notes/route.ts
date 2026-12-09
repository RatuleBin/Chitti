import { NextResponse, type NextRequest } from "next/server";
import { dismissChatNotice } from "@/lib/chat";

export const dynamic = "force-dynamic";

/** "Noted": the owner has seen something Chitti remembered, so it leaves the list. `{ all: true }` clears everything. */
export async function PATCH(req: NextRequest) {
  const body = ((await req.json().catch(() => ({}))) as { id?: unknown; all?: unknown }) ?? {};
  if (body.all === true) {
    await dismissChatNotice("all");
    return NextResponse.json({ ok: true });
  }
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Unknown note." }, { status: 404 });
  await dismissChatNotice(id);
  return NextResponse.json({ ok: true });
}
