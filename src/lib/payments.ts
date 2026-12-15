import { desc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members, payments, tasks, type Member, type Payment } from "@/db/schema";
import { firstName, isDelivered, isRealIsoDate, sendToMember } from "./data";
import { parseMoney, totalsBySymbol, type MoneyTotal } from "./money";

export const PAYMENT_STATUSES = ["paid", "pending"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type PaymentRow = {
  id: number;
  /** Null when the teammate behind it was removed — the money stays, detached. */
  memberId: number | null;
  memberName: string | null;
  memberAvatar?: string | null;
  taskId: number | null;
  taskTitle: string | null;
  amount: string;
  note: string;
  status: string;
  paidAt: string | null;
  createdAt: string;
};

function cleanText(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

export function validatePayment(body: Record<string, unknown>):
  | { data: { memberId: number; taskId: number | null; amount: string; note: string; status: PaymentStatus; paidAt: string | null } }
  | { error: string } {
  const memberId = Number(body.memberId);
  if (!Number.isInteger(memberId) || memberId <= 0) return { error: "Pick the teammate this payment is for." };
  const amount =
    typeof body.amount === "string"
      ? cleanText(body.amount).slice(0, 40)
      : typeof body.amount === "number" && Number.isFinite(body.amount)
        ? String(body.amount)
        : "";
  // Free text is fine ("$300", "৳12,000", "1.5k"), but it has to contain a figure the totals can read.
  if (!amount || !parseMoney(amount)) return { error: "Enter the amount, for example 12,000 or $250." };
  // The totals read the figure without its sign, so a minus must never get in: a payment is money given.
  if (/^\s*[-−–]/.test(amount)) return { error: "The amount has to be more than zero." };
  const taskIdRaw = Number(body.taskId);
  const taskId = Number.isInteger(taskIdRaw) && taskIdRaw > 0 ? taskIdRaw : null;
  const status = typeof body.status === "string" && (PAYMENT_STATUSES as readonly string[]).includes(body.status) ? (body.status as PaymentStatus) : "paid";
  const paidRaw = typeof body.paidAt === "string" ? body.paidAt.trim().slice(0, 10) : "";
  if (paidRaw && !isRealIsoDate(paidRaw)) {
    return { error: "Payment date must be a real date, like 2026-12-05." };
  }
  const note = typeof body.note === "string" ? cleanText(body.note).slice(0, 300) : "";
  return { data: { memberId, taskId, amount, note, status, paidAt: paidRaw || null } };
}

/** Paid and still-owed totals, kept per currency. */
export function paymentTotals(rows: Array<{ amount: string; status: string }>): {
  paid: MoneyTotal[];
  pending: MoneyTotal[];
  count: number;
  unreadable: number;
} {
  const paid = totalsBySymbol(rows.filter((r) => r.status === "paid").map((r) => r.amount));
  const pending = totalsBySymbol(rows.filter((r) => r.status !== "paid").map((r) => r.amount));
  return {
    paid: paid.totals,
    pending: pending.totals,
    count: rows.length,
    unreadable: paid.unreadable + pending.unreadable,
  };
}

export async function listPayments(filter?: { memberId?: number }): Promise<PaymentRow[]> {
  await ensureDb();
  const rows = await db
    .select({
      id: payments.id,
      memberId: payments.memberId,
      memberName: members.name,
      memberAvatar: members.avatar,
      taskId: payments.taskId,
      taskTitle: tasks.title,
      amount: payments.amount,
      note: payments.note,
      status: payments.status,
      paidAt: payments.paidAt,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .leftJoin(members, eq(members.id, payments.memberId))
    .leftJoin(tasks, eq(tasks.id, payments.taskId))
    .where(filter?.memberId ? eq(payments.memberId, filter.memberId) : undefined)
    .orderBy(desc(payments.createdAt))
    .limit(500);
  return rows.map((r) => ({
    ...r,
    memberName: r.memberName ?? null,
    memberAvatar: r.memberAvatar ?? null,
    taskTitle: r.taskTitle ?? null,
    createdAt: new Date(r.createdAt).toISOString(),
  }));
}

/**
 * A payment is the one message people screenshot, so it goes out on WhatsApp the moment a
 * payment is marked paid — with the task it was for, when there is one.
 */
export async function sendPaymentReceipt(payment: Payment): Promise<{ delivered: boolean; error?: string }> {
  await ensureDb();
  // A payment whose teammate was removed has nobody to send a receipt to — say so, do not crash.
  if (payment.memberId == null) return { delivered: false, error: "This payment is not attached to a teammate." };
  const [member] = await db.select().from(members).where(eq(members.id, payment.memberId)).limit(1);
  if (!member) return { delivered: false, error: "That teammate no longer exists." };
  const [task] = payment.taskId
    ? await db.select({ title: tasks.title }).from(tasks).where(eq(tasks.id, payment.taskId)).limit(1)
    : [];
  // Laid out like the receipt it is: the amount on its own line, then what it was for.
  const lines = [`Hi ${firstName(member.name)}, your payment has been sent ✅`, "", `Amount: ${payment.amount.trim()}`];
  if (task?.title) lines.push(`For: ${task.title}`);
  if (payment.note.trim()) lines.push(`Note: ${payment.note.trim()}`);
  lines.push("", "Thank you for the work.");
  const text = lines.join("\n");
  const message = await sendToMember(member as Member, text, "payment");
  return isDelivered(message.delivery) ? { delivered: true } : { delivered: false, error: message.meta?.deliveryError ?? "WhatsApp is not connected." };
}
