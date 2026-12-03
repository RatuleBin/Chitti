import fs from "node:fs/promises";
import path from "node:path";
import { and, eq, lt, ne, sql } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { deployments, jobRuns, settings } from "@/db/schema";
import { RECORDINGS_DIR } from "./recordings";

const MEDIA_RE = /\.(webm|mp4)$/i;
/** A half-written upload older than an hour is a dead request, never a live one. */
const UPLOAD_TTL_MS = 60 * 60_000;
/** A file with no sidecar may just be mid-write, so only call it orphaned after a day. */
const ORPHAN_TTL_MS = 24 * 60 * 60_000;
/** Job bookkeeping rows are pure dedupe keys — they only matter for the current week. */
const JOB_RUN_TTL_DAYS = 7;
/** How long we keep the big `logs` blob on deploy runs. The run row itself stays forever. */
export const DEFAULT_KEEP_DAYS = 30;
export const KEEP_DAY_CHOICES = [7, 14, 30, 60, 90];
/** The scheduler wakes every minute; a daily pass is plenty for cache housekeeping. */
const AUTO_INTERVAL_MS = 20 * 60 * 60_000;

export type CacheStats = {
  recordings: { files: number; bytes: number };
  junk: { files: number; bytes: number; readyFiles: number; readyBytes: number };
  deployLogs: { runs: number; bytes: number; trimmableBytes: number };
  jobRuns: number;
  databaseBytes: number | null;
  autoClean: boolean;
  keepDays: number;
  lastRunAt: string | null;
  lastReport: string;
};

export type CacheRunResult = {
  at: string;
  freedBytes: number;
  filesDeleted: number;
  logsTrimmed: number;
  logsFreedBytes: number;
  jobRunsDeleted: number;
  summary: string;
};

type Junk = { name: string; bytes: number; mtimeMs: number; kind: "upload" | "orphan-media" | "orphan-meta" };

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** Files in the recordings folder that no recording points at (plus interrupted uploads). */
async function scanRecordings() {
  let names: string[] = [];
  try {
    names = await fs.readdir(RECORDINGS_DIR);
  } catch {
    return { files: 0, bytes: 0, junk: [] as Junk[] };
  }

  const referenced = new Set<string>();
  const junk: Junk[] = [];
  let files = 0;
  let bytes = 0;

  for (const name of names) {
    if (name.endsWith(".json")) {
      let mediaName: string | null = null;
      try {
        const raw = await fs.readFile(path.join(RECORDINGS_DIR, name), "utf8");
        const parsed = JSON.parse(raw) as { id?: string; file?: string };
        const id = typeof parsed.id === "string" ? parsed.id : name.slice(0, -5);
        mediaName =
          typeof parsed.file === "string" && /^[a-z0-9-]+\.(webm|mp4)$/i.test(parsed.file)
            ? parsed.file
            : null;
        if (!mediaName) {
          // Older sidecars only stored the id; the media is <id>.webm or <id>.mp4.
          for (const candidate of [`${id}.webm`, `${id}.mp4`]) {
            try {
              await fs.access(path.join(RECORDINGS_DIR, candidate));
              mediaName = candidate;
              break;
            } catch {
              // try the next extension
            }
          }
        }
      } catch {
        mediaName = null;
      }
      if (mediaName) {
        referenced.add(mediaName);
      } else {
        const stat = await fs.stat(path.join(RECORDINGS_DIR, name)).catch(() => null);
        junk.push({ name, bytes: stat?.size ?? 0, mtimeMs: stat?.mtimeMs ?? 0, kind: "orphan-meta" });
      }
      continue;
    }
    if (name.endsWith(".part")) {
      const stat = await fs.stat(path.join(RECORDINGS_DIR, name)).catch(() => null);
      junk.push({ name, bytes: stat?.size ?? 0, mtimeMs: stat?.mtimeMs ?? 0, kind: "upload" });
      continue;
    }
    if (MEDIA_RE.test(name)) {
      const stat = await fs.stat(path.join(RECORDINGS_DIR, name)).catch(() => null);
      if (!stat) continue;
      if (referenced.has(name)) {
        files += 1;
        bytes += stat.size;
      } else {
        junk.push({ name, bytes: stat.size, mtimeMs: stat.mtimeMs, kind: "orphan-media" });
      }
    }
  }

  return { files, bytes, junk };
}

async function readCacheSettings() {
  const [row] = await db
    .select({
      autoClean: settings.cacheAutoClean,
      keepDays: settings.cacheKeepDays,
      lastRunAt: settings.cacheLastRunAt,
      lastReport: settings.cacheLastReport,
    })
    .from(settings)
    .where(eq(settings.id, 1))
    .limit(1);
  return {
    autoClean: row?.autoClean ?? true,
    keepDays: row?.keepDays ?? DEFAULT_KEEP_DAYS,
    lastRunAt: row?.lastRunAt ? new Date(row.lastRunAt).toISOString() : null,
    lastReport: row?.lastReport ?? "",
  };
}

