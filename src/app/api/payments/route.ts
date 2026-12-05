import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { members, payments, tasks } from "@/db/schema";
import { logActivity } from "@/lib/data";
import { listPayments, validatePayment } from "@/lib/payments";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  await ensureDb();
  const memberId = Number(req.nextUrl.searchParams.get("memberId"));
  return NextResponse.json({
    payments: await listPayments(Number.isInteger(memberId) && memberId > 0 ? { memberId } : undefined),
  });
}

export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validatePayment(body);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });

  const [member] = await db.select({ id: members.id, name: members.name }).from(members).where(eq(members.id, v.data.memberId)).limit(1);
  if (!member) return NextResponse.json({ error: "That teammate no longer exists." }, { status: 404 });
  if (v.data.taskId) {
    const [task] = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, v.data.taskId)).limit(1);
    if (!task) return NextResponse.json({ error: "That task no longer exists." }, { status: 400 });
  }

  const [row] = await db.insert(payments).values(v.data).returning();
  await logActivity("payment", `${v.data.status === "paid" ? "Paid" : "Recorded"} ${v.data.amount} for ${member.name}`);
  return NextResponse.json({ payment: row }, { status: 201 });
}
