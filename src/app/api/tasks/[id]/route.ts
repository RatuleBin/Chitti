import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, members, milestones, projects, tasks } from "@/db/schema";
import { logActivity, validateTask } from "@/lib/data";
import { sendTaskHandover, sendTaskNotice, setTaskStatus, type TaskChange } from "@/lib/manager";
import { getSettings } from "@/lib/settings";
import { formatDay } from "@/lib/time";
import { publicBaseUrl } from "@/lib/url";

const STATUS_WORD: Record<string, string> = {
  todo: "to do",
  in_progress: "in progress",
  blocked: "blocked",
  done: "done",
};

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

  const [task] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);

  // Tell the person doing the work, on WhatsApp, what just changed — every edit, not just creation.
  if (task && body.notify !== false) {
    const reassigned = task.assigneeId !== existing.assigneeId;
    if (reassigned) {
      if (task.assigneeId) {
        await sendTaskNotice(s, task, existing.assigneeId ? "reassigned" : "assigned", [], {
          baseUrl: publicBaseUrl(req.headers),
        });
      }
      if (existing.assigneeId) {
        const newName = task.assigneeId
          ? (await db.select({ name: members.name }).from(members).where(eq(members.id, task.assigneeId)).limit(1))[0]?.name
          : null;
        await sendTaskHandover(s, task, existing.assigneeId, newName ?? "someone else");
        await logActivity("task", `"${task.title}" moved to ${newName ?? "nobody"}`);
      }
    } else if (task.assigneeId) {
      const changes: TaskChange[] = [];
      if (task.title !== existing.title) changes.push({ key: "title", label: "Name", value: task.title });
      if (task.status !== existing.status)
        changes.push({ key: "status", label: "Status", value: STATUS_WORD[task.status] ?? task.status });
      if (task.priority !== existing.priority) {
        const word = task.priority.charAt(0).toUpperCase() + task.priority.slice(1);
        changes.push({ key: "priority", label: "Priority", value: word });
      }
      if (task.dueDate !== existing.dueDate) {
        changes.push({ key: "due", label: "Due", value: task.dueDate ? formatDay(task.dueDate) : "no date now" });
      }
      if (task.description !== existing.description)
        changes.push({
          key: "notes",
          label: "Notes",
          value: task.description.replace(/\s+/g, " ").slice(0, 220) || "cleared",
        });
      if (task.repeatKind !== existing.repeatKind) {
        changes.push({
          key: "repeat",
          label: "Repeats",
          value: task.repeatKind === "none" ? "no longer" : task.repeatKind,
        });
      }
      if (task.projectId !== existing.projectId) {
        const [p] = task.projectId
          ? await db.select({ name: projects.name }).from(projects).where(eq(projects.id, task.projectId)).limit(1)
          : [];
        changes.push({ key: "project", label: "Project", value: p ? p.name : "none now" });
      }
      if (task.clientId !== existing.clientId) {
        const [c] = task.clientId
          ? await db.select({ name: clients.name }).from(clients).where(eq(clients.id, task.clientId)).limit(1)
          : [];
        changes.push({ key: "client", label: "Client", value: c ? c.name : "none now" });
      }
      if (changes.length > 0) await sendTaskNotice(s, task, "updated", changes, { baseUrl: publicBaseUrl(req.headers) });
    }
  }

  return NextResponse.json({ task });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const [existing] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  if (!existing) return NextResponse.json({ error: "Task not found" }, { status: 404 });
  await db.delete(tasks).where(eq(tasks.id, id));
  if (existing.assigneeId && req.nextUrl.searchParams.get("notify") !== "false") {
    const s = await getSettings();
    await sendTaskNotice(s, existing, "cancelled");
  }
  return NextResponse.json({ ok: true });
}
