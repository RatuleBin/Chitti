import { and, desc, eq, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, members, threads } from "@/db/schema";
import { digits, foldMemberThreads, jidFor, logActivity, memberThread, upsertThread, withThreadAvatar } from "@/lib/data";
import { normalizePhone, phoneError } from "@/lib/phone";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  await ensureDb();
  // One teammate, one profile: fold any second-number or leftover conversation into its
  // owner's inbox before listing, so a duplicate can never be seen — let alone opened.
  // Read-only in the common case: the fold only writes when a stray actually exists.
  try {
    const team = await db.select().from(members);
    for (const m of team) await foldMemberThreads(m);
  } catch (err) {
    console.warn("[chitti] inbox fold skipped:", err instanceof Error ? err.message : err);
  }
  const sp = req.nextUrl.searchParams;
  const filter = sp.get("filter") || "all";
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 100, 1), 200);
  // Hide orphaned member threads whose team member was deleted (ON DELETE SET NULL leaves memberId = null).
  // Owner threads are the old "chat with Chitti" — the inbox is for conversations with people only.
  const validThread = and(
    or(ne(threads.kind, "member"), isNotNull(threads.memberId))!,
    ne(threads.kind, "owner"),
  )!;
  const conditions: Array<SQL | undefined> = [validThread];
  if (filter === "team") conditions.push(eq(threads.kind, "member"));
  else if (filter === "clients") conditions.push(eq(threads.kind, "client"));
  else if (filter === "contacts") conditions.push(eq(threads.kind, "contact"));
  else if (filter === "attention") conditions.push(eq(threads.needsAttention, true));

  const [rows, counts] = await Promise.all([
    db
      .select({ thread: threads, memberAvatar: members.avatar, clientAvatar: clients.avatar })
      .from(threads)
      .leftJoin(members, eq(members.id, threads.memberId))
      .leftJoin(clients, eq(clients.id, threads.clientId))
      .where(and(...conditions))
      .orderBy(desc(threads.lastMessageAt))
      .limit(limit),
    db
      .select({
        all: sql<number>`count(*)::int`,
        team: sql<number>`count(*) filter (where ${threads.kind} = 'member')::int`,
        clients: sql<number>`count(*) filter (where ${threads.kind} = 'client')::int`,
        contacts: sql<number>`count(*) filter (where ${threads.kind} = 'contact')::int`,
        attention: sql<number>`count(*) filter (where ${threads.needsAttention})::int`,
        unread: sql<number>`coalesce(sum(${threads.unread}), 0)::int`,
      })
      .from(threads)
      .where(validThread),
  ]);
  return NextResponse.json({
    threads: rows.map((r) => ({ ...r.thread, avatar: r.memberAvatar || r.clientAvatar || "" })),
    counts: counts[0],
  });
}

/** Start a brand-new conversation with any number (contact, or link it to a client). */
export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  const memberId = Number(body.memberId);
  const clientId = Number(body.clientId);

  // Picking a teammate or client from the compose sheet is the fast path: resolve their
  // number, reuse the conversation if it exists, and never make the user retype a phone.
  if (Number.isInteger(memberId) && memberId > 0) {
    const [m] = await db.select().from(members).where(eq(members.id, memberId)).limit(1);
    if (!m) return NextResponse.json({ error: "That teammate no longer exists." }, { status: 404 });
    const phone = normalizePhone(m.phone, (await getSettings()).timezone);
    const [existing] = await db.select().from(threads).where(eq(threads.jid, jidFor(phone))).limit(1);
    if (existing) {
      const [fixed] = await db
        .update(threads)
        .set({ kind: "member", memberId: m.id, name: existing.name || m.name })
        .where(eq(threads.id, existing.id))
        .returning();
      return NextResponse.json({ thread: await withThreadAvatar(fixed ?? existing), reused: true });
    }
    const thread = await upsertThread({ jid: jidFor(phone), phone, name: m.name, kind: "member", memberId: m.id });
    return NextResponse.json({ thread: await withThreadAvatar(thread), reused: false }, { status: 201 });
  }
  if (Number.isInteger(clientId) && clientId > 0) {
    const [c] = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1);
    if (!c) return NextResponse.json({ error: "That client no longer exists." }, { status: 404 });
    if (!c.phone.trim()) return NextResponse.json({ error: "Add a WhatsApp number to that client first." }, { status: 400 });
    const phone = normalizePhone(c.phone, (await getSettings()).timezone);
    const [existing] = await db.select().from(threads).where(eq(threads.jid, jidFor(phone))).limit(1);
    if (existing) {
      const [fixed] = await db
        .update(threads)
        .set({ kind: "client", clientId: c.id, name: existing.name || c.name })
        .where(eq(threads.id, existing.id))
        .returning();
      return NextResponse.json({ thread: await withThreadAvatar(fixed ?? existing), reused: true });
    }
    const thread = await upsertThread({ jid: jidFor(phone), phone, name: c.name, kind: "client", clientId: c.id });
    return NextResponse.json({ thread: await withThreadAvatar(thread), reused: false }, { status: 201 });
  }

  const rawPhone = typeof body.phone === "string" ? body.phone : "";
  if (!rawPhone.trim()) return NextResponse.json({ error: "Pick a teammate or client, or enter a number" }, { status: 400 });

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

  // Either number on a teammate's profile opens their one inbox, not a fresh "contact" one.
  const [memberRow] = await db
    .select()
    .from(members)
    .where(or(eq(members.phone, phone), eq(members.phone2, phone)))
    .limit(1);
  const [clientRow] = await db.select().from(clients).where(eq(clients.phone, phone)).limit(1);

  // Either number on a teammate's profile opens their one inbox — say so honestly instead of
  // always claiming a brand-new conversation was created.
  let reused = false;
  if (memberRow) {
    const [prior] = await db
      .select({ id: threads.id })
      .from(threads)
      .where(and(eq(threads.kind, "member"), eq(threads.memberId, memberRow.id)))
      .limit(1);
    reused = Boolean(prior);
  }
  const thread = memberRow
    ? await memberThread(memberRow)
    : await upsertThread({
        jid: jidFor(phone),
        phone,
        name: name || clientRow?.name || "",
        kind: clientRow ? "client" : "contact",
        clientId: clientRow?.id ?? null,
      });
  if (!reused) await logActivity("message", `Started a conversation with ${thread.name || `+${phone}`}`);
  return NextResponse.json({ thread: await withThreadAvatar(thread), reused }, { status: reused ? 200 : 201 });
}
