import { asc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { members, messages, threads } from "@/db/schema";
import { runAiMemberBrain } from "@/lib/ai-team";
import { digits, logActivity, sendTo } from "@/lib/data";
import { polishHumanMessage } from "@/lib/humanize";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Answer inside the proxy window; a slow brain keeps running and still lands its reply. */
const REPLY_BUDGET_MS = 40_000;

function raceWithDeadline<T>(work: Promise<T>, ms: number): Promise<{ done: true; value: T } | { done: false }> {
  return Promise.race([
    work.then((value) => ({ done: true as const, value })),
    new Promise<{ done: false }>((resolve) => setTimeout(() => resolve({ done: false }), ms)),
  ]);
}

function shortReason(message: string): string {
  if (message.includes("401")) return "key rejected";
  if (message.includes("402")) return "no AI credit";
  if (message.includes("429")) return "rate limited";
  if (/timeout|abort/i.test(message)) return "provider timeout";
  if (/not configured/i.test(message)) return "no AI key";
  if (/fetch failed|ENOTFOUND|ECONN|network/i.test(message)) return "provider unreachable";
  return message.slice(0, 60);
}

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
  const rows = await db.select().from(messages).where(eq(messages.threadId, thread.id)).orderBy(asc(messages.id)).limit(300);
  return NextResponse.json({ thread: { ...thread, unread: 0 }, messages: rows });
}

/** Send a message from the dashboard (grammar-polished for external human/client WhatsApp, direct natural 1-on-1 for AI colleagues). */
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
  // phone numbers). Without this the founder messages an AI teammate and no brain runs.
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

  // When talking directly to an AI teammate, preserve the founder's exact natural message instead of wrapping it in third-person relay text
  const shouldPolish = body.polish !== false && !member?.isAi;
  const polished = shouldPolish
    ? await polishHumanMessage(s, text, {
        recipientName: thread.name || undefined,
        recipientRole: thread.kind === "member" ? "member" : thread.kind === "client" ? "client" : "contact",
      })
    : { text, changed: false, usedAI: false };

  const message = await sendTo(thread, polished.text, "manual", {
    originalDraft: polished.changed ? text : undefined,
    polished: polished.changed,
    usedAI: polished.usedAI,
  });
  await db.update(threads).set({ needsAttention: false, unread: 0 }).where(eq(threads.id, thread.id));
  await logActivity("message", `You messaged ${thread.name || `+${thread.phone}`} from the dashboard`);

  let aiWork: { reply: string; deliverable?: string; actionsTaken: unknown[]; usedAI: boolean } | null = null;
  let aiError: string | null = null;
  let pending = false;
  if (member?.isAi) {
    try {
      const brain = runAiMemberBrain({ s, member, trigger: "message", promptText: text, threadId: thread.id });
      brain.catch((err) => console.warn(`[chitti] background reply failed for ${member.name}:`, err));
      const raced = await raceWithDeadline(brain, REPLY_BUDGET_MS);
      if (!raced.done) {
        // Still thinking: the inbox keeps polling and renders the reply when it lands.
        pending = true;
      } else {
        const res = raced.value;
        aiWork = { reply: res.reply, deliverable: res.deliverable, actionsTaken: res.actionsTaken, usedAI: res.usedAI };
        // Live AI unavailable (401, no credit, timeout): the teammate still answered,
        // but say why so silence never looks like a bug.
        if (!res.usedAI && res.aiFailure) aiError = `offline reply (${shortReason(res.aiFailure)})`;
      }
    } catch (err) {
      // Never fail the request after the founder's message is already stored —
      // the inbox keeps polling and the teammate thread stays consistent.
      aiError = err instanceof Error ? err.message : "The teammate could not reply";
      console.warn(`[chitti] reply failed for ${member.name}:`, err);
    }
  }

  return NextResponse.json(
    {
      message,
      polishedText: polished.text,
      aiWork,
      aiError,
      pending,
      aiMode: member?.isAi ? (pending ? "thinking" : aiWork?.usedAI ? "ai" : "offline") : null,
    },
    { status: pending ? 202 : 200 },
  );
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
