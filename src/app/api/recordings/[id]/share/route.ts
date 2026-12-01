import { NextResponse, type NextRequest } from "next/server";
import { setSharing } from "@/lib/recordings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { enabled?: boolean };
  const enabled = body.enabled !== false;
  const recording = await setSharing(id, enabled);
  if (!recording) return NextResponse.json({ error: "Recording not found." }, { status: 404 });
  return NextResponse.json({ recording });
}
