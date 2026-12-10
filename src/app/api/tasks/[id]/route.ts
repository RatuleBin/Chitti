import { eq, inArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, members, milestones, projects, tasks } from "@/db/schema";
import { assigneesByTask, logActivity, normalizeAssigneeIds, setTaskAssignees, validateTask } from "@/lib/data";
import { sendTaskHandover, sendTaskNotice, sendTaskNotices, setTaskStatus, type TaskChange } from "@/lib/manager";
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
  // Who is on the task before and after: several names when the task is shared, one otherwise.
  const previousSet = (await assigneesByTask([id])).get(id) ?? (existing.assigneeId ? [existing.assigneeId] : []);
  let requestedSet: number[] | null = null;
  if (Array.isArray(body.assigneeIds)) requestedSet = normalizeAssigneeIds(body.assigneeIds);
  else if (v.data.assigneeId !== undefined) requestedSet = v.data.assigneeId ? [v.data.assigneeId] : [];
  if (requestedSet?.length) {
    const found = await db.select({ id: members.id }).from(members).where(inArray(members.id, requestedSet));
    if (found.length !== requestedSet.length) {
      return NextResponse.json({ error: "One of those team members no longer exists — pick the assignees again." }, { status: 400 });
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
  if (requestedSet) await setTaskAssignees(id, requestedSet);
  if (status) await setTaskStatus(s, id, status, undefined, "dashboard");

  const [task] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  const nextSet = requestedSet ?? previousSet;

  // Tell the people doing the work, on WhatsApp, what just changed — every edit, not just creation.
  if (task && body.notify !== false) {
    const added = nextSet.filter((m) => !previousSet.includes(m));
    const removed = previousSet.filter((m) => !nextSet.includes(m));
    const leadChanged = task.assigneeId !== existing.assigneeId;
    const names = async (ids: number[]) => {
      const rows = ids.length ? await db.select({ id: members.id, name: members.name }).from(members).where(inArray(members.id, ids)) : [];
      return rows.map((r) => r.name);
    };
    if (added.length) {
      // New people get the full brief; whoever was already on it is not told twice. When the
      // whole task moved from one person to another, the wording says so.
      const moved = previousSet.length > 0 && removed.length === previousSet.length;
      await sendTaskNotices(s, task, moved ? "reassigned" : "assigned", [], { baseUrl: publicBaseUrl(req.headers) }, added);
    }
    if (leadChanged && task.assigneeId && !added.includes(task.assigneeId) && previousSet.length > 1) {
      // Someone already sharing the task is now the lead.
      await sendTaskNotices(s, task, "reassigned", [], { baseUrl: publicBaseUrl(req.headers) }, [task.assigneeId]);
    }
    if (added.length || removed.length || leadChanged) {
      const list = await names(nextSet);
      const newName = list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
      for (const memberId of removed) await sendTaskHandover(s, task, memberId, newName || "someone else");
      if (added.length || removed.length || leadChanged) {
        await logActivity("task", `"${task.title}" is now ${newName ? `assigned to ${newName}` : "unassigned"}`);
      }
    }
    if (!added.length && !removed.length && !leadChanged && task.assigneeId) {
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
      const prevResources = existing.resources ?? [];
      const nextResources = task.resources ?? [];
      if (JSON.stringify(prevResources) !== JSON.stringify(nextResources)) {
        // The links themselves are listed in full inside the message; this line says what moved.
        changes.push({
          key: "resources",
          label: "Resources",
          value: nextResources.length ? nextResources.map((r) => r.title).join(", ") : "removed",
        });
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
