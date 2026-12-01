import { NextResponse, type NextRequest } from "next/server";
import { listRecordings, saveRecording } from "@/lib/recordings";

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

  let data: ArrayBuffer;
  try {
    data = await req.arrayBuffer();
  } catch {
    return NextResponse.json({ error: "Could not read the recording upload." }, { status: 400 });
  }
  if (!data.byteLength) return NextResponse.json({ error: "The recording was empty." }, { status: 400 });
  if (data.byteLength > MAX_BYTES) {
    return NextResponse.json({ error: "That recording is too large (max 400 MB)." }, { status: 413 });
  }

  const recording = await saveRecording({
    name,
    durationSec: Number.isFinite(duration) ? duration : 0,
    data,
    mime,
  });
  return NextResponse.json({ recording }, { status: 201 });
}
