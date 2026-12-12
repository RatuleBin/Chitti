import { asc } from "drizzle-orm";
import { after, NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import { foldMemberThreads, isUniqueViolation, logActivity, memberThread, phone2Conflict, phoneCrossConflict, samePhone, validateMember } from "@/lib/data";
import { getEvolutionConfig } from "@/lib/evolution";
import { getSettings } from "@/lib/settings";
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

  const v = validateMember(body, false, s.timezone);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  if (s.ownerPhone && samePhone(v.data.phone ?? "", s.ownerPhone)) {
    return NextResponse.json({ error: "That's your own number — add your team members' numbers here." }, { status: 400 });
  }
  if (s.chittiNumber && samePhone(v.data.phone ?? "", s.chittiNumber)) {
    return NextResponse.json({ error: "That's Chitti's own WhatsApp number — add your team members' numbers here." }, { status: 400 });
  }
  if (s.ownerPhone && samePhone(v.data.phone2 ?? "", s.ownerPhone)) {
    return NextResponse.json({ error: "That's your own number — add your team members' numbers here." }, { status: 400 });
  }
  if (s.chittiNumber && samePhone(v.data.phone2 ?? "", s.chittiNumber)) {
    return NextResponse.json({ error: "That's Chitti's own WhatsApp number — add your team members' numbers here." }, { status: 400 });
  }
  const phone2Problem = await phone2Conflict(v.data.phone2 ?? "");
  if (phone2Problem) return NextResponse.json({ error: phone2Problem }, { status: 400 });
  const phoneProblem = await phoneCrossConflict(v.data.phone ?? "");
  if (phoneProblem) return NextResponse.json({ error: phoneProblem }, { status: 400 });
  try {
    const [member] = await db
      .insert(members)
      .values({
        name: v.data.name ?? "",
        phone: v.data.phone ?? "",
        phone2: v.data.phone2 ?? "",
        role: v.data.role ?? "",
        department: v.data.department ?? "General",
        experienceYears: v.data.experienceYears ?? 0,
        keyStrengths: v.data.keyStrengths ?? "",
        responsibilities: v.data.responsibilities ?? "",
        active: v.data.active ?? true,
        // Validate accepts these, so dropping them here made "on leave from day one" look
        // like it had been saved when it never was.
        leaveUntil: v.data.leaveUntil ?? null,
        leaveReason: v.data.leaveReason ?? "",
      })
      .returning();
    await memberThread(member);
    // The second number may already have its own conversation — a chat from before the
    // profile existed, or left over from an older scheme. Fold it now so adding a member
    // with two numbers never shows up as two profiles in the inbox.
    await foldMemberThreads(member).catch((err) => {
      console.error("[chitti] could not fold a member's existing conversations:", err instanceof Error ? err.message : err);
    });
    await logActivity("team", `${member.name} (${member.department}) joined the team`);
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
