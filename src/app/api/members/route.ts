import { asc, inArray } from "drizzle-orm";
import { after, NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import { AGENCY_TEAM_ROSTER } from "@/lib/agency";
import { isUniqueViolation, logActivity, samePhone, validateMember } from "@/lib/data";
import { getEvolutionConfig } from "@/lib/evolution";
import { createTask } from "@/lib/manager";
import { getSettings } from "@/lib/settings";
import { addDays, zonedNow } from "@/lib/time";
import { introduceMembers } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureDb();
  const rows = await db.select().from(members).orderBy(asc(members.id));
  return NextResponse.json({ members: rows });
}

export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await getSettings();

  if (body.agencyPreset === true || body.demo === true) {
    if (body.replaceDemo === true) {
      // Clean out legacy generic 3-person demo placeholders if present
      await db.delete(members).where(inArray(members.phone, ["10000000001", "10000000002", "10000000003"]));
    }

    const created = await db
      .insert(members)
      .values(
        AGENCY_TEAM_ROSTER.map((m) => ({
          name: m.name,
          phone: m.phone,
          role: m.role,
          department: m.department,
          experienceYears: m.experienceYears,
          aiSpecialty: m.aiSpecialty,
          responsibilities: m.responsibilities,
          active: true,
        })),
      )
      .onConflictDoNothing()
      .returning();

    if (created.length) {
      const today = zonedNow(s.timezone).date;
      for (let i = 0; i < AGENCY_TEAM_ROSTER.length; i++) {
        const seed = AGENCY_TEAM_ROSTER[i];
        if (!seed.sampleTaskTitle) continue;
        const row = created.find((c) => c.phone === seed.phone);
        if (!row) continue;
        await createTask(
          s,
          {
            title: seed.sampleTaskTitle,
            description: seed.sampleTaskDescription ?? "",
            assigneeId: row.id,
            dueDate: addDays(today, (i % 3) + 1),
            priority: seed.sampleTaskPriority ?? "medium",
          },
          false,
        );
      }
      await logActivity(
        "team",
        `Founder ${s.assistantName} onboarded elite AI agency roster (${created.map((m) => m.name).join(", ")})`,
      );
    }
    return NextResponse.json({ members: created }, { status: 201 });
  }

  const v = validateMember(body, false, s.timezone);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  if (s.ownerPhone && samePhone(v.data.phone ?? "", s.ownerPhone)) {
    return NextResponse.json({ error: "That's your own number — add your team members' numbers here." }, { status: 400 });
  }
  if (s.chittiNumber && samePhone(v.data.phone ?? "", s.chittiNumber)) {
    return NextResponse.json({ error: "That's Chitti's own WhatsApp number — add your team members' numbers here." }, { status: 400 });
  }
  try {
    const [member] = await db
      .insert(members)
      .values({
        name: v.data.name ?? "",
        phone: v.data.phone ?? "",
        role: v.data.role ?? "",
        department: v.data.department ?? "General",
        experienceYears: v.data.experienceYears ?? 15,
        aiSpecialty: v.data.aiSpecialty ?? "",
        responsibilities: v.data.responsibilities ?? "",
        active: v.data.active ?? true,
      })
      .returning();
    await logActivity("team", `${member.name} (${member.department}) joined ${s.assistantName}'s agency`);
    if (s.autoIntroduce && s.whatsappMode === "dedicated" && member.active && getEvolutionConfig().configured) {
      after(async () => {
        try {
          await introduceMembers(await getSettings(), [member.id]);
        } catch (err) {
          console.error("[chitti] auto-introduction failed:", err);
        }
      });
    }
    return NextResponse.json({ member }, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json({ error: "This WhatsApp number is already on the team" }, { status: 409 });
    }
    throw err;
  }
}
