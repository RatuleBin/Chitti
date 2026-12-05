import { asc, desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, followups, members } from "@/db/schema";
import { activeMembers, firstName } from "@/lib/data";
import { createFollowup, deliverFollowup } from "@/lib/manager";
import { normalizePhone } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { parseDue, parseHHMM, zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureDb();
  const rows = await db
    .select({ followup: followups, memberName: members.name, clientName: clients.name })
    .from(followups)
    .leftJoin(members, eq(members.id, followups.memberId))
    .leftJoin(clients, eq(clients.id, followups.clientId))
    .orderBy(asc(followups.dueDate), asc(followups.dueTime), desc(followups.id))
    .limit(100);
  return NextResponse.json({
    followups: rows.map((r) => ({ ...r.followup, memberName: r.memberName, clientName: r.clientName })),
  });
}

export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await getSettings();

  // "Send now" from the followups board: deliver immediately instead of waiting for the schedule.
  if (body.action === "send") {
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid followup id" }, { status: 400 });
    const [row] = await db.select().from(followups).where(eq(followups.id, id)).limit(1);
    if (!row) return NextResponse.json({ error: "Followup not found" }, { status: 404 });
    if (row.status === "sent") return NextResponse.json({ error: "That followup was already sent" }, { status: 400 });
    let result: Awaited<ReturnType<typeof deliverFollowup>>;
    try {
      result = await deliverFollowup(s, row);
    } catch (err) {
      console.error("[chitti] send followup failed:", err);
      return NextResponse.json({ error: "Could not send that followup." }, { status: 502 });
    }
    const [updated] = await db.select().from(followups).where(eq(followups.id, id)).limit(1);
    if (!result.delivered) {
      return NextResponse.json(
        {
          ok: false,
          followup: updated,
          delivery: result.delivery,
          error: result.error || "Nothing was delivered — WhatsApp is not connected.",
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ ok: true, followup: updated, delivery: result.delivery });
  }

  const now = zonedNow(s.timezone);
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (!note) return NextResponse.json({ error: "Enter what you want to be reminded or followed up about." }, { status: 400 });

  const rawTarget = body.targetType;
  if (rawTarget !== undefined && rawTarget !== "" && !["owner", "member", "client", "contact"].includes(String(rawTarget))) {
    return NextResponse.json({ error: "Who should this follow-up go to?" }, { status: 400 });
  }
  const targetType =
    body.targetType === "member"
      ? "member"
      : body.targetType === "client"
        ? "client"
        : body.targetType === "contact"
          ? "contact"
          : "owner";
  let memberId: number | null = null;
  let clientId: number | null = null;
  let name = typeof body.name === "string" ? body.name.trim() : "";
  let phone = typeof body.phone === "string" ? normalizePhone(body.phone, s.timezone) : "";

  if (targetType === "member") {
    const team = await activeMembers();
    const id = Number(body.memberId);
    const hit = team.find((m) => m.id === id || firstName(m.name).toLowerCase() === name.toLowerCase());
    if (!hit) return NextResponse.json({ error: "Select a valid team member." }, { status: 400 });
    memberId = hit.id;
    name = hit.name;
    phone = hit.phone;
  } else if (targetType === "client") {
    const id = Number(body.clientId);
    const rows = await db.select().from(clients).where(eq(clients.active, true));
    const hit = rows.find((c) => c.id === id) ?? rows.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!hit) return NextResponse.json({ error: "Select a valid client." }, { status: 400 });
    clientId = hit.id;
    name = hit.name;
    phone = hit.phone;
  } else if (targetType === "contact") {
    if (phone.length < 10) return NextResponse.json({ error: "Enter a valid phone number for the contact." }, { status: 400 });
    if (!name) name = `+${phone}`;
  } else {
    name = s.ownerName.trim() || "You";
  }

  const rawDate = typeof body.dueDate === "string" ? body.dueDate.trim() : "";
  const parsedDate = rawDate ? parseDue(rawDate, now.date) : now.date;
  if (rawDate && !parsedDate) {
    return NextResponse.json({ error: "Use a real date, like 2026-12-06 or tomorrow." }, { status: 400 });
  }
  const dueDate = parsedDate ?? now.date;
  const rawTime = typeof body.dueTime === "string" ? body.dueTime.trim() : "";
  if (rawTime && parseHHMM(rawTime) === null) {
    return NextResponse.json({ error: "Use a real time, like 10:30." }, { status: 400 });
  }
  const dueTime = rawTime ? rawTime.padStart(5, "0") : "10:00";

  const created = await createFollowup({ targetType, memberId, clientId, phone, name, note, dueDate, dueTime });
  return NextResponse.json({ followup: created }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  await ensureDb();
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await db.delete(followups).where(eq(followups.id, id));
  return NextResponse.json({ ok: true });
}
