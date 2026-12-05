import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, members, milestones, projects, tasks } from "@/db/schema";
import { logActivity, sendToMember, validateTask } from "@/lib/data";
import { sanitizeHumanText } from "@/lib/humanize";
import { setTaskStatus } from "@/lib/manager";
import { getSettings, ownerLabel } from "@/lib/settings";
import { formatDay } from "@/lib/time";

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
  const v = validateTask(body, true);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const [existing] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (v.data.assigneeId) {
    const [m] = await db.select({ id: members.id }).from(members).where(eq(members.id, v.data.assigneeId)).limit(1);
    if (!m) {
      return NextResponse.json({ error: "That team member no longer exists — pick another assignee." }, { status: 400 });
    }
  }
  if (v.data.clientId) {
    const [c] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, v.data.clientId)).limit(1);
    if (!c) return NextResponse.json({ error: "That client no longer exists — pick another one." }, { status: 400 });
  }

  if (v.data.projectId) {
    const [p] = await db.select({ id: projects.id, clientId: projects.clientId }).from(projects).where(eq(projects.id, v.data.projectId)).limit(1);
    if (!p) return NextResponse.json({ error: "That project no longer exists — pick another one." }, { status: 400 });
    if (v.data.clientId === undefined && p.clientId) v.data.clientId = p.clientId;
    if (v.data.projectId !== existing.projectId) v.data.milestoneId = null;
  }
  if (v.data.milestoneId) {
    const [ms] = await db
      .select({ id: milestones.id, projectId: milestones.projectId })
      .from(milestones)
      .where(eq(milestones.id, v.data.milestoneId))
      .limit(1);
    if (!ms) return NextResponse.json({ error: "That milestone no longer exists." }, { status: 400 });
    const targetProject = v.data.projectId ?? existing.projectId;
    if (ms.projectId !== targetProject) {
      return NextResponse.json({ error: "That milestone belongs to a different project." }, { status: 400 });
    }
  }

  const s = await getSettings();
  const { status, ...rest } = v.data;
  if (Object.keys(rest).length) await db.update(tasks).set({ ...rest, updatedAt: new Date() }).where(eq(tasks.id, id));
  if (status) await setTaskStatus(s, id, status, undefined, "dashboard");

  if (rest.assigneeId && rest.assigneeId !== existing.assigneeId && body.notify !== false) {
    const [m] = await db.select().from(members).where(eq(members.id, rest.assigneeId)).limit(1);
    const [t] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
    if (m && t) {
      const parts = [`Hi ${m.name.split(" ")[0]}, ${ownerLabel(s)} assigned a task to you: ${t.title}.`];
      if (t.description) parts.push(t.description);
      if (t.dueDate) parts.push(`Target date is ${formatDay(t.dueDate)}.`);
      parts.push("Let me know how it goes or if anything gets in your way.");
      const prompt = sanitizeHumanText(parts.join(" "));
      await sendToMember(m, prompt, "task");
      await logActivity("task", `"${t.title}" reassigned to ${m.name}`);
    }
  }
  const [task] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  return NextResponse.json({ task });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const removed = await db.delete(tasks).where(eq(tasks.id, id)).returning({ id: tasks.id });
  if (!removed.length) return NextResponse.json({ error: "Task not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
