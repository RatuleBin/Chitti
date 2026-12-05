import { NextResponse, type NextRequest } from "next/server";
import { findPortalMember } from "@/lib/portal";
import { extensionFor, mimeFor, readRecording, slugify } from "@/lib/recordings";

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

  const download = req.nextUrl.searchParams.get("download") === "1";
  const filename = `${slugify(found.recording.name)}.${extensionFor(found.recording.mime)}`;
  return new NextResponse(new Uint8Array(found.file), {
    headers: {
      "Content-Type": mimeFor(found.recording.mime),
      "Content-Length": String(found.file.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "Cache-Control": "private, max-age=600",
    },
  });
}
