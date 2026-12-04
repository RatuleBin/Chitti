import { fetchRecentMessages, getEvolutionConfig, parseEvolutionWebhook } from "./evolution";
import { processInbound } from "./manager";
import { getSettings } from "./settings";

/**
 * Pulls the newest WhatsApp messages straight from Evolution and files them into the
 * inbox. The webhook is the fast path, but if it is misconfigured (wrong URL, a rotated
 * secret, a restarted server) messages silently stopped appearing. This makes the
 * Messages page self-healing: it reads what WhatsApp already stored instead of waiting.
 */

const globalForSync = globalThis as unknown as {
  __chittiInboxSync?: { at: number; imported: number; scanned: number; error?: string };
};

const THROTTLE_MS = 15_000;
const MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

export type InboxSyncResult = {
  ok: boolean;
  imported: number;
  scanned: number;
  error?: string;
  skipped?: boolean;
  lastSyncAt?: number;
};

export function lastInboxSync() {
  const g = globalForSync.__chittiInboxSync;
  return g ? { at: g.at, imported: g.imported, scanned: g.scanned, error: g.error } : null;
}

export async function syncWhatsAppInbox(opts: { force?: boolean; limit?: number } = {}): Promise<InboxSyncResult> {
  const cfg = getEvolutionConfig();
  if (!cfg.configured) return { ok: false, imported: 0, scanned: 0, error: "WhatsApp is not configured yet" };

  const now = Date.now();
  const previous = globalForSync.__chittiInboxSync;
  if (!opts.force && previous && now - previous.at < THROTTLE_MS) {
    return { ok: true, imported: 0, scanned: 0, skipped: true, lastSyncAt: previous.at };
  }

  const feed = await fetchRecentMessages(opts.limit ?? 60);
  if (!feed.ok) {
    globalForSync.__chittiInboxSync = { at: now, imported: 0, scanned: 0, error: feed.error };
    return { ok: false, imported: 0, scanned: 0, error: feed.error };
  }

  const s = await getSettings();
  const cutoff = Math.floor(now / 1000) - MAX_AGE_SECONDS;
  let imported = 0;
  let scanned = 0;

  for (const record of feed.records) {
    const data = record as Record<string, unknown>;
    const key = (data.key ?? {}) as Record<string, unknown>;
    if (key.fromMe === true || key.fromMe === "true") continue; // our own sends are already stored
    const stamp = Number((data as Record<string, unknown>).messageTimestamp ?? 0);
    if (Number.isFinite(stamp) && stamp > 0 && stamp < cutoff) continue;
    // Only answer something a human just sent; week old history is filed silently.
    const fresh = !Number.isFinite(stamp) || stamp === 0 || Date.now() / 1000 - stamp < 15 * 60;

    const parsed = parseEvolutionWebhook({ event: "messages.upsert", instance: cfg.instance, data });
    if (!parsed.ok) continue;
    scanned += 1;
    try {
      const result = await processInbound(parsed.message, { silent: true, allowReply: fresh });
      if (result.status === "received") imported += 1;
    } catch (err) {
      console.error("[chitti] inbox sync skipped a message:", err instanceof Error ? err.message : err);
    }
  }

  globalForSync.__chittiInboxSync = { at: now, imported, scanned, error: undefined };
  if (imported > 0) console.log(`[chitti] inbox sync imported ${imported} message(s), ${s.inboxMode} mode`);
  return { ok: true, imported, scanned, lastSyncAt: now };
}
