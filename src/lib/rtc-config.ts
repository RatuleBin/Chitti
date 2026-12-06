"use client";

/**
 * Fetches the ICE servers the server is configured with (STUN always, TURN when the owner has
 * added one). Kept out of the bundle so credentials are not baked into the JavaScript.
 */
let cached: Promise<RTCConfiguration> | null = null;
let resolved: RTCConfiguration = {
  iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
  iceCandidatePoolSize: 2,
};

export function rtcConfig(): Promise<RTCConfiguration> {
  cached ??= fetch("/api/rtc", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { iceServers?: RTCIceServer[] } | null) => {
      if (d?.iceServers?.length) resolved = { ...resolved, iceServers: d.iceServers };
      return resolved;
    })
    .catch(() => resolved);
  return cached;
}

/** The config that is ready right now — used where a peer connection must be built synchronously. */
export function rtcConfigSync(): RTCConfiguration {
  return resolved;
}
