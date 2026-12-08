import crypto from "node:crypto";

/**
 * Chitti Remote — our own screen + input relay.
 *
 * The agent (a small Chitti program the teammate runs once) posts a JPEG of their screen and, in
 * the same round trip, collects whatever the owner clicked or typed. Nothing third-party: the
 * pixels and the input events travel through this server and nothing else.
 *
 * State is in memory on purpose: a control session is a live thing, not a record. When the process
 * restarts, or the session ends, nothing is left behind.
 */

export const CODE_TTL_MS = 10 * 60_000; // how long a pairing code lives
export const IDLE_MS = 90_000; // agent silent for this long = session considered cold
export const FRAME_MAX_BYTES = 1_500_000;

export type RemoteInput =
  | { type: "move"; x: number; y: number }
  | { type: "click"; x: number; y: number; button: "left" | "right" | "middle" }
  | { type: "down" | "up"; button: "left" | "right" | "middle" }
  | { type: "wheel"; dy: number }
  | { type: "key"; vk: number; down: boolean };

export type RemoteSession = {
  token: string;
  code: string;
  memberId: number | null;
  memberName: string;
  createdAt: number;
  expiresAt: number;
  agentKey: string | null;
  machine: string;
  os: string;
  pairedAt: number | null;
  lastFrameAt: number | null;
  lastSeenAt: number | null;
  endedAt: number | null;
  frame: { jpeg: string; w: number; h: number } | null;
  frameSeq: number;
  notice: string;
  input: RemoteInput[];
  inputSeq: number;
};

const byToken = new Map<string, RemoteSession>();
const byCode = new Map<string, string>();
/** Wrong pairing codes tolerated per minute before the endpoint pauses. */
const WRONG_LIMIT = 10;
const WRONG_WINDOW_MS = 60_000;
const wrongAt: number[] = [];

function sixDigits(): string {
  return String(crypto.randomInt(100000, 999999));
}

export function startSession(opts: { memberId: number | null; memberName: string }): RemoteSession {
  prune();
  let code = sixDigits();
  while (byCode.has(code)) code = sixDigits();
  const token = crypto.randomBytes(18).toString("base64url");
  const now = Date.now();
  const session: RemoteSession = {
    token,
    code,
    memberId: opts.memberId,
    memberName: opts.memberName,
    createdAt: now,
    expiresAt: now + CODE_TTL_MS,
    agentKey: null,
    machine: "",
    os: "",
    pairedAt: null,
    lastFrameAt: null,
    lastSeenAt: null,
    endedAt: null,
    frame: null,
    frameSeq: 0,
    notice: "",
    input: [],
    inputSeq: 0,
  };
  byToken.set(token, session);
  byCode.set(code, token);
  return session;
}

/** Sessions that are finished, abandoned or expired are dropped rather than lingering in memory. */
function prune() {
  const now = Date.now();
  for (const [token, s] of byToken) {
    const stale = s.endedAt || (s.pairedAt ? now - (s.lastSeenAt ?? s.pairedAt) > IDLE_MS * 4 : now > s.expiresAt);
    if (stale) {
      byToken.delete(token);
      byCode.delete(s.code);
    }
  }
}

export function getSession(token: string): RemoteSession | null {
  const s = byToken.get(token);
  if (!s) return null;
  if (s.endedAt) return null;
  return s;
}

export function findByAgentKey(agentKey: string): RemoteSession | null {
  for (const s of byToken.values()) {
    if (s.agentKey && s.agentKey === agentKey && !s.endedAt) return s;
  }
  return null;
}

/** The agent typed the code shown in the dashboard: hand it a key and start the clock. */
export function pair(opts: { code: string; machine: string; os: string }):
  | { ok: true; agentKey: string; fps: number; maxWidth: number }
  | { ok: false; error: string } {
  prune();
  const token = byCode.get(opts.code.replace(/\D/g, "").slice(0, 6));
  const session = token ? byToken.get(token) : null;
  if (!session) {
    // Six digits are only safe because guessing is slow: after a burst of wrong codes the
    // endpoint stops answering for a minute, which keeps a whole code space out of reach
    // without ever inconveniencing a teammate who mistyped once or twice.
    const nowMs = Date.now();
    while (wrongAt.length && nowMs - wrongAt[0] > WRONG_WINDOW_MS) wrongAt.shift();
    wrongAt.push(nowMs);
    if (wrongAt.length > WRONG_LIMIT) {
      return { ok: false, error: "Too many wrong codes in a row. Wait a minute, then ask for a fresh code in Chitti." };
    }
    return { ok: false, error: "That code is not right, or it has expired. Ask for a fresh one in Chitti." };
  }
  wrongAt.length = 0;
  if (session.pairedAt) return { ok: false, error: "That code is already in use. Ask for a fresh one." };
  if (Date.now() > session.expiresAt) return { ok: false, error: "That code has expired. Ask for a fresh one." };
  session.agentKey = crypto.randomBytes(24).toString("base64url");
  session.machine = opts.machine.slice(0, 60);
  session.os = opts.os.slice(0, 60);
  session.pairedAt = Date.now();
  session.lastSeenAt = Date.now();
  byCode.delete(session.code);
  return { ok: true, agentKey: session.agentKey, fps: 8, maxWidth: 1440 };
}

