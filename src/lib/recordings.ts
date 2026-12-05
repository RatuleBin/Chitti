import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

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
 * Streams an upload straight to disk so a 300 MB screen recording never sits in
 * RAM, and enforces the size cap while the bytes arrive.
 */
export async function saveRecordingFromStream(opts: {
  name: string;
  durationSec: number;
  mime?: string;
  body: ReadableStream<Uint8Array> | null;
  maxBytes: number;
}): Promise<{ ok: true; recording: Recording } | { ok: false; status: number; error: string }> {
  await ensureDir();
  if (!opts.body) return { ok: false, status: 400, error: "The recording was empty." };

  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const name = opts.name.trim().slice(0, 120) || "Untitled recording";
  const file = `${id}.${extensionFor(opts.mime)}`;
  const target = fileFor(id, file);
  const temp = `${target}.part`;
  const limit = Math.round(opts.maxBytes / (1024 * 1024));

  const handle = await fs.open(temp, "w");
  let bytes = 0;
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

  await fs.rename(temp, target);
  const recording: Recording = {
    id,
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
  return { ok: true, recording };
}

export async function listRecordings(): Promise<Recording[]> {
  await ensureDir();
  const files = await fs.readdir(DIR);
  const out: Recording[] = [];
  for (const file of files) {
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

export async function readRecording(id: string): Promise<{ recording: Recording; file: Buffer } | null> {
  if (!safeId(id)) return null;
  try {
    const raw = await fs.readFile(metaFor(id), "utf8");
    const recording = JSON.parse(raw) as Recording;
    const file = await fs.readFile(fileFor(id, recording.file));
    return { recording, file };
  } catch {
    return null;
  }
}

export async function findByShareToken(token: string): Promise<{ recording: Recording; file: Buffer } | null> {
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
