import { asc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { clients, followups, members } from "@/db/schema";
import FollowupsBoard, { type FollowupRow } from "@/components/FollowupsBoard";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Follow-ups" };

export default async function FollowupsPage() {
  await ensureDb();
  const s = await getSettings();
  const [rows, team, clientRows] = await Promise.all([
    db
      .select({ f: followups, memberName: members.name, clientName: clients.name })
      .from(followups)
      .leftJoin(members, eq(members.id, followups.memberId))
      .leftJoin(clients, eq(clients.id, followups.clientId))
      .orderBy(asc(followups.dueDate), asc(followups.dueTime))
      .limit(100),
    db
      .select({ id: members.id, name: members.name })
      .from(members)
      .where(eq(members.active, true))
      .orderBy(asc(members.name)),
    db
      .select({ id: clients.id, name: clients.name, company: clients.company })
      .from(clients)
      .where(eq(clients.active, true))
      .orderBy(asc(clients.name)),
  ]);

  const list: FollowupRow[] = rows.map((r) => ({
    id: r.f.id,
    targetType: r.f.targetType as FollowupRow["targetType"],
    memberId: r.f.memberId,
    clientId: r.f.clientId,
    phone: r.f.phone,
    name: r.f.name,
    note: r.f.note,
    dueDate: r.f.dueDate,
    dueTime: r.f.dueTime,
    status: r.f.status,
    sentAt: r.f.sentAt ? r.f.sentAt.toISOString() : null,
    memberName: r.memberName,
    clientName: r.clientName,
  }));

  return (
    <div>
      <FollowupsBoard initialFollowups={list} members={team} clients={clientRows} today={zonedNow(s.timezone).date} />
    </div>
  );
}
