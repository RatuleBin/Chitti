import { and, asc, eq, gte, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { checkins, members, taskAssignees, tasks, updates } from "@/db/schema";
import TeamManager, { type MemberRow } from "@/components/TeamManager";
import { isMemberOnLeave } from "@/lib/data";
import { getSettings } from "@/lib/settings";
import { addDays, zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Team" };

export default async function TeamPage() {
  const s = await getSettings();
  const now = zonedNow(s.timezone);
  const since = addDays(now.date, -6);
  const [all, todayUps, stats, missed, open, shared] = await Promise.all([
    db.select().from(members).orderBy(asc(members.id)),
    db.select().from(updates).where(eq(updates.date, now.date)).orderBy(asc(updates.id)),
    db
      .select({
        memberId: updates.memberId,
        n: sql<number>`count(distinct ${updates.date})::int`,
        last: sql<string | null>`max(${updates.createdAt})`,
      })
      .from(updates)
      .where(gte(updates.date, since))
      .groupBy(updates.memberId),
    db
      .select({ memberId: checkins.memberId, n: sql<number>`count(*)::int` })
      .from(checkins)
      .where(and(gte(checkins.date, since), eq(checkins.status, "missed")))
      .groupBy(checkins.memberId),
    db
      .select({ assigneeId: tasks.assigneeId, n: sql<number>`count(*)::int` })
      .from(tasks)
      .where(ne(tasks.status, "done"))
      .groupBy(tasks.assigneeId),
    // Shared tasks count for everyone on them, not only for the lead.
    db
      .select({ memberId: taskAssignees.memberId, n: sql<number>`count(*)::int` })
      .from(taskAssignees)
      .innerJoin(tasks, eq(tasks.id, taskAssignees.taskId))
      .where(ne(tasks.status, "done"))
      .groupBy(taskAssignees.memberId),
  ]);

  const rows: MemberRow[] = all.map((m) => {
    const today = todayUps.filter((u) => u.memberId === m.id).at(-1);
    const st = stats.find((x) => x.memberId === m.id);
    return {
      id: m.id,
      name: m.name,
      phone: m.phone,
      avatar: m.avatar,
      role: m.role,
      department: m.department || "General",
      experienceYears: m.experienceYears ?? 0,
      keyStrengths: m.keyStrengths || "",
      responsibilities: m.responsibilities,
      active: m.active,
      todayStatus: today?.status ?? null,
      lastUpdateAt: st?.last ? new Date(st.last).toISOString() : null,
      missed7: missed.find((x) => x.memberId === m.id)?.n ?? 0,
      updates7: st?.n ?? 0,
      openTasks: shared.find((x) => x.memberId === m.id)?.n ?? open.find((x) => x.assigneeId === m.id)?.n ?? 0,
      leaveUntil: m.leaveUntil,
      onLeave: isMemberOnLeave(m, now.date),
    };
  });

  return (
    <div>
      <TeamManager members={rows} assistantName={s.assistantName} companyName={s.companyName} />
    </div>
  );
}
