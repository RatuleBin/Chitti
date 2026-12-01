import fs from "node:fs/promises";
import path from "node:path";

export type Recording = {
  id: string;
  name: string;
  durationSec: number;
  sizeBytes: number;
  createdAt: string;
};

const DIR = path.join(process.cwd(), "data", "recordings");

async function ensureDir() {
  await fs.mkdir(DIR, { recursive: true });
}

const safeId = (id: string) => /^[a-z0-9-]{6,64}$/i.test(id);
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
  };
  await fs.writeFile(metaFor(id), JSON.stringify(recording), "utf8");
  return recording;
}

export async function listRecordings(): Promise<Recording[]> {
  await ensureDir();
  const files = await fs.readdir(DIR);
  const metas = files.filter((f) => f.endsWith(".json"));
  const out: Recording[] = [];
  for (const file of metas) {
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
