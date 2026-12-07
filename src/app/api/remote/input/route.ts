import { NextResponse, type NextRequest } from "next/server";
import { queueInput } from "@/lib/remote";

export const dynamic = "force-dynamic";

/** Mouse and keyboard events from the viewer, queued for the next frame round trip. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const token = typeof body.token === "string" ? body.token : "";
  const result = queueInput(token, body.events);
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: 404 });
  return NextResponse.json({ ok: true });
}
