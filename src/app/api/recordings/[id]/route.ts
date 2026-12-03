import { NextResponse, type NextRequest } from "next/server";
import { deleteRecording, extensionFor, mimeFor, readRecording, renameRecording, slugify } from "@/lib/recordings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const found = await readRecording(id);
  if (!found) return NextResponse.json({ error: "Recording not found." }, { status: 404 });

  const download = req.nextUrl.searchParams.get("download") === "1";
  const filename = `${slugify(found.recording.name)}.${extensionFor(found.recording.mime)}`;
  return new NextResponse(new Uint8Array(found.file), {
    headers: {
      "Content-Type": mimeFor(found.recording.mime),
      "Content-Length": String(found.file.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { name?: string };
  const name = (body.name ?? "").trim();
  if (!name) return NextResponse.json({ error: "Give the recording a name." }, { status: 400 });
  const updated = await renameRecording(id, name);
  if (!updated) return NextResponse.json({ error: "Recording not found." }, { status: 404 });
  return NextResponse.json({ recording: updated });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const removed = await deleteRecording(id);
  if (!removed) return NextResponse.json({ error: "Recording not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
