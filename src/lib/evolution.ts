/**
 * Evolution API (WhatsApp) — same transport as the original Chitti n8n workflow.
 * Env: EVOLUTION_API_URL, EVOLUTION_API_KEY (global key), EVOLUTION_INSTANCE (default "chitti").
 */
import { isConnectionClosed, markWhatsAppDown, markWhatsAppUp } from "./wa-state";

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
/** "8801712345678:12@s.whatsapp.net" → "8801712345678" */
export const jidNumber = (jid: string) => (jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");

const globalForEvo = globalThis as unknown as {
  __chittiEvo?: { url?: string; apiKey?: string; instance?: string };
};

export function setRuntimeEvolutionConfig(cfg: { url?: string | null; apiKey?: string | null; instance?: string | null }) {
  globalForEvo.__chittiEvo = {
    url: (cfg.url ?? "").trim().replace(/\/+$/, ""),
    apiKey: (cfg.apiKey ?? "").trim(),
    instance: (cfg.instance ?? "").trim(),
  };
}

export function getEvolutionConfig() {
  const rt = globalForEvo.__chittiEvo;
  const url = (process.env.EVOLUTION_API_URL || rt?.url || "").trim().replace(/\/+$/, "");
  const apiKey = (process.env.EVOLUTION_API_KEY || rt?.apiKey || "").trim();
  const instance = (process.env.EVOLUTION_INSTANCE || rt?.instance || "chitti").trim();
  return { url, apiKey, instance, configured: Boolean(url && apiKey && instance) };
}

type EvoResult = { ok: boolean; status: number; data: unknown; error?: string };

function messageText(data: unknown): string {
  const d = rec(data);
  const resp = rec(d.response);
  const msg = resp.message ?? d.message ?? d.error;
  return (Array.isArray(msg) ? msg.map(str).join(", ") : str(msg)).trim();
}

function describeError(status: number, data: unknown): string {
  const text = messageText(data);

  // Evolution reports a dropped WhatsApp session as a plain 500 "Connection Closed". That sentence
  // tells you nothing, and it is by far the most common failure — say what happened and what to do.
  if (isConnectionClosed(text) || status === 428) {
    return "The WhatsApp number is not linked right now — its connection closed. Open WhatsApp setup in the sidebar and link the number again (scan the QR), then try once more. Nothing was lost on Chitti's side.";
  }
  if (status === 401 || status === 403) {
    return "Evolution API refused the API key. Open WhatsApp setup in the sidebar and paste the current global API key from your Evolution server.";
  }
  if (status === 404 && /instance/i.test(text)) {
    return `Evolution API has no instance called "${getEvolutionConfig().instance}" any more. Open WhatsApp setup in the sidebar and link the number again.`;
  }
  return `Evolution API ${status}${text ? `: ${text.slice(0, 200)}` : ""}`;
}

async function evoRequest(method: "GET" | "POST" | "DELETE", path: string, body?: unknown, timeoutMs = 15_000): Promise<EvoResult> {
  const cfg = getEvolutionConfig();
  if (!cfg.configured) return { ok: false, status: 0, data: null, error: "WhatsApp (Evolution API) is not configured" };
  try {
    const res = await fetch(`${cfg.url}${path}`, {
      method,
      headers: { apikey: cfg.apiKey, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    const text = await res.text().catch(() => "");
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      const error = describeError(res.status, data);
      if (isConnectionClosed(messageText(data)) || res.status === 428) markWhatsAppDown(error);
      return { ok: false, status: res.status, data, error };
    }
    return { ok: true, status: res.status, data };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { ok: false, status: 0, data: null, error: `Can't reach Evolution API at ${cfg.url} (${reason})` };
  }
}

const inst = () => encodeURIComponent(getEvolutionConfig().instance);

// ---------- Messaging ----------

export type SendResult = { ok: boolean; skipped: boolean; error?: string };

async function evoPost(path: string, body: unknown, timeoutMs = 15_000): Promise<SendResult> {
  const cfg = getEvolutionConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      skipped: true,
      error: "WhatsApp is not connected, so nothing can be sent. Open WhatsApp setup in the sidebar to link it.",
    };
  }
  const r = await evoRequest("POST", `${path}/${inst()}`, body, timeoutMs);
  if (r.ok) {
    markWhatsAppUp();
    return { ok: true, skipped: false };
  }
  return { ok: false, skipped: false, error: r.error };
}

export function toWhatsAppNumber(jidOrNumber: string) {
  const s = jidOrNumber.trim();
  if (s.endsWith("@s.whatsapp.net") || s.endsWith("@c.us")) return s.split("@")[0];
  if (s.includes("@")) return s;
  return s.replace(/[^\d]/g, "");
}

export function sendWhatsAppText(to: string, text: string) {
  return evoPost("/message/sendText", { number: toWhatsAppNumber(to), text });
}

export function sendTyping(to: string, delay = 1200) {
  return evoPost("/chat/sendPresence", { number: toWhatsAppNumber(to), presence: "composing", delay }, 6000);
}

export function markRead(remoteJid: string, id: string) {
  return evoPost("/chat/markMessageAsRead", { readMessages: [{ remoteJid, fromMe: false, id }] }, 6000);
}

// ---------- Instance management (Option A: Chitti's own number) ----------

export type InstanceInfo = {
  ok: boolean;
  exists: boolean;
  state: string;
  number: string;
  profileName: string;
  error?: string;
};

function normalizeInstance(x: unknown) {
  const r = rec(x);
  const inner = rec(r.instance);
  return {
    name: str(r.name) || str(inner.instanceName) || str(r.instanceName),
    state: str(r.connectionStatus) || str(inner.status) || str(inner.state) || str(r.status),
    number: jidNumber(str(r.ownerJid) || str(inner.owner) || str(inner.ownerJid) || str(r.owner)),
    profileName: str(r.profileName) || str(inner.profileName),
  };
}

export async function fetchInstanceInfo(): Promise<InstanceInfo> {
  const cfg = getEvolutionConfig();
  const r = await evoRequest("GET", `/instance/fetchInstances?instanceName=${inst()}`);
  if (!r.ok) {
    if (r.status === 404) return { ok: true, exists: false, state: "close", number: "", profileName: "" };
    return { ok: false, exists: false, state: "unknown", number: "", profileName: "", error: r.error };
  }
  const list = (Array.isArray(r.data) ? r.data : r.data ? [r.data] : []).map(normalizeInstance);
  const found = list.find((x) => x.name === cfg.instance) ?? (list.length === 1 && !list[0].name ? list[0] : undefined);
  if (!found) return { ok: true, exists: false, state: "close", number: "", profileName: "" };

  // Prefer the live socket state over the stored status.
  const live = await evoRequest("GET", `/instance/connectionState/${inst()}`);
  const liveState = live.ok ? str(rec(rec(live.data).instance).state) || str(rec(live.data).state) : "";
  return { ok: true, exists: true, state: liveState || found.state || "close", number: found.number, profileName: found.profileName };
}

export type QrResult = { ok: boolean; state: string; base64: string; code: string; pairingCode: string; error?: string };

function normalizeConnect(data: unknown): QrResult {
  const r = rec(data);
  if (r.error === true) return { ok: false, state: "", base64: "", code: "", pairingCode: "", error: str(r.message) || "Connection failed" };
  const qr = rec(r.qrcode);
  const instance = rec(r.instance);
  const base64 = str(r.base64) || str(qr.base64);
  const code = str(r.code) || str(qr.code);
  const pairingCode = str(r.pairingCode) || str(qr.pairingCode);
  const state = str(instance.state) || str(instance.status) || (base64 || code || pairingCode ? "connecting" : "");
  return { ok: true, state, base64, code, pairingCode };
}

export async function createInstance(opts: { webhookUrl?: string | null; number?: string }): Promise<QrResult> {
  const cfg = getEvolutionConfig();
  const base: Rec = { instanceName: cfg.instance, qrcode: true };
  const full: Rec = {
    ...base,
    integration: "WHATSAPP-BAILEYS",
    groupsIgnore: true,
    ...(opts.number ? { number: opts.number } : {}),
    ...(opts.webhookUrl
      ? { webhook: { url: opts.webhookUrl, byEvents: false, base64: false, events: ["MESSAGES_UPSERT", "CONNECTION_UPDATE"] } }
      : {}),
  };
  // Newer servers accept the full body; older ones may reject unknown fields — fall back progressively.
  let r = await evoRequest("POST", "/instance/create", full, 40_000);
  if (!r.ok && r.status === 400) r = await evoRequest("POST", "/instance/create", { ...base, integration: "WHATSAPP-BAILEYS" }, 40_000);
  if (!r.ok && r.status === 400) r = await evoRequest("POST", "/instance/create", base, 40_000);
  if (!r.ok) return { ok: false, state: "", base64: "", code: "", pairingCode: "", error: r.error };
  return normalizeConnect(rec(r.data).qrcode ?? {});
}

export async function connectInstance(number?: string): Promise<QrResult> {
  const r = await evoRequest("GET", `/instance/connect/${inst()}${number ? `?number=${encodeURIComponent(number)}` : ""}`, undefined, 40_000);
  if (!r.ok) return { ok: false, state: "", base64: "", code: "", pairingCode: "", error: r.error };
  return normalizeConnect(r.data);
}

export const WEBHOOK_EVENTS = ["MESSAGES_UPSERT", "CONNECTION_UPDATE"];

export async function setInstanceWebhook(url: string) {
  const events = WEBHOOK_EVENTS;
  // v2 shape ({ webhook: {...} }) plus v1 top-level keys for older servers.
  return evoRequest("POST", `/webhook/set/${inst()}`, {
    webhook: { enabled: true, url, byEvents: false, base64: false, events },
    enabled: true,
    url,
    webhookByEvents: false,
    webhookBase64: false,
    events,
  });
}

export async function findInstanceWebhook(): Promise<{ url: string; enabled: boolean; events: string[] } | null> {
  const r = await evoRequest("GET", `/webhook/find/${inst()}`);
  if (!r.ok || !r.data) return null;
  const d = rec(r.data);
  const w = rec(d.webhook);
  const url = str(d.url) || str(w.url);
  if (!url) return null;
  return {
    url,
    enabled: d.enabled !== false && w.enabled !== false,
    events: arr(d.events ?? w.events).map(str).filter(Boolean),
  };
}

/**
 * Reads the newest messages Evolution already has stored. Baileys keeps a copy of every
 * chat message, so this is the safety net for anything the webhook missed (server restart,
 * wrong webhook URL, secret mismatch). Shapes differ between Evolution versions, so a few
 * common envelopes are tried.
 */
/** JIDs of the conversations Evolution has seen, newest first. */
export async function fetchRecentChats(limit = 15): Promise<{ ok: boolean; jids: string[]; error?: string }> {
  const cfg = getEvolutionConfig();
  if (!cfg.configured) return { ok: false, jids: [], error: "WhatsApp (Evolution API) is not configured" };
  const attempts: Array<{ method: "GET" | "POST"; path: string; body?: unknown }> = [
    { method: "POST", path: `/chat/findChats/${cfg.instance}`, body: {} },
    { method: "GET", path: `/chat/findChats/${cfg.instance}` },
    { method: "POST", path: "/chat/findChats", body: { instance: cfg.instance } },
  ];
  let lastError = "";
  for (const attempt of attempts) {
    const r = await evoRequest(attempt.method, attempt.path, attempt.body, 20_000);
    if (!r.ok) {
      lastError = r.error ?? `HTTP ${r.status}`;
      continue;
    }
    const d = rec(r.data);
    const candidates = [
      arr(d.records),
      arr(d.chats),
      arr(d.data),
      Array.isArray(r.data) ? (r.data as unknown[]) : [],
    ];
    const list = candidates.find((c) => c.length > 0) ?? [];
    const jids = list
      .map((item) => {
        const chat = rec(item);
        const id = str(chat.id) || str(chat.remoteJid) || str(rec(chat.key).remoteJid);
        return id.includes("@") ? id : "";
      })
      .filter((jid) => jid && !jid.endsWith("@broadcast") && !jid.endsWith("@newsletter") && !jid.endsWith("@g.us"));
    return { ok: true, jids: Array.from(new Set(jids)).slice(0, Math.max(1, limit)) };
  }
  return { ok: false, jids: [], error: lastError || "Evolution did not return any chats" };
}

function recordsFrom(data: unknown): unknown[] {
  const d = rec(data);
  const nested = rec(d.messages);
  const candidates = [
    arr(nested.records),
    arr(d.records),
    arr(nested.messages),
    Array.isArray(d.messages) ? d.messages : [],
    arr(d.data),
    Array.isArray(data) ? (data as unknown[]) : [],
  ];
  return candidates.find((list) => list.length > 0) ?? [];
}

async function findMessagesFor(jid: string, limit: number): Promise<unknown[]> {
  const cfg = getEvolutionConfig();
  const attempts: Array<{ method: "GET" | "POST"; path: string; body?: unknown }> = [
    { method: "POST", path: `/chat/findMessages/${cfg.instance}`, body: { where: { key: { remoteJid: jid } }, limit, page: 1 } },
    { method: "POST", path: "/chat/findMessages", body: { instance: cfg.instance, where: { key: { remoteJid: jid } }, limit, page: 1 } },
    { method: "GET", path: `/chat/findMessages/${cfg.instance}?limit=${limit}&remoteJid=${encodeURIComponent(jid)}` },
  ];
  for (const attempt of attempts) {
    const r = await evoRequest(attempt.method, attempt.path, attempt.body, 20_000);
    if (!r.ok) continue;
    const records = recordsFrom(r.data);
    if (records.length) return records;
  }
  return [];
}

/**
 * The newest messages Evolution has stored. Some servers refuse a wide `findMessages`
 * query, so when that comes back empty we walk the recent chats and read each one —
 * that is what makes the inbox catch up after a missed webhook.
 */
export async function fetchRecentMessages(limit = 60): Promise<{ ok: boolean; records: unknown[]; error?: string }> {
  const cfg = getEvolutionConfig();
  if (!cfg.configured) return { ok: false, records: [], error: "WhatsApp (Evolution API) is not configured" };
  const wanted = Math.min(Math.max(limit, 1), 200);
  const attempts: Array<{ method: "GET" | "POST"; path: string; body?: unknown }> = [
    { method: "POST", path: `/chat/findMessages/${cfg.instance}`, body: { where: {}, limit: wanted, page: 1 } },
    { method: "POST", path: "/chat/findMessages", body: { instance: cfg.instance, where: {}, limit: wanted, page: 1 } },
    { method: "GET", path: `/chat/findMessages/${cfg.instance}?limit=${wanted}` },
  ];
  let lastError = "";
  for (const attempt of attempts) {
    const r = await evoRequest(attempt.method, attempt.path, attempt.body, 20_000);
    if (!r.ok) {
      lastError = r.error ?? `HTTP ${r.status}`;
      continue;
    }
    const records = recordsFrom(r.data);
    if (records.length) return { ok: true, records: records.slice(0, wanted) };
  }

  // Wide query came back empty or refused: read the conversations we know about instead.
  const chats = await fetchRecentChats(15);
  if (chats.ok && chats.jids.length) {
    const collected: unknown[] = [];
    for (const jid of chats.jids) {
      const perChat = await findMessagesFor(jid, Math.ceil(wanted / Math.max(1, chats.jids.length)) + 10);
      collected.push(...perChat);
      if (collected.length >= wanted) break;
    }
    if (collected.length) {
      return { ok: true, records: collected.slice(0, wanted) };
    }
  }
  return { ok: true, records: [], error: lastError || undefined };
}

export function logoutInstance() {
  return evoRequest("DELETE", `/instance/logout/${inst()}`);
}

// ---------- Webhook parsing ----------

export type ParsedWhatsAppMessage = {
  remoteJid: string;
  replyTo: string;
  phone: string;
  name: string;
  text: string;
  messageId: string | null;
  mediaType: string | null;
  fromMe: boolean;
  forwarded: boolean;
  /** The WhatsApp number Chitti runs on (Evolution's top-level "sender"), when provided. */
  instanceJid: string | null;
};

export type ParseResult = { ok: true; message: ParsedWhatsAppMessage } | { ok: false; reason: string };

function extractText(m: Rec): string {
  const candidates = [
    m.conversation,
    rec(m.extendedTextMessage).text,
    rec(m.imageMessage).caption,
    rec(m.videoMessage).caption,
    rec(m.documentMessage).caption,
    rec(m.buttonsResponseMessage).selectedDisplayText,
    rec(m.listResponseMessage).title,
    rec(m.templateButtonReplyMessage).selectedDisplayText,
    rec(rec(m.ephemeralMessage).message).conversation,
    rec(rec(rec(m.ephemeralMessage).message).extendedTextMessage).text,
  ];
  for (const c of candidates) {
    const t = str(c).trim();
    if (t) return t;
  }
  return "";
}

const MEDIA_KEYS = ["audioMessage", "imageMessage", "videoMessage", "documentMessage", "stickerMessage", "locationMessage", "contactMessage"];

function unwrap(raw: unknown): Rec {
  let payload = rec(raw);
  if (!payload.event && rec(payload.body).event) payload = rec(payload.body);
  return payload;
}

const eventName = (payload: Rec) => str(payload.event).toLowerCase().replace(/_/g, ".");

/**
 * Parses an Evolution API "messages.upsert" webhook (raw, or wrapped in `body` when forwarded by n8n).
 * fromMe messages are returned flagged so echoes and manual replies can be recognised.
 */
export function parseEvolutionWebhook(raw: unknown): ParseResult {
  const payload = unwrap(raw);
  if (eventName(payload) !== "messages.upsert") return { ok: false, reason: `ignored event "${str(payload.event) || "unknown"}"` };
  const data = rec(Array.isArray(payload.data) ? payload.data[0] : payload.data);
  const key = rec(data.key);
  const remoteJid = str(key.remoteJid);
  if (!remoteJid) return { ok: false, reason: "missing remoteJid" };
  if (remoteJid.endsWith("@broadcast") || remoteJid.endsWith("@newsletter")) return { ok: false, reason: "status/broadcast message" };
  if (remoteJid.endsWith("@g.us")) return { ok: false, reason: "group message (ignored)" };

  const alt = str(key.remoteJidAlt) || str(key.senderPn) || str(data.senderPn);
  const replyTo = remoteJid.endsWith("@lid") && alt ? alt : remoteJid;
  const phone = jidNumber(replyTo);
  const message = rec(data.message);
  const text = extractText(message);
  let mediaType: string | null = null;
  if (!text) {
    const k = MEDIA_KEYS.find((mk) => message[mk]);
    mediaType = k ? k.replace("Message", "") : null;
  }
  if (!text && !mediaType) return { ok: false, reason: "empty or unsupported message type" };

  const ctx = rec(rec(message.extendedTextMessage).contextInfo);
  const forwarded =
    ctx.isForwarded === true || rec(data.contextInfo).isForwarded === true || Number(ctx.forwardingScore ?? 0) > 0;

  return {
    ok: true,
    message: {
      remoteJid,
      replyTo,
      phone,
      name: str(data.pushName).trim() || (phone ? `+${phone}` : "WhatsApp user"),
      text: text.slice(0, 4000),
      messageId: str(key.id) || null,
      mediaType,
      fromMe: key.fromMe === true || key.fromMe === "true",
      forwarded,
      instanceJid: str(payload.sender) || null,
    },
  };
}

/** Parses "connection.update" events (Chitti's WhatsApp linked / disconnected). */
export function parseConnectionUpdate(raw: unknown): { state: string; number: string; profileName: string } | null {
  const payload = unwrap(raw);
  if (eventName(payload) !== "connection.update") return null;
  const d = rec(payload.data);
  const state = str(d.state) || str(d.connection);
  if (!state) return null;
  return { state, number: jidNumber(str(d.wuid) || str(payload.sender)), profileName: str(d.profileName) };
}
