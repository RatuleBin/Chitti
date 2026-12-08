import crypto from "node:crypto";
import QRCode from "qrcode";
import { eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members, settings, type Settings } from "@/db/schema";
import { activeMembers, digits, isDemoPhone, logActivity, sendToMember, sendToOwner } from "./data";
import {
  connectInstance,
  createInstance,
  fetchInstanceInfo,
  findInstanceWebhook,
  getEvolutionConfig,
  logoutInstance,
  setInstanceWebhook,
  WEBHOOK_EVENTS,
} from "./evolution";
import { isPersonalMode, memberIntroText, ownerWelcomeText } from "./intro";
import { samePhone } from "./data";
import { markWhatsAppDown, markWhatsAppUp } from "./wa-state";

export const WEBHOOK_PATH = "/api/webhooks/evolution";

export function webhookUrlWithSecret(baseUrl: string, secret: string) {
  return `${baseUrl.replace(/\/+$/, "")}${WEBHOOK_PATH}${secret ? `?secret=${encodeURIComponent(secret)}` : ""}`;
}

/** The webhook address as Evolution should call it, with whatever secret is configured by hand. */
export function webhookUrlFor(baseUrl: string) {
  return webhookUrlWithSecret(baseUrl, process.env.WEBHOOK_SECRET?.trim() || "");
}

/**
 * The secret Evolution must present with every call. WEBHOOK_SECRET wins when set; otherwise one
 * is minted the first time it is needed and kept in Settings, so the webhook is protected even on
 * a server where nobody set the variable. Every URL registered with Evolution carries it.
 */
export async function webhookSecret(): Promise<string> {
  const fromEnv = process.env.WEBHOOK_SECRET?.trim();
  if (fromEnv) return fromEnv;
  await ensureDb();
  const [row] = await db.select({ secret: settings.webhookSecret }).from(settings).where(eq(settings.id, 1)).limit(1);
  if (row?.secret) return row.secret;
  const minted = crypto.randomBytes(16).toString("hex");
  await db.update(settings).set({ webhookSecret: minted }).where(eq(settings.id, 1));
  return minted;
}

export const maskSecret = (url: string) => url.replace(/([?&]secret=)[^&]+/, "$1••••••");

/** Validates a public base URL coming from the dashboard (e.g. window.location.origin). */
export function cleanBaseUrl(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) return "";
  try {
    const u = new URL(v.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return "";
  }
}

function normalizeState(x: string) {
  const v = (x || "").toLowerCase();
  if (v === "open" || v === "connected") return "open";
  if (v === "connecting") return "connecting";
  return v ? "close" : "";
}

/** Persists Chitti's connection state/number and logs connect/disconnect transitions. */
export async function recordConnection(s: Settings, info: { state: string; number?: string; profileName?: string }) {
  const state = normalizeState(info.state);
  const patch: Partial<typeof settings.$inferInsert> = { waState: state, waCheckedAt: new Date() };
  if (info.number) patch.chittiNumber = info.number;
  if (info.profileName) patch.chittiProfileName = info.profileName;
  await db.update(settings).set(patch).where(eq(settings.id, 1));
  if (state !== s.waState) {
    if (state === "open") {
      const num = info.number || s.chittiNumber;
      await logActivity("whatsapp", `WhatsApp linked${num ? ` as +${num}` : ""}, ${s.assistantName} is live`);
    } else if (s.waState === "open" && state === "close") {
      await logActivity("whatsapp", `${s.assistantName}'s WhatsApp disconnected, relink it in WhatsApp setup`);
    }
  }
}

export type WhatsAppStatus = {
  configured: boolean;
  url: string;
  instance: string;
  mode: string;
  reachable: boolean;
  error?: string;
  exists: boolean;
  state: string;
  number: string;
  profileName: string;
  webhook: { url: string; enabled: boolean; events: string[] } | null;
  webhookOk: boolean;
  webhookSecret: boolean;
};

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

