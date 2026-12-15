import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { members, payments } from "@/db/schema";
import { isRealIsoDate, logActivity } from "@/lib/data";
import { sendPaymentReceipt } from "@/lib/payments";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function parseId(ctx: Ctx) {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  if (body.status === "paid" || body.status === "pending") next.status = body.status;
  if (typeof body.paidAt === "string") {
    const paidAt = body.paidAt.trim().slice(0, 10);
    if (paidAt && !isRealIsoDate(paidAt)) {
      return NextResponse.json({ error: "Payment date must be a real date, like 2026-12-05." }, { status: 400 });
    }
    next.paidAt = paidAt || null;
  }
  // Giving a removed teammate's payment to someone else still on the team.
  if (body.memberId !== undefined) {
    const memberId = Number(body.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      return NextResponse.json({ error: "Pick a teammate to give this payment to." }, { status: 400 });
    }
    const [member] = await db.select({ id: members.id }).from(members).where(eq(members.id, memberId)).limit(1);
    if (!member) return NextResponse.json({ error: "That teammate is not on the team." }, { status: 404 });
    next.memberId = memberId;
  }
  if (Object.keys(next).length === 0) return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  const [existing] = await db.select().from(payments).where(eq(payments.id, id)).limit(1);
  if (!existing) return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  // Marking something paid without saying when: stamp today, but never overwrite a date that is
  // already there (re-saving a paid row must not move it to today).
  if (next.status === "paid" && !("paidAt" in next) && !existing.paidAt) {
    const s = await getSettings();
    next.paidAt = zonedNow(s.timezone).date;
  }
  const [row] = await db.update(payments).set(next).where(eq(payments.id, id)).returning();
  if (!row) return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  // Only a fresh move to "paid" earns a receipt; flipping the date back and forth must not spam.
  let receipt: { delivered: boolean; error?: string } = { delivered: true };
  if (next.status === "paid") {
    receipt = await sendPaymentReceipt(row);
    await logActivity("payment", `Payment ${row.amount} marked paid`);
  }
  return NextResponse.json({
    payment: row,
    delivered: receipt.delivered,
    error: receipt.delivered ? undefined : receipt.error ?? "WhatsApp is not connected, so the receipt was not sent.",
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const removed = await db.delete(payments).where(eq(payments.id, id)).returning({ id: payments.id });
  if (!removed.length) return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
