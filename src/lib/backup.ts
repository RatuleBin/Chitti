import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { db, ensureDb, SEQUENCE_SYNC_SQL } from "@/db";
import {
  activity,
  checkins,
  clients,
  deployTargets,
  deployments,
  followups,
  gmailProducts,
  kudos,
  members,
  messages,
  milestones,
  ownerNotes,
  memories,
  payments,
  projects,
  settings,
  tasks,
  taskAssignees,
  chatMessages,
  chatReactions,
  chatNotes,
  threads,
  updates,
} from "@/db/schema";
import { listRecordings } from "./recordings";

const gzipAsync = promisify(gzip);

export const BACKUP_DIR = path.join(process.cwd(), "data", "backups");
/** Keep a week of daily snapshots on the server; the browser download is the off-site copy. */
export const BACKUP_RETENTION = 7;
const AUTO_INTERVAL_MS = 20 * 60 * 60_000;
const NAME_RE = /^chitti-\d{4}-\d{2}-\d{2}-\d{4}\.json\.gz$/;

/** Parents before children, so an export can be replayed in order if it ever needs to be. */
const TABLES = {
  settings,
  members,
  clients,
  projects,
  milestones,
  threads,
  messages,
  checkins,
  updates,
  tasks,
  taskAssignees,
  chatMessages,
  chatReactions,
  chatNotes,
  payments,
  followups,
  kudos,
  activity,
  gmailProducts,
  deployTargets,
  deployments,
  ownerNotes,
  memories,
};

/**
 * Replays a snapshot into the workspace: every row lands by id — replacing what the same id
 * holds, inserting what is new — parents before children, in the order they were exported.
 * The serial sequences are moved past the restored ids, so the very next insert the app
 * makes cannot collide with a restored row. This is the path the recovery message promises:
 * a store that would not open parks itself, a backup brings the workspace back.
 */
export async function restoreWorkspaceExport(data: Record<string, unknown>): Promise<Record<string, number>> {
  await ensureDb();
  const tables = (data.tables ?? {}) as Record<string, unknown[]>;
  const restored: Record<string, number> = {};
  for (const [name, table] of Object.entries(TABLES)) {
    const rows = tables[name];
    if (!Array.isArray(rows) || rows.length === 0) continue;
    let n = 0;
    for (const raw of rows) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      if (!("id" in row)) continue;
      const { id, ...cols } = row;
      // The export carries timestamps as ISO strings; every `*At` column in the schema is a
      // timestamp, and drizzle wants a Date for those. Everything else (dates, text, numbers)
      // arrives in the shape its column already expects.
      for (const [key, value] of Object.entries(cols)) {
        if (/At$/.test(key) && typeof value === "string" && value) cols[key] = new Date(value);
      }
      // One insert shape for every table: the export carries the columns each row already has.
      const stmt = db.insert(table) as unknown as {
        values: (v: Record<string, unknown>) => {
          onConflictDoUpdate: (opts: { target: unknown; set: Record<string, unknown> }) => Promise<unknown>;
        };
      };
      await stmt.values({ id, ...cols }).onConflictDoUpdate({
        target: (table as { id: unknown }).id,
        set: cols,
      });
      n += 1;
    }
    if (n > 0) restored[name] = n;
  }
  await db.execute(SEQUENCE_SYNC_SQL);
  return restored;
}

export type BackupFile = { name: string; bytes: number; createdAt: string };

export type BackupState = {
  dir: string;
  retention: number;
  files: BackupFile[];
  totalBytes: number;
  latestAt: string | null;
};

/**
 * Everything the workspace knows, in one JSON document — the database tables plus the
 * recording library's metadata. Media files themselves stay on disk (they are already
 * covered by the recordings folder, and base64-ing hundreds of MB would not help anyone).
 */
export async function buildWorkspaceExport() {
  await ensureDb();
  const rows: Record<string, unknown[]> = {};
  for (const [name, table] of Object.entries(TABLES)) {
    rows[name] = (await db.select().from(table)) as unknown[];
  }
  const recordings = (await listRecordings().catch(() => [])).map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: r.createdAt,
    durationSec: r.durationSec,
    sizeBytes: r.sizeBytes,
    mime: r.mime ?? null,
    shareToken: r.shareToken ?? null,
    views: r.views ?? 0,
  }));

  return {
    app: "chitti",
    formatVersion: 1,
    generatedAt: new Date().toISOString(),
    counts: Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.length])),
    recordings,
    tables: rows,
  };
}

function stamp(date: Date) {
  return date.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
}

export async function listBackups(): Promise<BackupFile[]> {
  let names: string[] = [];
  try {
    names = await fs.readdir(BACKUP_DIR);
  } catch {
    return [];
  }
  const files: BackupFile[] = [];
  for (const name of names) {
    if (!NAME_RE.test(name)) continue;
    const stat = await fs.stat(path.join(BACKUP_DIR, name)).catch(() => null);
    if (!stat) continue;
    files.push({ name, bytes: stat.size, createdAt: stat.mtime.toISOString() });
  }
  return files.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getBackupState(): Promise<BackupState> {
  const files = await listBackups();
  return {
    dir: BACKUP_DIR,
    retention: BACKUP_RETENTION,
    files,
    totalBytes: files.reduce((sum, f) => sum + f.bytes, 0),
    latestAt: files[0]?.createdAt ?? null,
  };
}

/** Writes a gzipped snapshot to disk and prunes anything past the retention window. */
export async function createBackup(): Promise<BackupFile & { counts: Record<string, number> }> {
  const data = await buildWorkspaceExport();
  const gz = await gzipAsync(Buffer.from(JSON.stringify(data), "utf8"), { level: 9 });
  // Snapshots hold settings and integration keys, so keep them owner-only.
  await fs.mkdir(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const name = `chitti-${stamp(new Date())}.json.gz`;
  const target = path.join(BACKUP_DIR, name);
  await fs.writeFile(target, gz, { mode: 0o600 });

  const files = await listBackups();
  for (const old of files.slice(BACKUP_RETENTION)) {
    await fs.unlink(path.join(BACKUP_DIR, old.name)).catch(() => undefined);
  }

  return {
    name,
    bytes: gz.byteLength,
    createdAt: new Date().toISOString(),
    counts: data.counts,
  };
}

/** Guarded read of an existing snapshot so the download route can never walk the filesystem. */
export async function readBackupFile(name: string): Promise<Buffer | null> {
  if (!NAME_RE.test(name)) return null;
  try {
    return await fs.readFile(path.join(BACKUP_DIR, name));
  } catch {
    return null;
  }
}

/** Scheduler hook: one snapshot a day, only if the newest one is already a day old. */
export async function maybeAutoBackup(): Promise<string | null> {
  const files = await listBackups();
  const latest = files[0]?.createdAt ? new Date(files[0].createdAt).getTime() : 0;
  if (latest && Date.now() - latest < AUTO_INTERVAL_MS) return null;
  const made = await createBackup();
  return `snapshot ${made.name} (${Math.max(1, Math.round(made.bytes / 1024))} KB)`;
}
