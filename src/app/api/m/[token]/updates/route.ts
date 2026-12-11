import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { checkins, updates, type UpdateStatus } from "@/db/schema";
import { findPortalMember } from "@/lib/portal";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";

const STATUSES: readonly string[] = ["On Track", "In Progress", "Blocked", "Completed"];

/**
 * A teammate's daily report, sent from their portal's Report tab — the same update the WhatsApp
 * check-in collects, so an answer here marks the day's check-in answered too and the owner's
 * "who has not updated" list stays honest. The token in the URL is the credential.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  await ensureDb();
  const { token } = await ctx.params;
  const member = await findPortalMember(token);
  if (!member) return NextResponse.json({ error: "This link is not active any more." }, { status: 404 });
  if (!rateLimit(`portal-updates:${member.id}`, 30, 60_000).ok) {
    return NextResponse.json({ error: "Too many saves — wait a minute and try again." }, { status: 429 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const status = typeof body.status === "string" ? body.status : "";
  if (!STATUSES.includes(status)) {
    return NextResponse.json(
      { error: "Pick one of the four statuses: On Track, In Progress, Blocked, Completed." },
      { status: 400 },
    );
  }
  const line = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 300) : "");
  const completed = line(body.completed);
  const inProgress = line(body.inProgress);
  const blockers = line(body.blockers);
  if (!completed && !inProgress) {
    return NextResponse.json(
      { error: "Add what you finished or what you are working on — one line is enough." },
      { status: 400 },
    );
  }

  const s = await getSettings();
  const today = zonedNow(s.timezone).date;
  const values = {
    status: status as UpdateStatus,
    completed: completed || "None",
    inProgress: inProgress || "None",
    blockers: blockers || "None",
    assessment: "Sent from the portal",
  };

  const [existing] = await db
    .select({ id: updates.id })
    .from(updates)
    .where(and(eq(updates.memberId, member.id), eq(updates.date, today)))
    .limit(1);
  if (existing) {
    // The member is editing their own report, so the three fields are replaced outright; a
    // WhatsApp answer that came in earlier keeps its words in rawMessage.
    await db.update(updates).set(values).where(eq(updates.id, existing.id));
  } else {
    await db.insert(updates).values({
      memberId: member.id,
      date: today,
      ...values,
      rawMessage: [
        completed && `Finished: ${completed}`,
        inProgress && `Working on: ${inProgress}`,
        blockers && `Held up: ${blockers}`,
      ]
        .filter(Boolean)
        .join("\n"),
    });
  }

  // Same as a WhatsApp reply: the day's check-in is answered, so nobody gets nudged twice.
  const [ck] = await db
    .select({ id: checkins.id })
    .from(checkins)
    .where(and(eq(checkins.memberId, member.id), eq(checkins.date, today)))
    .limit(1);
  if (ck) await db.update(checkins).set({ respondedAt: new Date(), status: "responded" }).where(eq(checkins.id, ck.id));

  return NextResponse.json({ ok: true });
}
