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
};

const DIR = path.join(process.cwd(), "data", "recordings");

async function ensureDir() {
  await fs.mkdir(DIR, { recursive: true });
}

const safeId = (id: string) => /^[a-z0-9-]{6,64}$/i.test(id);
const safeToken = (token: string) => /^[A-Za-z0-9_-]{10,64}$/.test(token);
const fileFor = (id: string) => path.join(DIR, `${id}.webm`);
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

export async function saveRecording(opts: {
  name: string;
  durationSec: number;
  data: ArrayBuffer;
}): Promise<Recording> {
  await ensureDir();
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const name = opts.name.trim().slice(0, 120) || "Untitled recording";
  const buffer = Buffer.from(opts.data);

  await fs.writeFile(fileFor(id), buffer);
  const recording: Recording = {
    id,
    name,
    durationSec: Math.max(0, Math.round(opts.durationSec)),
    sizeBytes: buffer.byteLength,
    createdAt: new Date().toISOString(),
    // Every recording gets a private link straight away so sharing is one click.
    shareToken: newShareToken(),
    sharedAt: null,
    views: 0,
  };
  await writeMeta(recording);
  return recording;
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
    const [raw, file] = await Promise.all([fs.readFile(metaFor(id), "utf8"), fs.readFile(fileFor(id))]);
    return { recording: JSON.parse(raw) as Recording, file };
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

export async function deleteRecording(id: string): Promise<boolean> {
  if (!safeId(id)) return false;
  let removed = false;
  for (const target of [fileFor(id), metaFor(id)]) {
    try {
      await fs.unlink(target);
      removed = true;
    } catch {
      // already gone
    }
  }
  return removed;
}
