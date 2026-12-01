import { and, desc, eq, inArray, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, members, threads } from "@/db/schema";
import { digits, jidFor, logActivity, upsertThread } from "@/lib/data";
import { normalizePhone, phoneError } from "@/lib/phone";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  await ensureDb();
  const sp = req.nextUrl.searchParams;
  const filter = sp.get("filter") || "all";
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 100, 1), 200);
  // Hide orphaned member threads whose team member was deleted (ON DELETE SET NULL leaves memberId = null)
  const validThread = or(ne(threads.kind, "member"), isNotNull(threads.memberId))!;
  const conditions: Array<SQL | undefined> = [validThread];
  if (filter === "team") conditions.push(inArray(threads.kind, ["member", "owner"]));
  else if (filter === "clients") conditions.push(eq(threads.kind, "client"));
  else if (filter === "contacts") conditions.push(eq(threads.kind, "contact"));
  else if (filter === "attention") conditions.push(eq(threads.needsAttention, true));

  const [rows, counts] = await Promise.all([
    db
      .select()
      .from(threads)
      .where(and(...conditions))
      .orderBy(desc(threads.lastMessageAt))
      .limit(limit),
    db
      .select({
        all: sql<number>`count(*)::int`,
        team: sql<number>`count(*) filter (where ${threads.kind} in ('member', 'owner'))::int`,
        clients: sql<number>`count(*) filter (where ${threads.kind} = 'client')::int`,
        contacts: sql<number>`count(*) filter (where ${threads.kind} = 'contact')::int`,
        attention: sql<number>`count(*) filter (where ${threads.needsAttention})::int`,
        unread: sql<number>`coalesce(sum(${threads.unread}), 0)::int`,
      })
      .from(threads)
      .where(validThread),
  ]);
  return NextResponse.json({ threads: rows, counts: counts[0] });
}

/** Start a brand-new conversation with any number (contact, or link it to a client). */
export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const rawPhone = typeof body.phone === "string" ? body.phone : "";
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!rawPhone.trim()) return NextResponse.json({ error: "Enter a WhatsApp number" }, { status: 400 });

  const s = await getSettings();
  const phone = normalizePhone(rawPhone, s.timezone);
  const err = phoneError(phone);
  if (err) return NextResponse.json({ error: err }, { status: 400 });
  if (s.ownerPhone && digits(s.ownerPhone) === phone) {
    return NextResponse.json({ error: "That's your own number" }, { status: 400 });
  }
  if (s.chittiNumber && digits(s.chittiNumber) === phone) {
    return NextResponse.json({ error: "That's Chitti's own number" }, { status: 400 });
  }

  const [memberRow] = await db.select().from(members).where(eq(members.phone, phone)).limit(1);
  const [clientRow] = await db.select().from(clients).where(eq(clients.phone, phone)).limit(1);

  const thread = await upsertThread({
    jid: jidFor(phone),
    phone,
    name: name || memberRow?.name || clientRow?.name || "",
    kind: memberRow ? "member" : clientRow ? "client" : "contact",
    memberId: memberRow?.id ?? null,
    clientId: clientRow?.id ?? null,
  });
  await logActivity("message", `Started a conversation with ${thread.name || `+${phone}`}`);
  return NextResponse.json({ thread }, { status: 201 });
}
