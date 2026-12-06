import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import { createCallInvite } from "@/lib/callInvite";
import { publicBaseUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

/** Owner asks a teammate to join a call: creates the room link and sends it on WhatsApp. */
export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const memberId = Number(body.memberId);
  if (!Number.isInteger(memberId) || memberId <= 0) {
    return NextResponse.json({ ok: false, error: "Pick a teammate first" }, { status: 400 });
  }
  const [member] = await db.select().from(members).where(eq(members.id, memberId)).limit(1);
  if (!member) return NextResponse.json({ ok: false, error: "That teammate no longer exists" }, { status: 404 });
  if (!member.phone) {
    return NextResponse.json({ ok: false, error: `${member.name} has no phone number to message` }, { status: 400 });
  }
  const result = await createCallInvite({
    member,
    baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : publicBaseUrl(req.headers),
  });
  return NextResponse.json({ ok: true, ...result });
}
