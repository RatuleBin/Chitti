import { NextResponse, type NextRequest } from "next/server";
import { endSupportRequest, loadSupportView, markSupportOpened } from "@/lib/support";

export const dynamic = "force-dynamic";

/**
 * Public half of remote support: the token in the URL is the credential, exactly like a
 * teammate's portal link. It can read the state of the request and stop it — nothing else.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const first = await loadSupportView(token);
  if (!first) return NextResponse.json({ ok: false, error: "This link is not active" }, { status: 404 });
  if (first.status === "pending") await markSupportOpened(token);
  const view = (await loadSupportView(token)) ?? first;
  return NextResponse.json({ ok: true, view });
}

/** The teammate can stop sharing at any moment, from the page they already have open. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await loadSupportView(token);
  if (!row) return NextResponse.json({ ok: false, error: "This link is not active" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { stop?: boolean };
  if (body.stop !== true) return NextResponse.json({ ok: false, error: "Nothing to do" }, { status: 400 });
  await endSupportRequest(token);
  return NextResponse.json({ ok: true });
}
