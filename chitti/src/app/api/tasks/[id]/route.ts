import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { members, tasks } from "@/db/schema";
import { logActivity, sendToMember, validateTask } from "@/lib/data";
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
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateTask(body, true);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const [existing] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const s = await getSettings();
  const { status, ...rest } = v.data;
  if (Object.keys(rest).length) await db.update(tasks).set({ ...rest, updatedAt: new Date() }).where(eq(tasks.id, id));
  if (status) await setTaskStatus(s, id, status, undefined, "dashboard");

  if (rest.assigneeId && rest.assigneeId !== existing.assigneeId && body.notify !== false) {
    const [m] = await db.select().from(members).where(eq(members.id, rest.assigneeId)).limit(1);
    const [t] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
    if (m && t) {
      const lines = [`📌 *Task assigned to you by ${ownerLabel(s)}*`, `*${t.title}*`];
      if (t.description) lines.push(t.description);
      if (t.dueDate) lines.push(`📅 Due: ${formatDay(t.dueDate)}`);
      lines.push("", "Reply here with progress or if anything blocks you 🙏");
      await sendToMember(m, lines.join("\n"), "task");
      await logActivity("task", `“${t.title}” reassigned to ${m.name}`);
    }
  }
  const [task] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  return NextResponse.json({ task });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await db.delete(tasks).where(eq(tasks.id, id));
  return NextResponse.json({ ok: true });
}
