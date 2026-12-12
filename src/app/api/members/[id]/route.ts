import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { members, threads } from "@/db/schema";
import { isUniqueViolation, logActivity, phone2Conflict, phoneCrossConflict, samePhone, syncMemberThread, validateMember } from "@/lib/data";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function parseId(ctx: Ctx) {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await getSettings();
  const v = validateMember(body, true, s.timezone);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  if (v.data.phone && s.ownerPhone && samePhone(v.data.phone, s.ownerPhone)) {
    return NextResponse.json({ error: "That's your own number — use a team member's number." }, { status: 400 });
  }
  if (v.data.phone2 && s.ownerPhone && samePhone(v.data.phone2, s.ownerPhone)) {
    return NextResponse.json({ error: "That's your own number — use a team member's number." }, { status: 400 });
  }
  // The POST route refuses Chitti's own number for both fields; an edit must not sneak it in.
  if (v.data.phone && s.chittiNumber && samePhone(v.data.phone, s.chittiNumber)) {
    return NextResponse.json({ error: "That's Chitti's own WhatsApp number — use a team member's number." }, { status: 400 });
  }
  if (v.data.phone2 && s.chittiNumber && samePhone(v.data.phone2, s.chittiNumber)) {
    return NextResponse.json({ error: "That's Chitti's own WhatsApp number — use a team member's number." }, { status: 400 });
  }
  if (v.data.phone2 !== undefined) {
    const phone2Problem = await phone2Conflict(v.data.phone2, id);
    if (phone2Problem) return NextResponse.json({ error: phone2Problem }, { status: 400 });
  }
  if (v.data.phone !== undefined) {
    const phoneProblem = await phoneCrossConflict(v.data.phone, id);
    if (phoneProblem) return NextResponse.json({ error: phoneProblem }, { status: 400 });
  }
  if (!Object.keys(v.data).length) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  try {
    // The second number as it is *before* this edit: when it changes or is removed, the old
    // second number's conversation must be folded away with it, not left as a second profile.
    const [previous] = await db.select({ phone2: members.phone2 }).from(members).where(eq(members.id, id)).limit(1);
    const [member] = await db.update(members).set(v.data).where(eq(members.id, id)).returning();
    if (!member) return NextResponse.json({ error: "Not found" }, { status: 404 });
    // A changed number or name must move the conversation with it, or notes keep going to
    // the old phone while the dashboard shows the new one. The second number follows the
    // same rule — added, changed or removed, its conversation is moved or retired with it.
    if (v.data.phone !== undefined || v.data.name !== undefined || v.data.phone2 !== undefined) {
      await syncMemberThread(member, v.data.phone2 !== undefined ? previous?.phone2 ?? "" : "").catch((err) => {
        console.error("[chitti] could not resync a member thread:", err instanceof Error ? err.message : err);
      });
    }
    return NextResponse.json({ member });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json({ error: "This WhatsApp number is already on the team" }, { status: 409 });
    }
    throw err;
  }
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  // Keep the conversation and its messages — a removed teammate becomes a contact whose history
  // is still readable, instead of vanishing from the inbox.
  await db.update(threads).set({ kind: "contact", memberId: null }).where(eq(threads.memberId, id));
  const [removed] = await db.delete(members).where(eq(members.id, id)).returning();
  if (!removed) return NextResponse.json({ error: "That teammate no longer exists." }, { status: 404 });
  await logActivity("team", `${removed.name} was removed from the team`);
  return NextResponse.json({ ok: true });
}
