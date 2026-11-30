import { and, asc, desc, eq, ne } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { meetings, members, messages, tasks, threads } from "@/db/schema";
import { runAiMemberBrain } from "@/lib/ai-team";
import { firstName, logActivity, memberThread, preview } from "@/lib/data";
import { sanitizeHumanText } from "@/lib/humanize";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function getMember(ctx: Ctx) {
  await ensureDb();
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const [member] = await db.select().from(members).where(eq(members.id, id)).limit(1);
  return member ?? null;
}

/**
 * Load initial state for a Live Video Call & Work Session with an AI team member.
 */
export async function GET(_req: NextRequest, ctx: Ctx) {
  const member = await getMember(ctx);
  if (!member) return NextResponse.json({ error: "Team member not found" }, { status: 404 });

  const s = await getSettings();
  const thread = await memberThread(member);
  const [openTasks, recentMsgs] = await Promise.all([
    db
      .select()
      .from(tasks)
      .where(and(eq(tasks.assigneeId, member.id), ne(tasks.status, "done")))
      .orderBy(asc(tasks.dueDate), desc(tasks.id))
      .limit(8),
    db
      .select()
      .from(messages)
      .where(eq(messages.threadId, thread.id))
      .orderBy(desc(messages.id))
      .limit(16),
  ]);

  const topTask = openTasks[0]?.title;
  const greeting = sanitizeHumanText(
    topTask
      ? `Hello ${s.ownerName || "Chitti"}, ${firstName(member.name)} here from ${member.department}. Good to see you on video. I am currently working on "${topTask}". How would you like to collaborate today?`
      : `Hello ${s.ownerName || "Chitti"}, ${firstName(member.name)} here from ${member.department}. Good to see you on video. Tell me what we are building or planning today and I will get right on it.`,
  );

  return NextResponse.json({
    member,
    threadId: thread.id,
    ownerName: s.ownerName || "Chitti",
    companyName: s.companyName || "RansTech Digital",
    greeting,
    openTasks,
    recentMessages: recentMsgs.reverse(),
  });
}

/**
 * Handle live speech / message turns during a Video Call, or save a call recap when ending.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const member = await getMember(ctx);
  if (!member) return NextResponse.json({ error: "Team member not found" }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    text?: string;
    transcript?: Array<{ role: "user" | "assistant"; content: string }>;
    durationSec?: number;
  };

  const s = await getSettings();
  const thread = await memberThread(member);

  // Save a clean call recap when the founder ends a meaningful video session
  if (body.action === "end_call") {
    const turns = Array.isArray(body.transcript) ? body.transcript : [];
    if (turns.length >= 2) {
      const today = zonedNow(s.timezone).date;
      const mins = Math.max(1, Math.round((body.durationSec || 60) / 60));
      const rawTranscript = turns
        .map((t) => `${t.role === "user" ? s.ownerName || "Founder" : member.name}: ${t.content}`)
        .join("\n");
      const lastAssistant = [...turns].reverse().find((t) => t.role === "assistant")?.content || "";

      const [savedMeeting] = await db
        .insert(meetings)
        .values({
          title: `Video Call with ${member.name} (${member.department})`,
          date: today,
          rawNotes: rawTranscript.slice(0, 8000),
          summary: sanitizeHumanText(
            `${mins} min live video call between ${s.ownerName || "Chitti"} and ${member.name}. Latest outcome: ${lastAssistant.slice(0, 260)}`,
          ),
          decisions: [],
          actionItems: [],
          sharedWithTeam: false,
        })
        .returning();

      await logActivity("meeting", `Completed ${mins}m video call with ${member.name}`);
      return NextResponse.json({ ok: true, meetingId: savedMeeting?.id });
    }
    return NextResponse.json({ ok: true });
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return NextResponse.json({ error: "Say or type something first" }, { status: 400 });

  // Store founder's message in the member thread so chat + video history stay unified
  await db.insert(messages).values({
    threadId: thread.id,
    direction: "out",
    kind: "manual",
    content: text,
    delivery: "ai_brain",
    meta: { type: "video_call_user" },
  });

  await db
    .update(threads)
    .set({ lastMessageAt: new Date(), lastPreview: preview(text), unread: 0, needsAttention: false })
    .where(eq(threads.id, thread.id));

  const result = await runAiMemberBrain({
    s,
    member,
    trigger: "video_call",
    promptText: text,
    callTranscript: Array.isArray(body.transcript) ? body.transcript : undefined,
  });

  return NextResponse.json({
    reply: result.reply,
    deliverable: result.deliverable ?? null,
    actionsTaken: result.actionsTaken,
    openTasks: result.openTasks,
    usedAI: result.usedAI,
  });
}
