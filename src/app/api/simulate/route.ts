import { and, asc, desc, eq, gt, ne, sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, members, messages, threads } from "@/db/schema";
import { clientThread, digits, jidFor, ownerThread, withSendContext } from "@/lib/data";
import type { ParsedWhatsAppMessage } from "@/lib/evolution";
import { processInbound } from "@/lib/manager";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/**
 * Never let a slow AI provider blow past the proxy timeout: if the brain has not
 * finished within the budget we answer "thinking" and let the work complete in the
 * background. The dashboard polls the thread, so the reply still lands.
 */
const THINK_BUDGET_MS = 42_000;

function raceWithDeadline<T>(work: Promise<T>, ms: number): Promise<{ done: true; value: T } | { done: false }> {
  return Promise.race([
    work.then((value) => ({ done: true as const, value })),
    new Promise<{ done: false }>((resolve) => setTimeout(() => resolve({ done: false }), ms)),
  ]);
}

type As = "owner" | "member" | "client" | "contact";
const asOf = (v: unknown): As =>
  v === "member" ? "member" : v === "client" ? "client" : v === "contact" ? "contact" : "owner";

async function resolveSender(as: As, memberId: number, clientId: number, name: string, phone: string) {
  await ensureDb();
  const s = await getSettings();
  if (as === "owner") {
    const p = digits(s.ownerPhone);
    return { jid: p ? jidFor(p) : "owner@local", phone: p, name: s.ownerName.trim() || "You", clientId: undefined };
  }
  if (as === "member") {
    const [m] = await db.select().from(members).where(eq(members.id, memberId)).limit(1);
    if (!m) return { error: "Team member not found" };
    if (!m.active) return { error: `${m.name} is inactive, activate them in Team first` };
    return { jid: jidFor(m.phone), phone: digits(m.phone), name: m.name, clientId: undefined };
  }
  if (as === "client") {
    const [c] = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1);
    if (!c) return { error: "Client not found" };
    if (!c.active) return { error: `${c.name} is paused, activate them in Clients first` };
    const t = await clientThread(c);
    return { jid: t.jid, phone: t.phone || `1555000${c.id}`, name: c.name, clientId: c.id };
  }
  const p = digits(phone) || `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  return { jid: jidFor(p), phone: p, name: name.trim() || "Unknown contact", clientId: undefined };
}

async function threadMessages(threadId: number | null) {
  if (!threadId) return [];
  const rows = await db.select().from(messages).where(eq(messages.threadId, threadId)).orderBy(desc(messages.id)).limit(60);
  return rows.reverse();
}

/** Loads the existing conversation for a simulated sender. */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const as = asOf(sp.get("as"));
  const sender = await resolveSender(
    as,
    Number(sp.get("memberId")),
    Number(sp.get("clientId")),
    "",
    sp.get("phone") ?? "",
  );
  if ("error" in sender) return NextResponse.json({ error: sender.error }, { status: 400 });
  let threadId: number | null = null;
  if (as === "owner") threadId = (await ownerThread(await getSettings())).id;
  else if (as === "member" || as === "client" || sp.get("phone")) {
    const [t] = await db.select({ id: threads.id }).from(threads).where(eq(threads.jid, sender.jid)).limit(1);
    threadId = t?.id ?? null;
  }
  return NextResponse.json({ threadId, sender, messages: await threadMessages(threadId) });
}

/**
 * Sends a message to Chitti as the boss, a team member, a dedicated client, or an outside contact.
 * Boss: real actions (messages to the team/clients are delivered) but replies stay in the dashboard.
 * Member/client/contact simulations are fully sandboxed — nothing is sent on real WhatsApp.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const as = asOf(body.as);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return NextResponse.json({ error: "Type a message first" }, { status: 400 });
  if (text.length > 3000) return NextResponse.json({ error: "Message is too long" }, { status: 400 });
  const sender = await resolveSender(
    as,
    Number(body.memberId),
    Number(body.clientId),
    typeof body.name === "string" ? body.name : "",
    typeof body.phone === "string" ? body.phone : "",
  );
  if ("error" in sender) return NextResponse.json({ error: sender.error }, { status: 400 });

  const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${messages.id}), 0)::int` }).from(messages);
  const msg: ParsedWhatsAppMessage = {
    remoteJid: sender.jid,
    replyTo: sender.jid,
    phone: sender.phone,
    name: sender.name,
    text,
    messageId: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    mediaType: null,
    fromMe: false,
    forwarded: body.forwarded === true,
    instanceJid: null,
  };
  try {
    const work = withSendContext(as === "owner" ? { quietOwner: true } : { dryRun: true }, () =>
      processInbound(msg, { simulated: true, asOwner: as === "owner", clientId: sender.clientId }),
    );
    // Background failures must never become unhandled rejections.
    work.catch((err) => console.error("[chitti] background chat failed:", err));

    const raced = await raceWithDeadline(work, THINK_BUDGET_MS);
    if (!raced.done) {
      const [t] = await db.select({ id: threads.id }).from(threads).where(eq(threads.jid, sender.jid)).limit(1);
      return NextResponse.json(
        {
          status: "thinking",
          threadId: t?.id ?? null,
          sender,
          messages: await threadMessages(t?.id ?? null),
        },
        { status: 202 },
      );
    }
    const result = raced.value;
    const threadId = result.threadId ?? null;
    const effects = await db
      .select({
        id: messages.id,
        content: messages.content,
        kind: messages.kind,
        delivery: messages.delivery,
        createdAt: messages.createdAt,
        threadName: threads.name,
        threadKind: threads.kind,
      })
      .from(messages)
      .innerJoin(threads, eq(threads.id, messages.threadId))
      .where(and(gt(messages.id, max), eq(messages.direction, "out"), threadId ? ne(messages.threadId, threadId) : undefined))
      .orderBy(asc(messages.id));
    return NextResponse.json({ status: result.status, threadId, sender, messages: await threadMessages(threadId), effects });
  } catch (err) {
    console.error("[chitti] simulate failed:", err);
    return NextResponse.json({ error: "Chitti couldn't process that message — please try again." }, { status: 500 });
  }
}
