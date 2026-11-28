import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, ensureDb } from "@/db";
import { kudos, members, memories } from "@/db/schema";
import { activeMembers } from "@/lib/data";
import { buildTeamPulse } from "@/lib/intelligence";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureDb();
  const s = await getSettings();
  const [pulse, recentKudos, savedMemories, team] = await Promise.all([
    buildTeamPulse(s),
    db
      .select({ kudos, memberName: members.name })
      .from(kudos)
      .leftJoin(members, eq(members.id, kudos.memberId))
      .orderBy(desc(kudos.id))
      .limit(20),
    db.select().from(memories).orderBy(desc(memories.id)).limit(50),
    activeMembers(),
  ]);

  return NextResponse.json({
    pulse,
    kudos: recentKudos.map((r) => ({ ...r.kudos, memberName: r.memberName ?? "Teammate" })),
    memories: savedMemories,
    members: team.map((m) => ({ id: m.id, name: m.name, role: m.role })),
  });
}
