import { asc } from "drizzle-orm";
import { after, NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import { isUniqueViolation, logActivity, samePhone, validateMember } from "@/lib/data";
import { getEvolutionConfig } from "@/lib/evolution";
import { createTask } from "@/lib/manager";
import { getSettings } from "@/lib/settings";
import { addDays, zonedNow } from "@/lib/time";
import { introduceMembers } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

// Placeholder numbers (+1 000-000-000x) that can't reach real people.
const DEMO = [
  { name: "Rafi Ahmed", role: "Frontend Developer (demo)", responsibilities: "Customer dashboard, checkout flow", phone: "10000000001" },
  { name: "Nusrat Jahan", role: "UI/UX Designer (demo)", responsibilities: "Design system, mobile app screens", phone: "10000000002" },
  { name: "Karim Hasan", role: "Backend Developer (demo)", responsibilities: "Payments API, database", phone: "10000000003" },
];

export async function GET() {
  await ensureDb();
  const rows = await db.select().from(members).orderBy(asc(members.name));
  return NextResponse.json({ members: rows });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await getSettings();

  if (body.demo === true) {
    const created = await db.insert(members).values(DEMO).onConflictDoNothing().returning();
    if (created.length) {
      const today = zonedNow(s.timezone).date;
      const idOf = (prefix: string) => created.find((m) => m.name.startsWith(prefix))?.id ?? null;
      await createTask(s, { title: "Finish checkout page UI", description: "Responsive layout and form validation", assigneeId: idOf("Rafi"), dueDate: addDays(today, 1), priority: "high" }, false);
      await createTask(s, { title: "Payments API integration", description: "Checkout session + webhooks", assigneeId: idOf("Karim"), dueDate: addDays(today, 2), priority: "urgent" }, false);
      await createTask(s, { title: "Mobile onboarding screens", description: "3 screens in Figma, hand off to dev", assigneeId: idOf("Nusrat"), dueDate: addDays(today, -1), priority: "medium" }, false);
      await logActivity("team", `Added demo team: ${created.map((m) => m.name).join(", ")}`);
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
        responsibilities: v.data.responsibilities ?? "",
        active: v.data.active ?? true,
      })
      .returning();
    await logActivity("team", `${member.name} joined the team`);
    // Option A: Chitti introduces itself to new members right away (from its own number).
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
