/**
 * The remote-control engine that powers support sessions — no third-party app in the middle.
 *
 * A tiny helper script runs on the teammate's PC (PowerShell on Windows, a shell script
 * elsewhere). It posts a JPEG of the screen and polls for input events; the dashboard draws
 * those frames on a canvas and posts back mouse/keyboard events. Everything runs inside this
 * app: one token, one process, nothing leaves your own server.
 *
 * State lives in memory because a support session is live: if the server restarts, the agent
 * simply reconnects on its next upload and the viewer picks the stream back up.
 */

export type InputEvent =
  | { type: "move"; x: number; y: number }
  | { type: "down"; x: number; y: number; button?: "left" | "right" | "middle" }
  | { type: "up"; x: number; y: number; button?: "left" | "right" | "middle" }
  | { type: "click"; x: number; y: number; button?: "left" | "right" | "middle" }
  | { type: "wheel"; delta: number }
  | { type: "key"; key: string }
  | { type: "text"; text: string };

export type QueuedEvent = InputEvent & { id: number };

export type Frame = {
  seq: number;
  at: number;
  w: number;
  h: number;
  jpeg: string;
};

type AgentInfo = { os: string; host: string; at: number };

type RemoteSession = {
  frame?: Frame;
  agent?: AgentInfo;
  events: QueuedEvent[];
  eventSeq: number;
  sinceAgentSeen: number;
  ended?: boolean;
};

const MAX_EVENTS = 200;
/** Anything older than this is a dead pane of glass, not a live screen. */
export const FRAME_STALE_MS = 6_000;
const PRUNE_AFTER_MS = 30 * 60_000;

const globalForRemote = globalThis as unknown as { __chittiRemote?: Map<string, RemoteSession> };
const store: Map<string, RemoteSession> = (globalForRemote.__chittiRemote ??= new Map());

function get(token: string): RemoteSession {
  let s = store.get(token);
  if (!s) {
    s = { events: [], eventSeq: 0, sinceAgentSeen: 0 };
    store.set(token, s);
  }
  return s;
}

function prune() {
  const now = Date.now();
  for (const [token, s] of store) {
    const last = Math.max(s.frame?.at ?? 0, s.agent?.at ?? 0);
    if (last && now - last > PRUNE_AFTER_MS) store.delete(token);
  }
}

/** Called by the agent on its first upload so the dashboard can say what machine it is. */
export function registerAgent(token: string, info: { os?: string; host?: string }) {
  const s = get(token);
  s.agent = {
    os: (info.os ?? "").slice(0, 40),
    host: (info.host ?? "").slice(0, 80),
    at: Date.now(),
  };
  s.sinceAgentSeen = Date.now();
  prune();
}

/** Never let a huge or malformed upload fill memory. */
const MAX_JPEG_B64 = 2_200_000;

export function pushFrame(token: string, input: { jpeg: string; w: number; h: number }): { ok: boolean; error?: string } {
  if (!input.jpeg) return { ok: false, error: "empty frame" };
  if (input.jpeg.length > MAX_JPEG_B64) return { ok: false, error: "frame too large — lower the resolution" };
  const s = get(token);
  const seq = (s.frame?.seq ?? 0) + 1;
  s.frame = {
    seq,
    at: Date.now(),
    w: Math.max(1, Math.round(input.w) || 0),
    h: Math.max(1, Math.round(input.h) || 0),
    jpeg: input.jpeg,
  };
  s.agent = { ...(s.agent ?? { os: "", host: "" }), at: Date.now() };
  return { ok: true };
}

export function queueInput(token: string, events: InputEvent[] | InputEvent): number {
  const s = get(token);
  const list = Array.isArray(events) ? events : [events];
  for (const e of list) {
    s.eventSeq += 1;
    s.events.push({ ...e, id: s.eventSeq });
  }
  if (s.events.length > MAX_EVENTS) s.events.splice(0, s.events.length - MAX_EVENTS);
  return s.eventSeq;
}

/** The agent asks for everything it has not applied yet, and waits up to `waitMs` for new work. */
export async function pollInput(
  token: string,
  since: number,
  waitMs = 0,
): Promise<{ events: QueuedEvent[]; seq: number; stop: boolean }> {
  const s = get(token);
  const deadline = Date.now() + Math.min(Math.max(waitMs, 0), 25_000);
  let pending = s.events.filter((e) => e.id > since);
  while (!pending.length && !s.ended && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 120));
    pending = s.events.filter((e) => e.id > since);
  }
  // Old entries are dropped so a cheap client cannot replay a click storm.
  s.events = s.events.filter((e) => e.id > since).slice(-MAX_EVENTS);
  return { events: pending, seq: s.eventSeq, stop: s.ended === true };
}

export function endRemote(token: string) {
  const s = get(token);
  s.ended = true;
  s.events = [];
  validityCache.delete(token);
}

/** Short-lived "is this token still valid" answers, shared with the agent routes. */
const validityCache = new Map<string, { at: number; ok: boolean; ended: boolean }>();
const VALIDITY_TTL_MS = 10_000;

export function cachedValidity(token: string) {
  const hit = validityCache.get(token);
  if (!hit) return null;
  if (Date.now() - hit.at > VALIDITY_TTL_MS) {
    validityCache.delete(token);
    return null;
  }
  return { ok: hit.ok, ended: hit.ended };
}

export function rememberValidity(token: string, value: { ok: boolean; ended: boolean }) {
  validityCache.set(token, { at: Date.now(), ...value });
}

export function forgetValidity(token: string) {
  validityCache.delete(token);
}

export function remoteState(token: string): {
  live: boolean;
  frame: Frame | null;
  agent: { os: string; host: string; lastSeenAgo: number } | null;
  ended: boolean;
} {
  const s = store.get(token);
  if (!s) return { live: false, frame: null, agent: null, ended: false };
  const live = !!s.frame && Date.now() - s.frame.at < FRAME_STALE_MS && !s.ended;
  return {
    live,
    frame: s.frame ?? null,
    agent: s.agent ? { os: s.agent.os, host: s.agent.host, lastSeenAgo: Date.now() - s.agent.at } : null,
    ended: s.ended === true,
  };
}

export function isLive(token: string): boolean {
  return remoteState(token).live;
}
