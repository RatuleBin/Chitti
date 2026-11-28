import { desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { meetings } from "@/db/schema";
import { activeMembers, sendToMember } from "@/lib/data";
import { formatMeetingRecapForTeam } from "@/lib/intelligence";
import { processMeetingNotes } from "@/lib/manager";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureDb();
  const rows = await db.select().from(meetings).orderBy(desc(meetings.id)).limit(50);
  return NextResponse.json({ meetings: rows });
}

export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await getSettings();

  if (body.action === "share") {
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Select a valid meeting recap." }, { status: 400 });
    }
    const [mtg] = await db.select().from(meetings).where(eq(meetings.id, id)).limit(1);
    if (!mtg) return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
    const team = await activeMembers();
    const recap = formatMeetingRecapForTeam(s, mtg);
    for (const m of team) {
      await sendToMember(m, recap, "meeting");
    }
    const [updated] = await db
      .update(meetings)
      .set({ sharedWithTeam: true })
      .where(eq(meetings.id, id))
      .returning();
    return NextResponse.json({ meeting: updated, sentCount: team.length });
  }

  const rawNotes = typeof body.rawNotes === "string" ? body.rawNotes.trim() : "";
  if (!rawNotes) {
    return NextResponse.json({ error: "Paste or write your rough meeting notes first." }, { status: 400 });
  }
  const title = typeof body.title === "string" ? body.title.trim() : undefined;
  const createTasks = body.createTasks !== false;
  const shareWithTeam = body.shareWithTeam === true;

  const created = await processMeetingNotes(s, { rawNotes, title, createTasks, shareWithTeam });
  return NextResponse.json({ meeting: created }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  await ensureDb();
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await db.delete(meetings).where(eq(meetings.id, id));
  return NextResponse.json({ ok: true });
}
