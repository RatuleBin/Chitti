/**
 * The safety net for a support session.
 *
 * WebRTC is the good path — smooth, direct, peer to peer. But two networks behind strict
 * firewalls can refuse to connect, and then "click the link and I see your screen" quietly
 * becomes "nothing happens". So the teammate's browser also pushes still frames over plain
 * HTTPS to this server, and the owner's viewer falls back to them if the direct line does not
 * come up within a few seconds.
 *
 * Slower (a couple of frames a second), but it works wherever the dashboard itself works.
 */

export type Shot = { seq: number; at: number; w: number; h: number; jpeg: string };

type Slot = { shot?: Shot; seq: number };

const MAX_B64 = 1_600_000;
export const SHOT_STALE_MS = 8_000;

const globalForLive = globalThis as unknown as { __chittiLiveView?: Map<string, Slot> };
const store: Map<string, Slot> = (globalForLive.__chittiLiveView ??= new Map());

function slot(token: string): Slot {
  let s = store.get(token);
  if (!s) {
    s = { seq: 0 };
    store.set(token, s);
  }
  return s;
}

export function pushShot(token: string, input: { jpeg: string; w: number; h: number }): { ok: boolean; error?: string } {
  if (!input.jpeg) return { ok: false, error: "empty frame" };
  if (input.jpeg.length > MAX_B64) return { ok: false, error: "frame too large" };
  const s = slot(token);
  s.seq += 1;
  s.shot = {
    seq: s.seq,
    at: Date.now(),
    w: Math.max(1, Math.round(input.w) || 0),
    h: Math.max(1, Math.round(input.h) || 0),
    jpeg: input.jpeg,
  };
  // Keep the map small: anything untouched for half an hour is a dead session.
  if (store.size > 40) {
    const now = Date.now();
    for (const [key, value] of store) {
      if (!value.shot || now - value.shot.at > 30 * 60_000) store.delete(key);
    }
  }
  return { ok: true };
}

export function readShot(token: string, since = 0): { changed: boolean; live: boolean; shot: Shot | null } {
  const s = store.get(token);
  if (!s?.shot) return { changed: false, live: false, shot: null };
  const live = Date.now() - s.shot.at < SHOT_STALE_MS;
  return { changed: s.shot.seq !== since, live, shot: s.shot };
}

export function clearShot(token: string) {
  store.delete(token);
}
