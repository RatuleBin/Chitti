import { desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { members, messages, threads } from "@/db/schema";
import { digits, logActivity, sendTo, withThreadAvatar } from "@/lib/data";
import { polishHumanMessage } from "@/lib/humanize";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function loadThread(ctx: Ctx) {
  await ensureDb();
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const [thread] = await db.select().from(threads).where(eq(threads.id, id)).limit(1);
  return thread ?? null;
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  const thread = await loadThread(ctx);
  if (!thread) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (thread.unread > 0) await db.update(threads).set({ unread: 0 }).where(eq(threads.id, thread.id));
  // The newest 300, oldest first: a long conversation must still show its latest messages.
  const rows = await db.select().from(messages).where(eq(messages.threadId, thread.id)).orderBy(desc(messages.id)).limit(300);
  rows.reverse();
  const enriched = await withThreadAvatar(thread);
  return NextResponse.json({ thread: { ...enriched, unread: 0 }, messages: rows });
}

/**
 * Send a message from the dashboard. Your words go out exactly as typed — the humanizer is
 * opt-in (`polish: true`) and only used by flows that craft client updates for you.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const thread = await loadThread(ctx);
  if (!thread) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { text?: unknown; polish?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return NextResponse.json({ error: "Message cannot be empty" }, { status: 400 });
  if (text.length > 4000) return NextResponse.json({ error: "Message is too long" }, { status: 400 });

  const s = await getSettings();
  let member =
    thread.kind === "member" && thread.memberId
      ? ((await db.select().from(members).where(eq(members.id, thread.memberId)).limit(1))[0] ?? null)
      : null;

  // Self-heal: a "team" thread can lose its member link (older webhook rows, edited
  if (!member && thread.kind === "member") {
    const phone = digits(thread.phone);
    if (phone) {
      const rows = await db.select().from(members).where(eq(members.active, true));
      const found =
        rows.find((m) => digits(m.phone) === phone) ??
        rows.find((m) => m.name.toLowerCase() === (thread.name || "").toLowerCase()) ??
        null;
      if (found) {
        member = found;
        await db.update(threads).set({ memberId: found.id }).where(eq(threads.id, thread.id));
      }
    }
  }

  // A teammate's WhatsApp thread may be filed under "contact"; link it by exact number.
  if (!member && thread.kind === "contact") {
    const phone = digits(thread.phone);
    if (phone) {
      const rows = await db.select().from(members).where(eq(members.active, true));
      const found = rows.find((m) => digits(m.phone) === phone) ?? null;
      if (found) {
        member = found;
        await db.update(threads).set({ memberId: found.id, kind: "member" }).where(eq(threads.id, thread.id));
      }
    }
  }

  const polished =
    body.polish === true
      ? await polishHumanMessage(s, text, {
          recipientName: thread.name || undefined,
          recipientRole: thread.kind === "member" ? "member" : thread.kind === "client" ? "client" : "contact",
        })
      : { text, changed: false, usedAI: false };

  const message = await sendTo(thread, polished.text, "manual", {
    originalDraft: polished.changed ? text : undefined,
    polished: polished.changed,
  });
  await db.update(threads).set({ needsAttention: false, unread: 0 }).where(eq(threads.id, thread.id));
  await logActivity("message", `You messaged ${thread.name || `+${thread.phone}`} from the dashboard`);

  return NextResponse.json({ message, polishedText: polished.text });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const thread = await loadThread(ctx);
  if (!thread) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { needsAttention?: unknown };
  if (typeof body.needsAttention !== "boolean") return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  const [updated] = await db
    .update(threads)
    .set({ needsAttention: body.needsAttention })
    .where(eq(threads.id, thread.id))
    .returning();
  return NextResponse.json({ thread: updated });
}

/**
 * Remove a conversation and its messages (wrong number, or a one-off contact).
 * Your own chat with Chitti cannot be removed, but `?clear=1` empties it.
 */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const thread = await loadThread(ctx);
  if (!thread) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (thread.kind === "owner") {
    if (req.nextUrl.searchParams.get("clear") !== "1") {
      return NextResponse.json({ error: "That conversation can't be deleted." }, { status: 400 });
    }
    await db.delete(messages).where(eq(messages.threadId, thread.id));
    await db
      .update(threads)
      .set({ lastPreview: "", unread: 0, needsAttention: false })
      .where(eq(threads.id, thread.id));
    return NextResponse.json({ ok: true, cleared: true });
  }
  await db.delete(threads).where(eq(threads.id, thread.id));
  await logActivity("message", `Deleted the conversation with ${thread.name || `+${thread.phone}`}`);
  return NextResponse.json({ ok: true });
}
