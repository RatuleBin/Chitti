import { NextResponse, type NextRequest } from "next/server";
import { loadSupportView, markSupportOpened, submitSupportCode } from "@/lib/support";

export const dynamic = "force-dynamic";

/**
 * Public half of remote support: the token in the URL is the credential, exactly like a
 * teammate's portal link. It can only read the request and leave the RustDesk code.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await loadSupportView(token);
  if (!view) return NextResponse.json({ ok: false, error: "This link is not active" }, { status: 404 });
  if (view.status === "pending") await markSupportOpened(token);
  return NextResponse.json({ ok: true, view: { ...view, status: (await loadSupportView(token))?.status ?? view.status } });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await submitSupportCode(token, {
    id: typeof body.id === "string" ? body.id : "",
    password: typeof body.password === "string" ? body.password : "",
    permanent: body.permanent === true,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
