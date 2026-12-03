import { NextResponse, type NextRequest } from "next/server";
import { listRecordings, saveRecordingFromStream } from "@/lib/recordings";

export const dynamic = "force-dynamic";

const MAX_BYTES = 400 * 1024 * 1024;

export async function GET() {
  const recordings = await listRecordings();
  return NextResponse.json({
    recordings,
    totalBytes: recordings.reduce((n, r) => n + r.sizeBytes, 0),
  });
}

export async function POST(req: NextRequest) {
  const name = req.headers.get("x-recording-name") || "Untitled recording";
  const duration = Number(req.headers.get("x-recording-duration") || 0);
  const mime = req.headers.get("x-recording-mime") || "";

  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_BYTES) {
    return NextResponse.json({ error: "That recording is too large (max 400 MB)." }, { status: 413 });
  }

  const saved = await saveRecordingFromStream({
    name,
    durationSec: Number.isFinite(duration) ? duration : 0,
    mime,
    body: req.body,
    maxBytes: MAX_BYTES,
  });
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.status });
  return NextResponse.json({ recording: saved.recording }, { status: 201 });
}