export async function getWhatsAppStatus(s: Settings): Promise<WhatsAppStatus> {
  const cfg = getEvolutionConfig();
  const secret = await webhookSecret();
  const base = {
    configured: cfg.configured,
    url: cfg.url,
    instance: cfg.instance,
    mode: s.whatsappMode,
    webhookSecret: Boolean(secret),
    number: s.chittiNumber,
    profileName: s.chittiProfileName,
  };
  if (!cfg.configured) {
    return { ...base, reachable: false, exists: false, state: "unconfigured", webhook: null, webhookOk: false };
  }
  const info = await fetchInstanceInfo();
  if (!info.ok) return { ...base, reachable: false, error: info.error, exists: false, state: "unknown", webhook: null, webhookOk: false };
  if (!info.exists) {
    if (s.waState === "open") await recordConnection(s, { state: "close" });
    return { ...base, reachable: true, exists: false, state: "missing", webhook: null, webhookOk: false };
  }
  const webhook = await findInstanceWebhook();
  await recordConnection(s, { state: info.state, number: info.number, profileName: info.profileName });
  if (info.state === "open") markWhatsAppUp();
  else markWhatsAppDown(`instance state is ${info.state}`);
  // A webhook left on an old tunnel still "looks configured" but delivers nothing here.
  const expectedHost = s.publicUrl ? hostOf(s.publicUrl) : "";
  const webhookOk =
    !!webhook &&
    webhook.enabled &&
    webhook.url.includes(WEBHOOK_PATH) &&
    (!expectedHost || hostOf(webhook.url) === expectedHost) &&
    (webhook.events.length === 0 || webhook.events.some((e) => e.toUpperCase().replace(/\./g, "_") === "MESSAGES_UPSERT")) &&
    (!secret || webhook.url.includes(`secret=${encodeURIComponent(secret)}`));
  return {
    ...base,
    reachable: true,
    exists: true,
    state: normalizeState(info.state) || "close",
    number: info.number || s.chittiNumber,
    profileName: info.profileName || s.chittiProfileName,
    webhook: webhook ? { ...webhook, url: maskSecret(webhook.url) } : null,
    webhookOk,
  };
}

export type LinkResult = { ok: boolean; state?: string; qr?: string | null; pairingCode?: string | null; error?: string };

/** Creates the instance if needed and returns a fresh QR code (or a pairing code when a number is given). */
export async function startLinking(
  s: Settings,
  opts: { number?: string; baseUrl?: string; allowOwnerNumber?: boolean },
): Promise<LinkResult> {
  const info = await fetchInstanceInfo();
  if (!info.ok) return { ok: false, error: info.error };
  if (!opts.allowOwnerNumber && !isPersonalMode(s) && opts.number && s.ownerPhone && samePhone(opts.number, s.ownerPhone)) {
    return {
      ok: false,
      error: `That is your personal number. ${s.assistantName} needs its own separate WhatsApp number to chat with the team.`,
    };
  }
  if (info.exists && normalizeState(info.state) === "open") {
    await recordConnection(s, { state: "open", number: info.number, profileName: info.profileName });
    return { ok: true, state: "open" };
  }
  let result = null as Awaited<ReturnType<typeof connectInstance>> | null;
  if (!info.exists) {
    const created = await createInstance({ webhookUrl: opts.baseUrl ? webhookUrlFor(opts.baseUrl) : null, number: opts.number });
    if (!created.ok) return { ok: false, error: created.error };
    await logActivity("whatsapp", `Created WhatsApp instance “${getEvolutionConfig().instance}” for ${s.assistantName}`);
    if (created.base64 || created.code || created.pairingCode) result = created;
  }
  if (!result) result = await connectInstance(opts.number);
  if (!result.ok) return { ok: false, error: result.error };
  if (normalizeState(result.state) === "open") {
    await recordConnection(s, { state: "open" });
    return { ok: true, state: "open" };
  }
  let qr = result.base64 || null;
  if (!qr && result.code) qr = await QRCode.toDataURL(result.code, { margin: 1, width: 320 });
  return { ok: true, state: "connecting", qr, pairingCode: result.pairingCode || null };
}

