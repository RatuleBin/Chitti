import { NextResponse, type NextRequest } from "next/server";
import { findPortalMember } from "@/lib/portal";
import { openRecording, readRecording, recordingResponse } from "@/lib/recordings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string; id: string }> };

/**
 * Plays one recording for the teammate it was assigned to. The portal token is
 * the credential; anything belonging to someone else is simply not found.
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  const { token, id } = await ctx.params;
  const member = await findPortalMember(token);
  if (!member) return NextResponse.json({ error: "Link not active." }, { status: 404 });

  const found = await readRecording(id);
  if (!found || found.recording.memberId !== member.id) {
    return NextResponse.json({ error: "Recording not found." }, { status: 404 });
  }
  const opened = await openRecording(id);
  if (!opened) return NextResponse.json({ error: "Recording not found." }, { status: 404 });

  return recordingResponse(req, opened, {
    download: req.nextUrl.searchParams.get("download") === "1",
    cacheControl: "private, max-age=600",
  });
}
