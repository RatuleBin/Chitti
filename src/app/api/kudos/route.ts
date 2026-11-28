import { desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { kudos, members } from "@/db/schema";
import { activeMembers } from "@/lib/data";
import { sendKudos } from "@/lib/manager";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureDb();
  const rows = await db
    .select({ kudos, memberName: members.name })
    .from(kudos)
    .leftJoin(members, eq(members.id, kudos.memberId))
    .orderBy(desc(kudos.id))
    .limit(50);
  return NextResponse.json({
    kudos: rows.map((r) => ({ ...r.kudos, memberName: r.memberName ?? "Teammate" })),
  });
}

export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await getSettings();
  const memberId = Number(body.memberId);
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const shareWithTeam = body.shareWithTeam === true;

  if (!Number.isInteger(memberId) || memberId <= 0) {
    return NextResponse.json({ error: "Select a team member to recognize." }, { status: 400 });
  }
  if (!reason) {
    return NextResponse.json({ error: "Write a quick note about what they did well." }, { status: 400 });
  }

  const team = await activeMembers();
  const target = team.find((m) => m.id === memberId);
  if (!target) {
    return NextResponse.json({ error: "Could not find that active team member." }, { status: 404 });
  }

  const created = await sendKudos(s, target, reason, undefined, shareWithTeam);
  return NextResponse.json({ kudos: { ...created, memberName: target.name } }, { status: 201 });
}
