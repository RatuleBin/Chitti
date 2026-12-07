import { NextResponse, type NextRequest } from "next/server";
import { pair } from "@/lib/remote";

export const dynamic = "force-dynamic";

/** The agent calls this with the six-digit code the operator read out. It gets a key in return. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const code = typeof body.code === "string" ? body.code : "";
  const machine = typeof body.machine === "string" ? body.machine : "";
  const os = typeof body.os === "string" ? body.os : "";
  const result = pair({ code, machine, os });
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  return NextResponse.json(result);
}
