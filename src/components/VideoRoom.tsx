"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Users,
  Video,
} from "lucide-react";
import { btn } from "./ui";
import { cn } from "@/lib/utils";

type Peer = { id: string; name: string };
type Signal = {
  seq: number;
  from: string;
  to: string | null;
  kind: "offer" | "answer" | "ice";
  data: unknown;
};

/**
 * Free STUN servers get most home and office networks connected. If the team is
 * ever behind a strict firewall, add a TURN relay through the environment and
 * the same room keeps working without a code change:
 *   NEXT_PUBLIC_TURN_URL, NEXT_PUBLIC_TURN_USER, NEXT_PUBLIC_TURN_PASS
 */
const ICE: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    ...(process.env.NEXT_PUBLIC_TURN_URL
      ? [
          {
            urls: process.env.NEXT_PUBLIC_TURN_URL,
            username: process.env.NEXT_PUBLIC_TURN_USER ?? "",
            credential: process.env.NEXT_PUBLIC_TURN_PASS ?? "",
          },
        ]
      : []),
  ],
};

const POLL_MS = 1500;

/**
 * A real peer to peer video room. Both sides open the same unguessable room name,
 * the browsers shake hands through a tiny signalling endpoint, and the video and
 * audio travel straight between them.
 *
 * Browsers refuse to switch on a camera without a tap, so nothing is requested
 * until someone presses Join — that press is the permission prompt.
 */
