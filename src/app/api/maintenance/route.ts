import { NextResponse, type NextRequest } from "next/server";
import { inArray } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { activity, clients, members, messages, threads } from "@/db/schema";
import { digits, logActivity } from "@/lib/data";

export const dynamic = "force-dynamic";

const isDemo = (phone: string) => {
  const d = digits(phone);
  return d.length > 6 && (d.startsWith("100000000") || d.startsWith("88010000000"));
};

/**
 * One-time tidy-up for a workspace that still carries the sample data: removes the demo
 * people and clients (and their conversations) and empties the activity feed. Real rows are
 * never touched — the check is the phone number the samples were created with.
 */
export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  if (body.action !== "clear-demo") return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });

  const team = await db.select().from(members);
  const demoMembers = team.filter((m) => isDemo(m.phone));
  const clientRows = await db.select().from(clients);
  const demoClients = clientRows.filter((c) => isDemo(c.phone));

  if (demoMembers.length) {
    const ids = demoMembers.map((m) => m.id);
    const memberThreads = await db.select({ id: threads.id }).from(threads).where(inArray(threads.memberId, ids));
    if (memberThreads.length) {
      await db.delete(messages).where(inArray(messages.threadId, memberThreads.map((t) => t.id)));
      await db.delete(threads).where(inArray(threads.id, memberThreads.map((t) => t.id)));
    }
    await db.delete(members).where(inArray(members.id, ids));
  }
  if (demoClients.length) {
    const ids = demoClients.map((c) => c.id);
    const clientThreads = await db.select({ id: threads.id }).from(threads).where(inArray(threads.clientId, ids));
    if (clientThreads.length) {
      await db.delete(messages).where(inArray(messages.threadId, clientThreads.map((t) => t.id)));
      await db.delete(threads).where(inArray(threads.id, clientThreads.map((t) => t.id)));
    }
    await db.delete(clients).where(inArray(clients.id, ids));
  }
  await db.delete(activity);
  await logActivity(
    "system",
    `Removed sample data (${demoMembers.length} people, ${demoClients.length} clients) and cleared the activity feed`,
  );

  return NextResponse.json({ ok: true, members: demoMembers.length, clients: demoClients.length });
}
