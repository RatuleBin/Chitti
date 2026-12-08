/**
 * Tiny in-memory signalling board for the video rooms.
 *
 * Browsers cannot find each other on their own, so each side drops its offer,
 * answer and ICE candidates here and picks up whatever is waiting for it. The
 * room name itself is the credential: it is derived from a teammate's private
 * portal token, so nobody can guess it. Nothing is stored on disk and every
 * room disappears once it has been empty for a couple of minutes.
 */

export type SignalKind = "offer" | "answer" | "ice" | "note";

/**
 * "note" carries what the two people say to each other during a session (a pointer position,
 * a short instruction, or "my picture is now my screen"). It rides the same in-memory board as
 * the WebRTC handshake; the video itself never does.
 */
export type NoteData =
  | { type: "pointer"; x: number; y: number }
  | { type: "text"; text: string }
  | { type: "screen"; on: boolean };
export type CallMessage = {
  seq: number;
  from: string;
  to: string | null;
  kind: SignalKind;
  data: unknown;
};
export type CallPeer = { id: string; name: string };

type Room = {
  peers: Map<string, { name: string; lastSeen: number }>;
  messages: CallMessage[];
  seq: number;
  touched: number;
};

const ROOM_TTL = 2 * 60 * 60 * 1000;
const PEER_TTL = 25_000;
const KEEP_MESSAGES = 400;

const store = globalThis as unknown as {
  __chittiCallRooms?: Map<string, Room>;
};
const rooms = (store.__chittiCallRooms ??= new Map<string, Room>());

export const isRoomName = (value: string) =>
  /^[A-Za-z0-9_-]{8,80}$/.test(value);
export const isPeerId = (value: string) => /^[A-Za-z0-9-]{8,64}$/.test(value);

function room(name: string): Room {
  const now = Date.now();
  for (const [key, value] of rooms) {
    if (now - value.touched > ROOM_TTL) rooms.delete(key);
  }
  let found = rooms.get(name);
  if (!found) {
    found = { peers: new Map(), messages: [], seq: 0, touched: now };
    rooms.set(name, found);
  }
  found.touched = now;
  return found;
}

function livePeers(r: Room, now: number): CallPeer[] {
  for (const [id, peer] of r.peers) {
    if (now - peer.lastSeen > PEER_TTL) r.peers.delete(id);
  }
  return [...r.peers].map(([id, peer]) => ({ id, name: peer.name }));
}

export function joinRoom(name: string, peerId: string, peerName: string) {
  const r = room(name);
  const now = Date.now();
  const existing = r.peers.get(peerId);
  r.peers.set(peerId, { name: peerName.slice(0, 60), lastSeen: now });
  return { peers: livePeers(r, now), seq: r.seq, joined: !existing };
}

export function leaveRoom(name: string, peerId: string) {
  const r = rooms.get(name);
  if (!r) return;
  r.peers.delete(peerId);
  // Drop anything the departed peer had queued, so the next person never sees a stale offer.
  r.messages = r.messages.filter((m) => m.from !== peerId && m.to !== peerId);
  r.touched = Date.now();
  if (r.peers.size === 0) rooms.delete(name);
}

export function postSignal(
  name: string,
  from: string,
  to: string | null,
  kind: SignalKind,
  data: unknown,
) {
  const r = room(name);
  r.seq += 1;
  r.messages.push({ seq: r.seq, from, to, kind, data });
  if (r.messages.length > KEEP_MESSAGES)
    r.messages = r.messages.slice(-KEEP_MESSAGES);
  return { seq: r.seq };
}

/** Who is in a room right now (used by the support list to show "live"). */
export function roomPresence(name: string) {
  const r = rooms.get(name);
  if (!r) return { peers: 0, host: false, viewer: false };
  const peers = livePeers(r, Date.now());
  return {
    peers: peers.length,
    host: peers.some((p) => p.id.startsWith("host")),
    viewer: peers.some((p) => p.id.startsWith("view")),
  };
}

/** Everything addressed to this peer since `since`, plus who else is in the room. */
export function readRoom(name: string, peerId: string, since: number) {
  const r = room(name);
  const now = Date.now();
  const peer = r.peers.get(peerId);
  if (peer) peer.lastSeen = now;
  else r.peers.set(peerId, { name: "", lastSeen: now });
  const messages = r.messages.filter(
    (m) => m.seq > since && (m.to === null || m.to === peerId),
  );
  return { messages, peers: livePeers(r, now), seq: r.seq };
}
