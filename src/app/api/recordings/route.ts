import { NextResponse, type NextRequest } from "next/server";
import { listRecordings, writeRecordingPart } from "@/lib/recordings";

export const dynamic = "force-dynamic";

const MAX_BYTES = 400 * 1024 * 1024;

export async function GET() {
  const recordings = await listRecordings();
  return NextResponse.json({
    recordings,
    totalBytes: recordings.reduce((n, r) => n + r.sizeBytes, 0),
  });
}

/** Titles arrive percent-encoded: an HTTP header value can only hold Latin-1, so a Bengali title would otherwise make the browser refuse the request. */
function decodeTitle(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function POST(req: NextRequest) {
  const name = decodeTitle(req.headers.get("x-recording-name") || "") || "Untitled recording";
  const duration = Number(req.headers.get("x-recording-duration") || 0);
  const mime = req.headers.get("x-recording-mime") || "";

  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_BYTES) {
    return NextResponse.json({ error: "That recording is too large (max 400 MB)." }, { status: 413 });
  }

  // The recorder sends a long clip as several parts (see writeRecordingPart). Every part carries
  // the same upload id so they land in one file; a single-part upload may arrive without one.
  const parts = Math.floor(Number(req.headers.get("x-recording-parts") || 1)) || 1;
  const part = Math.floor(Number(req.headers.get("x-recording-part") || 0)) || 0;
  const uploadId = req.headers.get("x-recording-upload-id") || "";
  if (parts > 1 && !uploadId) {
    return NextResponse.json({ error: "That upload has no id — save the recording again." }, { status: 400 });
  }
  const saved = await writeRecordingPart({
    name,
    durationSec: Number.isFinite(duration) ? duration : 0,
    mime,
    body: req.body,
    maxBytes: MAX_BYTES,
    uploadId: uploadId || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    part,
    parts,
  });
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.status });
  if (saved.recording) return NextResponse.json({ recording: saved.recording }, { status: 201 });
  return NextResponse.json({ received: saved.received });
}
