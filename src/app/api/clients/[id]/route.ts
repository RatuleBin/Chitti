import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, threads } from "@/db/schema";
import { ensureClientThread, listClientsWithDetails, validateClientInput } from "@/lib/clients";
import { logActivity } from "@/lib/data";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid client ID" }, { status: 400 });

  const [existing] = await db.select().from(clients).where(eq(clients.id, id)).limit(1);
  if (!existing) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const s = await getSettings();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateClientInput(body, true, s.timezone);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  if (Object.keys(v.data).length === 0) {
    return NextResponse.json({ error: "Nothing to update — check the values you sent." }, { status: 400 });
  }

  const [updated] = await db.update(clients).set(v.data).where(eq(clients.id, id)).returning();
  if (updated) await ensureClientThread(updated);
  await logActivity("client", `Updated client ${updated.name}`);
  return NextResponse.json({ client: updated, clients: await listClientsWithDetails() });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid client ID" }, { status: 400 });

  // The conversation is history, not a child of this row: keep it, but move it to Contacts so it
  // stops appearing under a client that no longer exists.
  await db
    .update(threads)
    .set({ kind: "contact", clientId: null })
    .where(eq(threads.clientId, id));

  const [removed] = await db.delete(clients).where(eq(clients.id, id)).returning();
  if (!removed) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  await logActivity("client", `Removed client ${removed.name}`);
  return NextResponse.json({ ok: true, clients: await listClientsWithDetails() });
}
