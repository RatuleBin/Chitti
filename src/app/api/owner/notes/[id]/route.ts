import { NextResponse, type NextRequest } from "next/server";
import { deleteOwnerNote, updateOwnerNote, validateOwnerNote } from "@/lib/owner-notes";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function parseId(ctx: Ctx) {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateOwnerNote(body, true);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const note = await updateOwnerNote(id, v.data);
  if (!note) return NextResponse.json({ error: "That note no longer exists." }, { status: 404 });
  return NextResponse.json({ note });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const ok = await deleteOwnerNote(id);
  if (!ok) return NextResponse.json({ error: "That note no longer exists." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