export default function VideoRoom({
  room,
  name,
  hint,
}: {
  room: string;
  name: string;
  hint?: string;
}) {
  const [phase, setPhase] = useState<"idle" | "starting" | "live" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [selfStream, setSelfStream] = useState<MediaStream | null>(null);

  const peerIdRef = useRef<string>("");
  const localRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const iceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const sinceRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollRef = useRef<() => void>(() => {});
  const liveRef = useRef(false);

  const send = useCallback(
    async (payload: Record<string, unknown>) => {
      await fetch("/api/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room, peer: peerIdRef.current, ...payload }),
      }).catch(() => null);
    },
    [room],
  );

  const dropPeer = useCallback((id: string) => {
    pcsRef.current.get(id)?.close();
    pcsRef.current.delete(id);
    iceRef.current.delete(id);
    setStreams((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const hangUp = useCallback(() => {
    liveRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    void send({ action: "leave" });
    for (const id of [...pcsRef.current.keys()]) dropPeer(id);
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    setSelfStream(null);
    setPeers([]);
    setStreams({});
    setPhase("idle");
  }, [dropPeer, send]);

  useEffect(() => {
    const pcs = pcsRef.current;
    const local = localRef.current;
    return () => {
      liveRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      local?.getTracks().forEach((t) => t.stop());
      for (const pc of pcs.values()) pc.close();
      pcs.clear();
    };
  }, []);

  const flushIce = useCallback(async (id: string, pc: RTCPeerConnection) => {
    const queued = iceRef.current.get(id) ?? [];
    iceRef.current.delete(id);
    for (const candidate of queued) {
      await pc.addIceCandidate(candidate).catch(() => null);
    }
  }, []);

  const makePc = useCallback(
    (remoteId: string) => {
      const existing = pcsRef.current.get(remoteId);
      if (existing) return existing;
      const pc = new RTCPeerConnection(ICE);
      pcsRef.current.set(remoteId, pc);
      for (const track of localRef.current?.getTracks() ?? []) {
        pc.addTrack(track, localRef.current as MediaStream);
      }
      pc.onicecandidate = (event) => {
        if (event.candidate)
          void send({
            action: "signal",
            to: remoteId,
            kind: "ice",
            data: event.candidate.toJSON(),
          });
      };
      pc.ontrack = (event) => {
        const stream = event.streams[0];
        if (stream) setStreams((prev) => ({ ...prev, [remoteId]: stream }));
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "closed")
          dropPeer(remoteId);
      };
      return pc;
    },
    [dropPeer, send],
  );

  const handle = useCallback(
    async (msg: Signal) => {
      if (msg.from === peerIdRef.current) return;
      const pc = makePc(msg.from);
      if (msg.kind === "offer") {
        await pc.setRemoteDescription(msg.data as RTCSessionDescriptionInit);
        await flushIce(msg.from, pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        void send({
          action: "signal",
          to: msg.from,
          kind: "answer",
          data: answer,
        });
      } else if (msg.kind === "answer") {
        if (pc.signalingState === "have-local-offer") {
          await pc.setRemoteDescription(msg.data as RTCSessionDescriptionInit);
          await flushIce(msg.from, pc);
        }
      } else {
        const candidate = msg.data as RTCIceCandidateInit;
        if (pc.remoteDescription)
          await pc.addIceCandidate(candidate).catch(() => null);
        else
          iceRef.current.set(msg.from, [
            ...(iceRef.current.get(msg.from) ?? []),
            candidate,
          ]);
      }
    },
    [flushIce, makePc, send],
  );

  const poll = useCallback(async () => {
    if (!liveRef.current) return;
    try {
      const res = await fetch(
        `/api/call?room=${encodeURIComponent(room)}&peer=${encodeURIComponent(peerIdRef.current)}&since=${sinceRef.current}`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          messages: Signal[];
          peers: Peer[];
          seq: number;
        };
        sinceRef.current = data.seq;
        const others = data.peers.filter((p) => p.id !== peerIdRef.current);
        setPeers(others);
        for (const msg of data.messages) await handle(msg);
        // The smaller id offers, the larger one answers, so both sides never ring at once.
        for (const other of others) {
          if (pcsRef.current.has(other.id)) continue;
          if (peerIdRef.current < other.id) {
            const pc = makePc(other.id);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            void send({
              action: "signal",
              to: other.id,
              kind: "offer",
              data: offer,
            });
          }
        }
      }
    } catch {
      /* a dropped poll is not fatal, the next one retries */
    }
    if (liveRef.current) timerRef.current = setTimeout(() => pollRef.current(), POLL_MS);
  }, [handle, makePc, room, send]);

  useEffect(() => {
    pollRef.current = () => void poll();
  }, [poll]);

  const join = useCallback(async () => {
    setPhase("starting");
    setError(null);
    peerIdRef.current ||= crypto.randomUUID();
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        setCamOn(false);
      } catch {
        setPhase("error");
        setError(
          "Your browser would not share the camera or mic. Allow access in the address bar, then tap Join again.",
        );
        return;
      }
    }
    localRef.current = stream;
    setSelfStream(stream);
    liveRef.current = true;
    sinceRef.current = 0;
    await send({ action: "join", name });
    setPhase("live");
    void poll();
  }, [name, poll, send]);

  const toggleMic = () => {
    const next = !micOn;
    localRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
  };

  const toggleCam = () => {
    const next = !camOn;
    localRef.current?.getVideoTracks().forEach((t) => (t.enabled = next));
    setCamOn(next);
  };

  if (phase === "idle" || phase === "starting" || phase === "error") {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl bg-violet-100 text-violet-700">
            <Video className="size-5" />
          </span>
          <div>
            <p className="font-semibold text-slate-900">Video call</p>
            <p className="text-sm text-slate-500">
              {hint ??
                "Camera and mic only switch on when you tap the button. Your browser will ask once."}
            </p>
          </div>
        </div>
        {error && (
          <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">
            {error}
          </p>
        )}
        <button
          onClick={() => void join()}
          disabled={phase === "starting"}
          className={cn(btn.primary, "mt-4 w-full")}
        >
          {phase === "starting" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Video className="size-4" />
          )}
          {phase === "starting"
            ? "Turning on camera"
            : error
              ? "Try again"
              : "Join with camera and mic"}
        </button>
        <p className="mt-3 text-xs text-slate-500">
          Nothing is recorded and no server sees the call. Keep this page open
          while you talk.
        </p>
      </div>
    );
  }

  const tiles = peers.filter((p) => streams[p.id]);
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-900 p-3 shadow-sm">
      <div
        className={cn(
          "grid gap-2",
          tiles.length > 1 ? "sm:grid-cols-2" : "grid-cols-1",
        )}
      >
        <div className="relative overflow-hidden rounded-xl bg-black">
          <video
            ref={(el) => {
              if (el && selfStream && el.srcObject !== selfStream)
                el.srcObject = selfStream;
            }}
            autoPlay
            playsInline
            muted
            className="aspect-video w-full scale-x-[-1] object-cover"
          />
          <span className="absolute bottom-2 left-2 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">
            You
          </span>
        </div>
        {tiles.map((peer) => (
          <div
            key={peer.id}
            className="relative overflow-hidden rounded-xl bg-black"
          >
            <video
              ref={(el) => {
                if (el && streams[peer.id] && el.srcObject !== streams[peer.id])
                  el.srcObject = streams[peer.id];
              }}
              autoPlay
              playsInline
              className="aspect-video w-full object-cover"
            />
            <span className="absolute bottom-2 left-2 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">
              {peer.name || "Teammate"}
            </span>
          </div>
        ))}
      </div>

      {tiles.length === 0 && (
        <p className="mt-3 flex items-center gap-2 text-sm text-slate-300">
          <Loader2 className="size-4 animate-spin" />
          Waiting for the other side to join. Keep this page open.
        </p>
      )}

      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs text-slate-400">
          <Users className="size-4" /> {peers.length + 1} in the room
        </span>
        <div className="flex items-center gap-2">
          <button
            onClick={toggleMic}
            className="rounded-full bg-white/10 p-3 text-white hover:bg-white/20"
          >
            {micOn ? <Mic className="size-4" /> : <MicOff className="size-4" />}
          </button>
          <button
            onClick={toggleCam}
            className="rounded-full bg-white/10 p-3 text-white hover:bg-white/20"
          >
            {camOn ? (
              <Camera className="size-4" />
            ) : (
              <CameraOff className="size-4" />
            )}
          </button>
          <button
            onClick={hangUp}
            className="rounded-full bg-rose-600 px-4 py-3 text-sm font-medium text-white hover:bg-rose-700"
          >
            <PhoneOff className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