async function databaseBytes(): Promise<number | null> {
  try {
    const res = (await db.execute(
      sql`select pg_database_size(current_database())::double precision as bytes`,
    )) as unknown as { rows?: Array<{ bytes: string | number }> } | Array<{ bytes: string | number }>;
    const rows = Array.isArray(res) ? res : (res?.rows ?? []);
    const value = Number(rows[0]?.bytes);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export async function getCacheStats(): Promise<CacheStats> {
  await ensureDb();
  const cfg = await readCacheSettings();
  const rec = await scanRecordings();
  const cutoff = new Date(Date.now() - cfg.keepDays * 86_400_000);
  const junkCutoff = Date.now() - ORPHAN_TTL_MS;
  const uploadCutoff = Date.now() - UPLOAD_TTL_MS;
  const ready = rec.junk.filter((j) =>
    j.kind === "upload" ? j.mtimeMs < uploadCutoff : j.mtimeMs < junkCutoff,
  );

  const [logTotals] = await db
    .select({
      runs: sql<number>`(count(*) filter (where ${deployments.logs} <> ''))::int`,
      bytes: sql<number>`coalesce(sum(length(${deployments.logs})), 0)::int`,
    })
    .from(deployments);

  const [trimTotals] = await db
    .select({ bytes: sql<number>`coalesce(sum(length(${deployments.logs})), 0)::int` })
    .from(deployments)
    .where(and(lt(deployments.createdAt, cutoff), ne(deployments.logs, "")));

  const [jobTotals] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(jobRuns)
    .where(lt(jobRuns.ranAt, new Date(Date.now() - JOB_RUN_TTL_DAYS * 86_400_000)));

  return {
    recordings: { files: rec.files, bytes: rec.bytes },
    junk: {
      files: rec.junk.length,
      bytes: rec.junk.reduce((sum, j) => sum + j.bytes, 0),
      readyFiles: ready.length,
      readyBytes: ready.reduce((sum, j) => sum + j.bytes, 0),
    },
    deployLogs: {
      runs: logTotals?.runs ?? 0,
      bytes: logTotals?.bytes ?? 0,
      trimmableBytes: trimTotals?.bytes ?? 0,
    },
    jobRuns: jobTotals?.total ?? 0,
    databaseBytes: await databaseBytes(),
    ...cfg,
  };
}

/**
 * Frees space that nothing on screen depends on: interrupted uploads, recording files
 * with no sidecar (and sidecars with no file), old deploy logs and stale job keys.
 * Real recordings, clients, tasks and messages are never touched.
 */
export async function runCacheClean(opts: { keepDays?: number } = {}): Promise<CacheRunResult> {
  await ensureDb();
  const cfg = await readCacheSettings();
  const keepDays = Math.min(365, Math.max(1, Math.round(opts.keepDays ?? cfg.keepDays)));

  let filesDeleted = 0;
  let freedBytes = 0;
  const rec = await scanRecordings();
  for (const item of rec.junk) {
    const ttl = item.kind === "upload" ? UPLOAD_TTL_MS : ORPHAN_TTL_MS;
    if (item.mtimeMs >= Date.now() - ttl) continue;
    try {
      await fs.unlink(path.join(RECORDINGS_DIR, item.name));
      filesDeleted += 1;
      freedBytes += item.bytes;
    } catch {
      // someone else already removed it
    }
  }

  const cutoff = new Date(Date.now() - keepDays * 86_400_000);
  const [trimmedBytes] = await db
    .select({ bytes: sql<number>`coalesce(sum(length(${deployments.logs})), 0)::int` })
    .from(deployments)
    .where(and(lt(deployments.createdAt, cutoff), ne(deployments.logs, "")));
  const trimmed = await db
    .update(deployments)
    .set({ logs: "" })
    .where(and(lt(deployments.createdAt, cutoff), ne(deployments.logs, "")))
    .returning({ id: deployments.id });

  const jobCutoff = new Date(Date.now() - JOB_RUN_TTL_DAYS * 86_400_000);
  const staleJobs = await db
    .delete(jobRuns)
    .where(lt(jobRuns.ranAt, jobCutoff))
    .returning({ key: jobRuns.key });

  const logsFreedBytes = trimmedBytes?.bytes ?? 0;
  const totalFreed = freedBytes + logsFreedBytes;
  const parts: string[] = [];
  if (filesDeleted) parts.push(`${filesDeleted} leftover file${filesDeleted === 1 ? "" : "s"}`);
  if (trimmed.length) parts.push(`${trimmed.length} old deploy log${trimmed.length === 1 ? "" : "s"}`);
  if (staleJobs.length) parts.push(`${staleJobs.length} job key${staleJobs.length === 1 ? "" : "s"}`);
  const summary = parts.length
    ? `Freed ${formatBytes(totalFreed)} (${parts.join(", ")})`
    : "Nothing to clean — cache already tidy";

  const at = new Date();
  await db
    .update(settings)
    .set({ cacheLastRunAt: at, cacheLastReport: summary })
    .where(eq(settings.id, 1));

  return {
    at: at.toISOString(),
    freedBytes: totalFreed,
    filesDeleted,
    logsTrimmed: trimmed.length,
    logsFreedBytes,
    jobRunsDeleted: staleJobs.length,
    summary,
  };
}

/**
 * Called by the scheduler: runs at most once a day, and only when the owner left
 * automatic cleaning on in Settings.
 */
export async function maybeAutoClean(): Promise<string | null> {
  await ensureDb();
  const cfg = await readCacheSettings();
  if (!cfg.autoClean) return null;
  if (cfg.lastRunAt && Date.now() - new Date(cfg.lastRunAt).getTime() < AUTO_INTERVAL_MS) return null;
  const result = await runCacheClean({ keepDays: cfg.keepDays });
  return result.summary;
}
