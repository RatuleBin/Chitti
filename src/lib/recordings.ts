import crypto from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse, type NextRequest } from "next/server";

export type Recording = {
  id: string;
  name: string;
  durationSec: number;
  sizeBytes: number;
  createdAt: string;
  shareToken?: string | null;
  sharedAt?: string | null;
  views?: number;
  /** Whatever MediaRecorder produced — Chrome/Firefox give webm, Safari gives mp4. */
  mime?: string;
  file?: string;
  /** Set when the recording belongs to one teammate (their portal lists only these). */
  memberId?: number | null;
};

const DIR = path.join(process.cwd(), "data", "recordings");

/** Where recording media + sidecar JSON live — also used by the cache cleaner. */
export const RECORDINGS_DIR = DIR;

async function ensureDir() {
  await fs.mkdir(DIR, { recursive: true });
}

const safeId = (id: string) => /^[a-z0-9-]{6,64}$/i.test(id);

export const extensionFor = (mime: string | undefined) => (mime && mime.includes("mp4") ? "mp4" : "webm");
export const mimeFor = (mime: string | undefined) => (mime && mime.includes("mp4") ? "video/mp4" : "video/webm");
const safeToken = (token: string) => /^[A-Za-z0-9_-]{10,64}$/.test(token);
const fileFor = (id: string, file?: string) => path.join(DIR, file && /^[a-z0-9-]+\.(webm|mp4)$/i.test(file) ? file : `${id}.webm`);
const metaFor = (id: string) => path.join(DIR, `${id}.json`);

export function slugify(value: string) {
  const clean = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return clean || "recording";
}

export function newShareToken() {
  return crypto.randomBytes(12).toString("base64url");
}

async function writeMeta(recording: Recording) {
  await fs.writeFile(metaFor(recording.id), JSON.stringify(recording), "utf8");
}

/**
 * Writes one part of an upload to `<file>.part`: the first part creates the file, later parts
 * append to it, and the last part turns it into a recording. Parts are how the recorder sends a
 * long clip — one request per 12 MB or so — because a single multi-hundred-megabyte request is
 * refused by proxies in front of the app (Nginx's default is 1 MB, Cloudflare's 100 MB) before it
 * ever reaches this code. The size cap applies to the whole upload, not to each part.
 */
export async function writeRecordingPart(opts: {
  name: string;
  durationSec: number;
  mime?: string;
  body: ReadableStream<Uint8Array> | null;
  maxBytes: number;
  uploadId: string;
  /** Zero-based index of this part and how many there are in total. */
  part: number;
  parts: number;
}): Promise<{ ok: true; recording: Recording | null; received: number } | { ok: false; status: number; error: string }> {
  await ensureDir();
  const { part, parts, uploadId } = opts;
  if (!opts.body) return { ok: false, status: 400, error: "The recording was empty." };
  if (!safeId(uploadId)) return { ok: false, status: 400, error: "That upload has no valid id — try saving again." };
  if (!Number.isInteger(parts) || parts < 1 || parts > 400 || !Number.isInteger(part) || part < 0 || part >= parts) {
    return { ok: false, status: 400, error: "That upload part is out of range — try saving again." };
  }
  const name = opts.name.trim().slice(0, 120) || "Untitled recording";
  const file = `${uploadId}.${extensionFor(opts.mime)}`;
  const target = fileFor(uploadId, file);
  const temp = `${target}.part`;
  const limit = Math.round(opts.maxBytes / (1024 * 1024));

  // Later parts continue the file the first part started; if it is gone (an abandoned upload that
  // was cleaned up, or a server restart) the client has to start over instead of writing a hole.
  const already = part === 0 ? 0 : await fs.stat(temp).then((st) => st.size, () => -1);
  if (already < 0) return { ok: false, status: 409, error: "The upload had to start over — save the recording again." };

  const handle = await fs.open(temp, part === 0 ? "w" : "a");
  let bytes = already;
  try {
    const reader = opts.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      bytes += value.byteLength;
      if (bytes > opts.maxBytes) {
        await reader.cancel().catch(() => undefined);
        await handle.close().catch(() => undefined);
        await fs.unlink(temp).catch(() => undefined);
        return { ok: false, status: 413, error: `That recording is too large (max ${limit} MB).` };
      }
      let offset = 0;
      while (offset < value.byteLength) {
        const { bytesWritten } = await handle.write(value, offset, value.byteLength - offset);
        if (!bytesWritten) throw new Error("Could not write the upload");
        offset += bytesWritten;
      }
    }
  } catch {
    await handle.close().catch(() => undefined);
    await fs.unlink(temp).catch(() => undefined);
    return { ok: false, status: 400, error: "Could not save the recording upload." };
  }
  await handle.close().catch(() => undefined);

  if (bytes === 0) {
    await fs.unlink(temp).catch(() => undefined);
    return { ok: false, status: 400, error: "The recording was empty." };
  }
  if (part < parts - 1) return { ok: true, recording: null, received: bytes };

  await fs.rename(temp, target);
  const recording: Recording = {
    id: uploadId,
    name,
    durationSec: Math.max(0, Math.round(opts.durationSec)),
    sizeBytes: bytes,
    createdAt: new Date().toISOString(),
    mime: mimeFor(opts.mime),
    file,
    // Every recording gets a private link straight away so sharing is one click.
    shareToken: newShareToken(),
    sharedAt: null,
    views: 0,
  };
  await writeMeta(recording);
  return { ok: true, recording, received: bytes };
}

