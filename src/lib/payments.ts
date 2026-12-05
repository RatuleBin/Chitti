import { desc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members, payments, tasks } from "@/db/schema";
import { isRealIsoDate } from "./data";
import { totalsBySymbol, type MoneyTotal } from "./money";

export const PAYMENT_STATUSES = ["paid", "pending"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type PaymentRow = {
  id: number;
  memberId: number;
  memberName: string | null;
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
  const amount = typeof body.amount === "string" ? cleanText(body.amount).slice(0, 40) : "";
  if (!amount) return { error: "Enter the amount, for example 12,000 or $250." };
  const taskIdRaw = Number(body.taskId);
  const taskId = Number.isInteger(taskIdRaw) && taskIdRaw > 0 ? taskIdRaw : null;
  const status = typeof body.status === "string" && (PAYMENT_STATUSES as readonly string[]).includes(body.status) ? (body.status as PaymentStatus) : "paid";
  const paidRaw = typeof body.paidAt === "string" ? body.paidAt.trim().slice(0, 10) : "";
  if (paidRaw && !isRealIsoDate(paidRaw)) {
    return { error: "Payment date must be a real date, like 2026-12-05." };
  }
  if (paidRaw && !isRealIsoDate(paidRaw)) return { error: "Payment date must look like 2026-12-05." };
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
    taskTitle: r.taskTitle ?? null,
    createdAt: new Date(r.createdAt).toISOString(),
  }));
}
