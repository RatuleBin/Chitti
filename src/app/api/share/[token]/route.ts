import { NextResponse, type NextRequest } from "next/server";
import { extensionFor, findByShareToken, mimeFor, recordView, slugify } from "@/lib/recordings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };

/** Public stream for a shared recording — no login, only the unguessable token. */
export async function GET(req: NextRequest, ctx: Ctx) {
  const { token } = await ctx.params;
  const found = await findByShareToken(token);
  if (!found) return NextResponse.json({ error: "This recording link is no longer available." }, { status: 404 });

  const download = req.nextUrl.searchParams.get("download") === "1";
  if (!download) void recordView(found.recording.id).catch(() => undefined);

  return new NextResponse(new Uint8Array(found.file), {
    headers: {
      "Content-Type": mimeFor(found.recording.mime),
      "Content-Length": String(found.file.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${slugify(found.recording.name)}.${extensionFor(found.recording.mime)}"`,
      "Cache-Control": "private, max-age=300",
      "Accept-Ranges": "none",
    },
  });
}
