import { NextResponse, type NextRequest } from "next/server";
import { endSession } from "@/lib/remote";

export const dynamic = "force-dynamic";

/** Either side can hang up. The token dies with the session. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const token = typeof body.token === "string" ? body.token : "";
  const ok = token ? endSession(token) : false;
  return NextResponse.json({ ok });
}
