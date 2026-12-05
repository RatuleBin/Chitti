import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { projects } from "@/db/schema";
import { createMilestone, validateMilestone } from "@/lib/projects";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const projectId = Number((await ctx.params).id);
  if (!Number.isInteger(projectId) || projectId <= 0) {
    return NextResponse.json({ error: "Invalid project id" }, { status: 400 });
  }
  const [project] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateMilestone(body);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const milestone = await createMilestone(projectId, v.data);
  return NextResponse.json({ milestone }, { status: 201 });
}
