/**
 * Remembers, for this server process, that the last thing Chitti heard from WhatsApp was "the
 * socket closed". Settings carry `waState`, but those only update when something asks Evolution —
 * so a send that fails at 09:00 could leave the sidebar saying "Connected" all day. This is the
 * cheap live signal the layout reads instead.
 */
type Down = { at: number; reason: string };

const globalForWa = globalThis as unknown as { __chittiWaDown?: Down | null };

export function markWhatsAppDown(reason: string) {
  globalForWa.__chittiWaDown = { at: Date.now(), reason };
}

export function markWhatsAppUp() {
  globalForWa.__chittiWaDown = null;
}

export function whatsAppDown(): Down | null {
  return globalForWa.__chittiWaDown ?? null;
}

/** True when Evolution is saying the number is no longer linked / the session dropped. */
export function isConnectionClosed(text: string) {
  return /connection closed|connection is close|stream errored|logged out|session (closed|expired)|not logged in/i.test(
    text,
  );
}
