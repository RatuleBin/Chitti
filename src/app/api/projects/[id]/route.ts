import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, members, projects } from "@/db/schema";
import { deleteProject, getProjectDetail, updateProject, validateProject } from "@/lib/projects";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function parseId(ctx: Ctx) {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const s = await getSettings();
  const detail = await getProjectDetail(id, zonedNow(s.timezone).date);
  if (!detail) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  return NextResponse.json({ project: detail });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateProject(body, true);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });

  const [existing] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
  if (!existing) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  if (v.data.clientId) {
    const [c] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, v.data.clientId)).limit(1);
    if (!c) return NextResponse.json({ error: "That client no longer exists — pick another one." }, { status: 400 });
  }
  if (v.data.leadId) {
    const [m] = await db.select({ id: members.id }).from(members).where(eq(members.id, v.data.leadId)).limit(1);
    if (!m) return NextResponse.json({ error: "That teammate is no longer on the team." }, { status: 400 });
  }
  // Date sanity also has to hold against the dates already stored.
  const nextStart = v.data.startDate === undefined ? existing.startDate : v.data.startDate;
  const nextDue = v.data.dueDate === undefined ? existing.dueDate : v.data.dueDate;
  if (nextStart && nextDue && nextStart > nextDue) {
    return NextResponse.json({ error: "The due date can't be before the start date." }, { status: 400 });
  }
  if (Object.keys(v.data).length === 0) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  }

  const project = await updateProject(id, v.data);
  const s = await getSettings();
  const detail = await getProjectDetail(id, zonedNow(s.timezone).date);
  return NextResponse.json({ project: detail ?? project });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const ok = await deleteProject(id);
  if (!ok) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
