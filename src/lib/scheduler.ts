import { eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { jobRuns } from "@/db/schema";
import type { Settings } from "@/db/schema";
import { activeMembers } from "./data";
import { maybeAutoBackup } from "./backup";
import { CLEANER_TICK_MS, maybeAutoClean } from "./cache";
import { checkAutoDeployTargets } from "./deployer";
import { fetchInstanceInfo, getEvolutionConfig } from "./evolution";
import { syncGmailInboxNow } from "./gmail";
import { syncWhatsAppInbox } from "./inbox-sync";
import { runDueFollowups, sendCheckins, sendDailySummary, sendReminders } from "./manager";
import { nightlyLearningReview } from "./gonok-learn";
import { getSettings } from "./settings";
import { sendDueNoteReminders } from "./owner-notes";
import { parseHHMM, parseWorkdays, zonedNow } from "./time";
import { ensureWebhook, recordConnection } from "./whatsapp";

/** Every 5 minutes: verify Chitti's own WhatsApp number is still linked (logs disconnects). */
async function checkConnection(s: Settings) {
  if (!getEvolutionConfig().configured) return;
  if (s.waCheckedAt && Date.now() - new Date(s.waCheckedAt).getTime() < 5 * 60_000) return;
  const info = await fetchInstanceInfo();
  if (!info.ok) return;
  await recordConnection(s, info.exists ? info : { state: "close" });
}

/** Claims a job key so each scheduled job runs exactly once per day, even across restarts/instances. */
async function claim(key: string) {
  const rows = await db.insert(jobRuns).values({ key }).onConflictDoNothing().returning();
  return rows.length > 0;
}

const RETRY_MS = 20 * 60_000;

/**
 * A once-a-day job that may run again when nothing got through. `<key>:done` marks a day as
 * finished after the first attempt that reached anyone; `<key>:try` spaces out further attempts
 * (every 20 minutes, inside the job's window) when an attempt reached nobody — a WhatsApp
 * outage at check-in time must not cost the team that day's check-in. Both jobs are idempotent
 * per teammate, so a retry only messages the people who have not been reached yet.
 */
/** Exported for the scheduler tests: the claim/retry/done machine every daily job shares. */
export async function runJob(key: string, fn: () => Promise<{ delivered: number; sent: number; reason?: string }>, ran: string[]) {
  const doneKey = `${key}:done`;
  const tryKey = `${key}:try`;
  const [done] = await db.select({ key: jobRuns.key }).from(jobRuns).where(eq(jobRuns.key, doneKey)).limit(1);
  if (done) return;
  const [last] = await db.select({ at: jobRuns.ranAt }).from(jobRuns).where(eq(jobRuns.key, tryKey)).limit(1);
  if (last && Date.now() - last.at.getTime() < RETRY_MS) return;
  await db.insert(jobRuns).values({ key: tryKey }).onConflictDoUpdate({ target: [jobRuns.key], set: { ranAt: new Date() } });
  const res = await fn();
  ran.push(`${key} -> ${res.delivered} of ${res.sent} delivered${res.reason ? ` (${res.reason})` : ""}${last ? " (retry)" : ""}`);
  // Done only when everyone who needed it got it: claiming the day after a partial delivery
  // (a throttled member, WhatsApp dropping mid-loop) silently cost the rest of the team
  // their check-in. Retries are safe — the send paths skip whoever was already reached — and
  // the window above bounds how often they happen.
  if (res.delivered > 0 && res.delivered === res.sent) await claim(doneKey);
}

/** Checks the owner's local time and runs whatever is due: check-ins, reminders, followups, deploy checks. */
export async function tick(): Promise<string[]> {
  await ensureDb();
  const s = await getSettings();
  const now = zonedNow(s.timezone);
  const ran: string[] = [];
  try {
    await checkConnection(s);
  } catch (err) {
    console.error("[chitti] connection check failed:", err);
  }
  // If the instance webhook stopped pointing at us, messages would never arrive at all.
  try {
    const repair = await ensureWebhook(s);
    if (repair) ran.push(`whatsapp -> ${repair}`);
  } catch (err) {
    console.error("[chitti] webhook check failed:", err instanceof Error ? err.message : err);
  }
  // Webhooks can be missed (server restart, rotated secret). Pull whatever WhatsApp stored.
  try {
    const sync = await syncWhatsAppInbox();
    if (sync.imported > 0) ran.push(`inbox_sync -> ${sync.imported} new message(s)`);
  } catch (err) {
    console.error("[chitti] inbox sync failed:", err);
  }
  try {
    const dueCount = await runDueFollowups(s, now);
    if (dueCount > 0) ran.push(`followups -> ${dueCount} sent`);
  } catch (err) {
    console.error("[chitti] followups failed:", err);
  }
  // Dated Owner notes: on the morning of the date, message the owner with the note (once).
  try {
    const noteCount = await sendDueNoteReminders(s, now);
    if (noteCount > 0) ran.push(`note_reminders -> ${noteCount} sent`);
  } catch (err) {
    console.error("[chitti] owner note reminders failed:", err);
  }
  try {
    const deployedCount = await checkAutoDeployTargets();
    if (deployedCount > 0) ran.push(`auto_deploy -> ${deployedCount} deployed`);
  } catch (err) {
    console.error("[chitti] auto deploy check failed:", err);
  }
  try {
    const canSyncGmail =
      s.gmailAutoSync &&
      Boolean((s.gmailEmail || process.env.GMAIL_EMAIL || "").trim()) &&
      Boolean((s.gmailAppPassword || process.env.GMAIL_APP_PASSWORD || "").trim()) &&
      (!s.gmailLastSyncedAt || Date.now() - new Date(s.gmailLastSyncedAt).getTime() >= 60 * 60_000);
    if (canSyncGmail) {
      const gRes = await syncGmailInboxNow(s);
      if (gRes.added.length > 0) ran.push(`gmail_sync -> ${gRes.added.length} products collected`);
    }
  } catch (err) {
    console.error("[chitti] gmail auto sync failed:", err);
  }

  try {
    const snapshot = await maybeAutoBackup();
    if (snapshot) ran.push(`backup -> ${snapshot}`);
  } catch (err) {
    console.error("[chitti] automatic backup failed:", err);
  }

  // Gonok's nightly pass over his learning loop: merge duplicate taught answers, clear misses
  // a taught answer already covers, keep the question memory bounded. Claimed once a day.
  try {
    const learned = await nightlyLearningReview(now.date);
    if (learned) ran.push(`gonok_learn -> ${learned}`);
  } catch (err) {
    console.error("[chitti] gonok learning review failed:", err);
  }

  const days = parseWorkdays(s.workdays);
  // An empty list means "no restriction"; it must never silently stop every check-in.
  const workday = days.length === 0 || days.includes(now.weekday);
  const checkinAt = parseHHMM(s.checkinTime) ?? 600;
  const reminderAt = parseHHMM(s.reminderTime) ?? 780;
  const team = await activeMembers();
  const deadline = checkinAt + 180;

  // "Every day" is the default: the team asked to hear from Chitti at the same time daily.
  const askToday = workday || s.checkinEveryday;
  if (askToday && s.checkinEnabled && team.length && now.minutes >= checkinAt && now.minutes < deadline) {
    await runJob(`checkin:${now.date}`, () => sendCheckins(s, { date: now.date }), ran);
  }
  if (
    askToday &&
    s.reminderEnabled &&
    team.length &&
    reminderAt > checkinAt &&
    now.minutes >= reminderAt &&
    now.minutes < deadline
  ) {
    await runJob(`reminder:${now.date}`, () => sendReminders(s, now.date), ran);
  }
  // End of day wrap-up for the owner. Workdays only unless they asked for every day.
  const summaryAt = parseHHMM(s.summaryTime) ?? 1140;
  if (
    s.summaryEnabled &&
    (workday || s.summaryEveryday) &&
    now.minutes >= summaryAt &&
    now.minutes < summaryAt + 180
  ) {
    // The summary goes through the same claim/retry/done path as check-ins: sent once a day,
    // retried every 20 minutes only while it has not gone out, and never again after it has.
    // (The old inline claim had no done marker, so the whole note was re-sent every 20 minutes
    // for the rest of the window — the owner's thread has no member throttle to fall back on.)
    await runJob(
      `summary:${now.date}`,
      async () => {
        const message = await sendDailySummary(s, now.date);
        const delivered = message?.delivery === "sent" || message?.delivery === "simulated" ? 1 : 0;
        return { delivered, sent: 1, reason: message?.meta?.deliveryError };
      },
      ran,
    );
  }
  return ran;
}

const g = globalThis as typeof globalThis & {
  __chittiScheduler?: ReturnType<typeof setInterval>;
  __chittiCacheTimer?: ReturnType<typeof setInterval>;
};

export function startScheduler() {
  if (g.__chittiScheduler) return;
  const run = async () => {
    try {
      const ran = await tick();
      if (ran.length) console.log("[chitti] scheduler:", ran.join(" | "));
    } catch (err) {
      console.error("[chitti] scheduler error:", err);
    }
  };
  g.__chittiScheduler = setInterval(run, 60_000);
  setTimeout(run, 15_000);

  // Cache housekeeping has its own fast timer (the interval itself is a setting, default 5 s).
  // It only speaks up when it actually freed something; between runs it is one cheap check.
  if (!g.__chittiCacheTimer) {
    const cacheTick = async () => {
      try {
        const result = await maybeAutoClean();
        if (result && (result.filesDeleted || result.logsTrimmed || result.jobRunsDeleted)) {
          console.log("[chitti] cache cleaner:", result.summary);
        }
      } catch (err) {
        console.error("[chitti] cache cleaner failed:", err);
      }
    };
    g.__chittiCacheTimer = setInterval(() => void cacheTick(), CLEANER_TICK_MS);
    setTimeout(() => void cacheTick(), 8_000);
  }
  console.log("[chitti] scheduler started, checking jobs every minute; cache cleaner every", CLEANER_TICK_MS / 1000, "s");
}