export async function listRecordings(): Promise<Recording[]> {
  await ensureDir();
  const files = await fs.readdir(DIR);
  const out: Recording[] = [];
  const now = Date.now();
  for (const file of files) {
    // An upload that was abandoned half-way (closed tab, lost connection) leaves its .part file
    // behind; nothing will continue it after two hours, so the disk space goes back.
    if (file.endsWith(".part")) {
      const stale = await fs.stat(path.join(DIR, file)).then((st) => now - st.mtimeMs > 2 * 60 * 60 * 1000, () => true);
      if (stale) await fs.unlink(path.join(DIR, file)).catch(() => undefined);
      continue;
    }
    if (!file.endsWith(".json")) continue;
    try {
      const raw = await fs.readFile(path.join(DIR, file), "utf8");
      const parsed = JSON.parse(raw) as Recording;
      if (parsed?.id && safeId(parsed.id)) out.push(parsed);
    } catch {
      // ignore a broken sidecar
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The recording's metadata only — renaming or sharing never needs the (large) clip in memory. */
export async function readRecording(id: string): Promise<{ recording: Recording } | null> {
  if (!safeId(id)) return null;
  try {
    const raw = await fs.readFile(metaFor(id), "utf8");
    const recording = JSON.parse(raw) as Recording;
    if (!recording?.id) return null;
    return { recording };
  } catch {
    return null;
  }
}

/**
 * A saved recording as a stream for playback or download: the file is read from disk in chunks
 * on the way out, so a long recording costs no more memory than a short one.
 */
export async function openRecording(id: string): Promise<{ recording: Recording; path: string; size: number } | null> {
  const found = await readRecording(id);
  if (!found) return null;
  const target = fileFor(id, found.recording.file);
  try {
    const { size } = await fs.stat(target);
    return { recording: found.recording, path: target, size };
  } catch {
    return null;
  }
}

/**
 * Plays or downloads a recording straight from disk. Browsers ask for video with a `Range` header
 * so the clip can be scrubbed without downloading all of it; those get `206 Partial Content` with
 * exactly the bytes asked for. A plain GET streams the whole file.
 */
export function recordingResponse(
  req: NextRequest,
  opened: { recording: Recording; path: string; size: number },
  opts: { download: boolean; cacheControl: string },
): NextResponse {
  const { recording, path, size } = opened;
  const filename = `${slugify(recording.name)}.${extensionFor(recording.mime)}`;
  const headers: Record<string, string> = {
    "Content-Type": mimeFor(recording.mime),
    "Content-Disposition": `${opts.download ? "attachment" : "inline"}; filename="${filename}"`,
    "Cache-Control": opts.cacheControl,
    "Accept-Ranges": "bytes",
  };
  const range = req.headers.get("range");
  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (match && (match[1] !== "" || match[2] !== "")) {
    // "bytes=500-" is from 500 to the end; "bytes=-500" is the last 500 bytes.
    const start = match[1] === "" ? Math.max(0, size - Number(match[2])) : Number(match[1]);
    const end = match[1] === "" || match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
    if (!Number.isFinite(start) || start >= size || start > end) {
      return new NextResponse(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    }
    return new NextResponse(Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream, {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new NextResponse(Readable.toWeb(createReadStream(path)) as ReadableStream, {
    headers: { ...headers, "Content-Length": String(size) },
  });
}

export async function findByShareToken(token: string): Promise<{ recording: Recording } | null> {
  if (!safeToken(token)) return null;
  const all = await listRecordings();
  const match = all.find((r) => r.shareToken && r.shareToken === token);
  if (!match) return null;
  return readRecording(match.id);
}

/** Turn the public link on (new token) or off, without touching the file. */
export async function setSharing(id: string, enabled: boolean): Promise<Recording | null> {
  const found = await readRecording(id);
  if (!found) return null;
  const next: Recording = {
    ...found.recording,
    shareToken: enabled ? found.recording.shareToken || newShareToken() : null,
    sharedAt: enabled ? new Date().toISOString() : null,
  };
  await writeMeta(next);
  return next;
}

export async function recordView(id: string) {
  const found = await readRecording(id);
  if (!found) return;
  await writeMeta({ ...found.recording, views: (found.recording.views ?? 0) + 1 });
}

export async function renameRecording(id: string, name: string): Promise<Recording | null> {
  const found = await readRecording(id);
  if (!found) return null;
  const next: Recording = { ...found.recording, name: name.trim().slice(0, 120) || found.recording.name };
  await writeMeta(next);
  return next;
}

/** Assign a recording to a teammate, or clear it with null. */
export async function setRecordingMember(id: string, memberId: number | null): Promise<Recording | null> {
  const found = await readRecording(id);
  if (!found) return null;
  const next: Recording = { ...found.recording, memberId };
  await writeMeta(next);
  return next;
}

export async function deleteRecording(id: string): Promise<boolean> {
  if (!safeId(id)) return false;
  let removed = false;
  const found = await readRecording(id).catch(() => null);
  const targets = [fileFor(id, found?.recording.file), fileFor(id, `${id}.mp4`), metaFor(id)];
  for (const target of targets) {
    try {
      await fs.unlink(target);
      removed = true;
    } catch {
      // already gone
    }
  }
  return removed;
}
