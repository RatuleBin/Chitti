import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { members } from "@/db/schema";
import { eq } from "drizzle-orm";
import { publicBaseUrl } from "@/lib/url";
import { createSupportRequest, listSupportRequests, supportStatusLabel } from "@/lib/support";

export const dynamic = "force-dynamic";

/** Owner-side list of remote-support requests. */
export async function GET() {
  const rows = await listSupportRequests();
  return NextResponse.json({
    sessions: rows.map((r) => ({ ...r, statusLabel: supportStatusLabel(r.status) })),
  });
}

/** Owner asks a teammate for their PC: creates the request and sends the WhatsApp link. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const memberId = Number(body.memberId);
  if (!Number.isInteger(memberId) || memberId <= 0) {
    return NextResponse.json({ ok: false, error: "Pick a teammate first" }, { status: 400 });
  }
  const [member] = await db.select().from(members).where(eq(members.id, memberId)).limit(1);
  if (!member) return NextResponse.json({ ok: false, error: "That teammate no longer exists" }, { status: 404 });
  if (!member.phone) {
    return NextResponse.json(
      { ok: false, error: `${member.name} has no phone number, so the link can't be sent` },
      { status: 400 },
    );
  }

  const result = await createSupportRequest({
    member,
    note: typeof body.note === "string" ? body.note : "",
    baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : publicBaseUrl(req.headers),
  });
  return NextResponse.json({ ok: true, ...result, session: { ...result.session, url: result.url } });
}
