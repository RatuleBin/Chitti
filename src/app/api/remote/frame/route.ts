import { NextResponse, type NextRequest } from "next/server";
import { pushFrame } from "@/lib/remote";

export const dynamic = "force-dynamic";

/**
 * The agent posts one JPEG per tick (body is the raw image) and gets the owner's input back in the
 * same round trip, so control feels immediate without a second long-lived connection.
 */
export async function POST(req: NextRequest) {
  const agentKey = req.headers.get("x-chitti-agent") ?? "";
  if (!agentKey) return NextResponse.json({ ok: false, error: "Missing agent key" }, { status: 400 });
  const w = Number(req.headers.get("x-chitti-width") ?? 0);
  const h = Number(req.headers.get("x-chitti-height") ?? 0);
  const buf = Buffer.from(await req.arrayBuffer());
  const result = pushFrame({ agentKey, jpeg: buf.toString("base64"), w, h });
  if (!result.ok) {
    return NextResponse.json({ ok: false, stop: true, error: result.error }, { status: result.status });
  }
  return NextResponse.json(result);
}
