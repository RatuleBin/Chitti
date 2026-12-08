import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import { validateMember } from "@/lib/data";
import { findPortalMember } from "@/lib/portal";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * A teammate's own profile, from their portal link. The portal token is the credential, so this
 * is the only field they may change about themselves here: their photo.
 */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  await ensureDb();
  const { token } = await ctx.params;
  const member = await findPortalMember(token);
  if (!member) return NextResponse.json({ error: "This link is not active any more." }, { status: 404 });
  if (!rateLimit(`portal-profile:${member.id}`, 30, 60_000).ok) {
    return NextResponse.json({ error: "Too many changes — wait a minute and try again." }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateMember({ avatar: body.avatar }, true);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });

  const [updated] = await db
    .update(members)
    .set({ avatar: v.data.avatar ?? "" })
    .where(eq(members.id, member.id))
    .returning({ avatar: members.avatar });
  return NextResponse.json({ ok: true, avatar: updated?.avatar ?? "" });
}
