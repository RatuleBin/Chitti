import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { members } from "@/db/schema";
import { clearAssistCode, normaliseAssistCode, sendAssistCode } from "@/lib/support";

export const dynamic = "force-dynamic";

/**
 * Relay a Windows Quick Assist code to a teammate.
 *
 * Quick Assist is built into Windows, so nothing is installed: the owner takes the six-digit code
 * Microsoft generates on their PC, and this hands the teammate the code plus the four clicks.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const memberId = Number(body.memberId);
  const code = normaliseAssistCode(typeof body.code === "string" ? body.code : "");
  if (!Number.isInteger(memberId) || memberId <= 0) {
    return NextResponse.json({ ok: false, error: "Pick a teammate first" }, { status: 400 });
  }
  if (!code) {
    return NextResponse.json(
      { ok: false, error: "Quick Assist codes are six digits — paste the one it shows on your PC" },
      { status: 400 },
    );
  }
  const [member] = await db.select().from(members).where(eq(members.id, memberId)).limit(1);
  if (!member) return NextResponse.json({ ok: false, error: "That teammate no longer exists" }, { status: 404 });
  if (!member.phone) {
    return NextResponse.json(
      { ok: false, error: `${member.name} has no phone number, so the code can't be sent` },
      { status: 400 },
    );
  }
  try {
    const result = await sendAssistCode({ member, code });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Couldn't send the code" },
      { status: 400 },
    );
  }
}

/** Forget the code — used when the owner closes the request or the session ends. */
export async function DELETE(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const memberId = Number(body.memberId);
  if (!Number.isInteger(memberId) || memberId <= 0) {
    return NextResponse.json({ ok: false, error: "Pick a teammate first" }, { status: 400 });
  }
  await clearAssistCode(memberId);
  return NextResponse.json({ ok: true });
}