/** A frame arrived: keep the newest one and hand back everything the owner did since the last call. */
export function pushFrame(opts: { agentKey: string; jpeg: string; w: number; h: number }):
  | { ok: true; input: RemoteInput[]; stop: boolean }
  | { ok: false; status: number; error: string } {
  const session = findByAgentKey(opts.agentKey);
  if (!session) return { ok: false, status: 410, error: "Session ended" };
  if (opts.jpeg.length > FRAME_MAX_BYTES) return { ok: false, status: 413, error: "Frame too large" };
  const now = Date.now();
  session.frame = { jpeg: opts.jpeg, w: opts.w, h: opts.h };
  session.frameSeq += 1;
  session.lastFrameAt = now;
  session.lastSeenAt = now;
  const input = session.input.splice(0, session.input.length);
  session.inputSeq += input.length;
  return { ok: true, input, stop: false };
}

/**
 * The agent says why it cannot do its part (screen capture blocked, server unreachable). The
 * operator sees that sentence instead of guessing at a black picture; an empty message clears it.
 */
export function setNotice(agentKey: string, message: string): boolean {
  const session = findByAgentKey(agentKey);
  if (!session) return false;
  session.notice = message.slice(0, 300);
  session.lastSeenAt = Date.now();
  return true;
}

export function queueInput(token: string, events: unknown): { ok: boolean; error?: string } {
  const session = getSession(token);
  if (!session) return { ok: false, error: "That control session is not running" };
  const list = Array.isArray(events) ? events : [events];
  for (const raw of list.slice(0, 40)) {
    const e = normaliseInput(raw);
    if (e) session.input.push(e);
  }
  return { ok: true };
}

function num(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normaliseInput(raw: unknown): RemoteInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const type = typeof r.type === "string" ? r.type : "";
  const button = r.button === "right" || r.button === "middle" ? r.button : "left";
  switch (type) {
    case "move": {
      const x = num(r.x);
      const y = num(r.y);
      if (x === null || y === null) return null;
      return { type: "move", x: clamp(x), y: clamp(y) };
    }
    case "click": {
      const x = num(r.x);
      const y = num(r.y);
      if (x === null || y === null) return null;
      return { type: "click", x: clamp(x), y: clamp(y), button };
    }
    case "down":
    case "up":
      return { type, button };
    case "wheel": {
      const dy = num(r.dy);
      if (dy === null) return null;
      return { type: "wheel", dy: Math.max(-1200, Math.min(1200, Math.round(dy))) };
    }
    case "key": {
      const vk = num(r.vk);
      if (vk === null || vk < 1 || vk > 255) return null;
      return { type: "key", vk: Math.round(vk), down: Boolean(r.down) };
    }
    default:
      return null;
  }
}

function clamp(n: number): number {
  return Math.max(0, Math.min(1, n));
}

export function endSession(token: string): boolean {
  const s = byToken.get(token);
  if (!s) return false;
  s.endedAt = Date.now();
  s.frame = null;
  s.input = [];
  byToken.delete(token);
  byCode.delete(s.code);
  return true;
}

export function endByAgent(agentKey: string): boolean {
  const s = findByAgentKey(agentKey);
  if (!s) return false;
  return endSession(s.token);
}

export function sessionView(s: RemoteSession) {
  const now = Date.now();
  return {
    token: s.token,
    code: s.agentKey ? "" : s.code,
    memberId: s.memberId,
    memberName: s.memberName,
    paired: Boolean(s.agentKey),
    machine: s.machine,
    os: s.os,
    frameSeq: s.frameSeq,
    frame: s.frame ? { jpeg: s.frame.jpeg, w: s.frame.w, h: s.frame.h } : null,
    notice: s.notice,
    live: Boolean(s.lastFrameAt && now - s.lastFrameAt < 15_000),
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    pairedAt: s.pairedAt,
    lastFrameAt: s.lastFrameAt,
  };
}