export async function configureWebhook(baseUrl: string) {
  const clean = cleanBaseUrl(baseUrl);
  if (!clean) return { ok: false as const, error: "Enter this app's public URL, e.g. https://chitti.example.com" };
  const url = webhookUrlWithSecret(clean, await webhookSecret());
  const r = await setInstanceWebhook(url);
  if (!r.ok) return { ok: false as const, error: r.error ?? "Couldn't set the webhook" };
  // Remember where this app lives, so the webhook can be repaired later without a browser.
  await db.update(settings).set({ publicUrl: clean, updatedAt: new Date() }).where(eq(settings.id, 1));
  await logActivity("whatsapp", `Webhook set to ${maskSecret(url)} (${WEBHOOK_EVENTS.join(", ")})`);
  return { ok: true as const, url: maskSecret(url) };
}

let lastRepairAt = 0;

/**
 * WhatsApp only pushes messages to us while the instance webhook points at this app. When it
 * is missing (server reinstalled, tunnel URL changed, a rotated secret) replies silently stop
 * appearing in the inbox. This repairs it in the background once an hour.
 */
export async function ensureWebhook(s: Settings, baseUrl?: string): Promise<string | null> {
  const target = cleanBaseUrl(baseUrl || s.publicUrl || process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "");
  if (!target) return null;
  if (Date.now() - lastRepairAt < 60 * 60_000) return null;
  const info = await fetchInstanceInfo();
  if (!info.ok || !info.exists) return null;
  const current = await findInstanceWebhook();
  const secret = await webhookSecret();
  // Same address, same path, same secret: anything else means pushes are going somewhere else
  // (an old tunnel, a previous deployment) and replies would never reach this app.
  const sameHost = (() => {
    try {
      return !!current && new URL(current.url).host === new URL(target).host;
    } catch {
      return false;
    }
  })();
  const healthy =
    !!current &&
    current.enabled &&
    sameHost &&
    current.url.includes(WEBHOOK_PATH) &&
    current.url.includes(`secret=${encodeURIComponent(secret)}`);
  if (healthy) {
    lastRepairAt = Date.now();
    return null;
  }
  lastRepairAt = Date.now();
  const fixed = await configureWebhook(target);
  return fixed.ok ? `webhook pointed at ${maskSecret(fixed.url)} again` : `could not fix the webhook: ${fixed.error}`;
}

export async function unlinkWhatsApp(s: Settings) {
  const r = await logoutInstance();
  await recordConnection(s, { state: "close" });
  await logActivity("whatsapp", `${s.assistantName}'s WhatsApp was unlinked from the dashboard`);
  return r.ok || r.status === 400 ? { ok: true as const } : { ok: false as const, error: r.error ?? "Logout failed" };
}

/** Sends the introduction message to team members who haven't been introduced yet (or to `ids`). */
export async function introduceMembers(s: Settings, ids?: number[], force = false) {
  const team = (await activeMembers()).filter((m) => !ids || ids.includes(m.id));
  const demo = team.filter((m) => isDemoPhone(m.phone)).length;
  const targets = team.filter((m) => !isDemoPhone(m.phone) && (force || ids || !m.introducedAt));
  let sent = 0;
  const failed: string[] = [];
  for (const m of targets) {
    const msg = await sendToMember(m, memberIntroText(s, m), "intro");
    if (msg.delivery === "sent") {
      await db.update(members).set({ introducedAt: new Date() }).where(eq(members.id, m.id));
      sent++;
    } else failed.push(m.name);
  }
  if (sent) await logActivity("team", `Introduced ${s.assistantName} to ${sent} team member${sent > 1 ? "s" : ""}`);
  return { sent, failed, demo, total: targets.length };
}

export async function welcomeOwner(s: Settings) {
  const team = await activeMembers();
  const example = team.find((m) => !isDemoPhone(m.phone))?.name ?? team[0]?.name;
  const msg = await sendToOwner(s, ownerWelcomeText(s, example), "intro");
  if (msg.delivery === "sent") {
    await db.update(settings).set({ welcomedAt: new Date() }).where(eq(settings.id, 1));
    await logActivity("whatsapp", `Sent you a welcome message on WhatsApp (+${digits(s.ownerPhone)})`);
  }
  return msg;
}
