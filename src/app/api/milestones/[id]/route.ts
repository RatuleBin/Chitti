import { NextResponse, type NextRequest } from "next/server";
import { ensureDb } from "@/db";
import { deleteMilestone, updateMilestone, validateMilestone } from "@/lib/projects";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function parseId(ctx: Ctx) {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateMilestone(body, true);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  if (Object.keys(v.data).length === 0) return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  const milestone = await updateMilestone(id, v.data);
  if (!milestone) return NextResponse.json({ error: "Milestone not found" }, { status: 404 });
  return NextResponse.json({ milestone });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const ok = await deleteMilestone(id);
  if (!ok) return NextResponse.json({ error: "Milestone not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
