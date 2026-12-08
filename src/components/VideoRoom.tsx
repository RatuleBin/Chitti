"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  Check,
  Copy,
  Loader2,
  Mic,
  MicOff,
  MonitorSmartphone,
  MonitorUp,
  PhoneOff,
  RotateCw,
  ScreenShare,
  ScreenShareOff,
  Settings2,
  UserRound,
  Users,
  Video,
  Volume2,
  X,
} from "lucide-react";
import CallRemotePanel from "./CallRemotePanel";
import { cn } from "@/lib/utils";
import { rtcConfig, rtcConfigSync } from "@/lib/rtc-config";

type Peer = { id: string; name: string };
type Signal = {
  seq: number;
  from: string;
  to: string | null;
  kind: "offer" | "answer" | "ice" | "note";
  data: unknown;
};
type Device = { id: string; label: string };
type Phase = "lobby" | "checking" | "live" | "left" | "error";

const POLL_MS = 1500;

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * A real peer to peer video room, with a proper front door.
 *
 * Nothing touches the camera until the person asks: the lobby previews the exact camera and mic
 * they picked, shows the mic working, and only then joins. Inside the room the picture fills the
 * space, the controls sit where a thumb expects them, and every state — nobody here yet, someone
 * joined, connection dropped, camera off — is said in words rather than left to a black rectangle.
 */
/** One round button with a word under it, so nobody has to guess what an icon means. */
function ControlButton({
  label,
  icon,
  onClick,
  active = false,
  danger = false,
  title,
}: {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? label}
      aria-pressed={active}
      className={cn("group flex flex-col items-center gap-1", active ? "text-emerald-300" : "text-white/70 hover:text-white")}
    >
      <span
        className={cn(
          "grid size-12 place-items-center rounded-full transition",
          danger
            ? "bg-rose-600 group-hover:bg-rose-700"
            : active
              ? "bg-emerald-500/20 ring-1 ring-emerald-400/50 group-hover:bg-emerald-500/30"
              : "bg-white/12 group-hover:bg-white/20",
        )}
      >
        {icon}
      </span>
      <span className="text-[10px] font-medium">{label}</span>
    </button>
  );
}

export type CallControlTarget = { memberId: number; memberName: string; phone: string | null };

export default function VideoRoom({
  room,
  name,
  hint,
  control = null,
}: {
  room: string;
  name: string;
  hint?: string;
  /** Only the dashboard side gets "Control": the signed-in owner can take over the other computer. */
  control?: CallControlTarget | null;
}) {
  const [phase, setPhase] = useState<Phase>("lobby");
  const [error, setError] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [selfStream, setSelfStream] = useState<MediaStream | null>(null);
  const [preview, setPreview] = useState<MediaStream | null>(null);
  const [cameras, setCameras] = useState<Device[]>([]);
  const [mics, setMics] = useState<Device[]>([]);
  const [camId, setCamId] = useState("");
  const [micId, setMicId] = useState("");
  const [level, setLevel] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  // Screen sharing: the picture on every peer connection is swapped for the screen, then swapped back.
  const [sharing, setSharing] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [remoteScreen, setRemoteScreen] = useState<Record<string, boolean>>({});
  const [panelOpen, setPanelOpen] = useState(false);

  const peerIdRef = useRef("");
  const localRef = useRef<MediaStream | null>(null);
  const previewRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const iceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const sinceRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollRef = useRef<() => void>(() => {});
  const liveRef = useRef(false);
  const knownRef = useRef<Set<string>>(new Set());
  const screenRef = useRef<MediaStream | null>(null);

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

  const stopPreview = useCallback(() => {
    previewRef.current?.getTracks().forEach((t) => t.stop());
    previewRef.current = null;
    setPreview(null);
    setLevel(0);
  }, []);

  const dropPeer = useCallback((id: string) => {
    pcsRef.current.get(id)?.close();
    pcsRef.current.delete(id);
    iceRef.current.delete(id);
    setRemoteScreen((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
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
    screenRef.current?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    screenRef.current = null;
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    knownRef.current.clear();
    setSelfStream(null);
    setPeers([]);
    setStreams({});
    setSharing(false);
    setRemoteScreen({});
    setPanelOpen(false);
    setSeconds(0);
    setPhase("left");
  }, [dropPeer, send]);

  useEffect(() => {
    const pcs = pcsRef.current;
    return () => {
      liveRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      localRef.current?.getTracks().forEach((t) => t.stop());
      previewRef.current?.getTracks().forEach((t) => t.stop());
      screenRef.current?.getTracks().forEach((t) => t.stop());
      for (const pc of pcs.values()) pc.close();
      pcs.clear();
    };
  }, []);

  /* ---------------------------------------------------------------- devices */

  const loadDevices = useCallback(async () => {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const cams = list.filter((d) => d.kind === "videoinput").map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }));
      const mks = list.filter((d) => d.kind === "audioinput").map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` }));
      setCameras(cams);
      setMics(mks);
      setCamId((prev) => prev || cams[0]?.id || "");
      setMicId((prev) => prev || mks[0]?.id || "");
    } catch {
      // no devices listed — the browser still asks on join
    }
  }, []);

  const startPreview = useCallback(
    async (cam: string, mic: string) => {
      setError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: cam ? { deviceId: { exact: cam }, width: { ideal: 1280 }, height: { ideal: 720 } } : { width: { ideal: 1280 } },
          audio: mic ? { deviceId: { exact: mic }, echoCancellation: true, noiseSuppression: true } : true,
        });
        previewRef.current?.getTracks().forEach((t) => t.stop());
        previewRef.current = stream;
        setPreview(stream);
        setCamOn(stream.getVideoTracks().length > 0);
        setMicOn(true);
        void loadDevices();
      } catch (err) {
        const denied = err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "SecurityError");
        setError(
          denied
            ? "The browser is blocking the camera and mic. Click the camera icon in the address bar, allow them, then try again."
            : "No camera or microphone answered. Check they are plugged in and not being used by another app.",
        );
      }
    },
    [loadDevices],
  );

  /* ------------------------------------------------------------- mic meter */

  useEffect(() => {
    if (!preview || !micOn) return;
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(preview);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    let raf = 0;
    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (const v of data) sum += v;
      setLevel(Math.min(1, sum / data.length / 60));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      source.disconnect();
      void ctx.close().catch(() => null);
      setLevel(0);
    };
  }, [preview, micOn]);

  /* -------------------------------------------------------------- signaling */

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
      const pc = new RTCPeerConnection(rtcConfigSync());
      pcsRef.current.set(remoteId, pc);
      for (const track of localRef.current?.getTracks() ?? []) {
        // While a screen is being shared it replaces the camera as the outgoing picture.
        if (track.kind === "video" && screenRef.current) continue;
        pc.addTrack(track, localRef.current as MediaStream);
      }
      // The screen rides in the same stream as the mic, so the other side keeps one stream with everything in it.
      const screenTrack = screenRef.current?.getVideoTracks()[0];
      if (screenTrack) pc.addTrack(screenTrack, (localRef.current ?? screenRef.current) as MediaStream);
      pc.onicecandidate = (event) => {
        if (event.candidate)
          void send({ action: "signal", to: remoteId, kind: "ice", data: event.candidate.toJSON() });
      };
      pc.ontrack = (event) => {
        const stream = event.streams[0];
        if (stream) {
          setStreams((prev) => ({ ...prev, [remoteId]: stream }));
          // The first audio arriving is what unlocks playback on iOS.
          setSoundBlocked(false);
        }
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "closed") dropPeer(remoteId);
        const states = [...pcsRef.current.values()].map((p) => p.connectionState);
        setReconnecting(states.some((s) => s === "disconnected" || s === "connecting"));
      };
      return pc;
    },
    [dropPeer, send],
  );

  const handle = useCallback(
    async (msg: Signal) => {
      if (msg.from === peerIdRef.current) return;
      if (msg.kind === "note") {
        const note = msg.data as { type?: string; on?: boolean } | null;
        if (note?.type === "screen") {
          setRemoteScreen((prev) => ({ ...prev, [msg.from]: Boolean(note.on) }));
        }
        return;
      }
      const pc = makePc(msg.from);
      if (msg.kind === "offer") {
        await pc.setRemoteDescription(msg.data as RTCSessionDescriptionInit);
        await flushIce(msg.from, pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        void send({ action: "signal", to: msg.from, kind: "answer", data: answer });
      } else if (msg.kind === "answer") {
        if (pc.signalingState === "have-local-offer") {
          await pc.setRemoteDescription(msg.data as RTCSessionDescriptionInit);
          await flushIce(msg.from, pc);
        }
      } else {
        const candidate = msg.data as RTCIceCandidateInit;
        if (pc.remoteDescription) await pc.addIceCandidate(candidate).catch(() => null);
        else iceRef.current.set(msg.from, [...(iceRef.current.get(msg.from) ?? []), candidate]);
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
        const data = (await res.json()) as { messages: Signal[]; peers: Peer[]; seq: number };
        sinceRef.current = data.seq;
        const others = data.peers.filter((p) => p.id !== peerIdRef.current);
        setPeers(others);

        // Say hello and goodbye out loud, once each.
        const ids = new Set(others.map((p) => p.id));
        for (const p of others) {
          if (!knownRef.current.has(p.id)) {
            knownRef.current.add(p.id);
            setNotice(`${p.name || "Someone"} joined`);
          }
        }
        for (const id of [...knownRef.current]) {
          if (!ids.has(id)) {
            knownRef.current.delete(id);
            setNotice("They left the call");
          }
        }

        for (const msg of data.messages) await handle(msg);
        // The smaller id offers, the larger one answers, so both sides never ring at once.
        for (const other of others) {
          if (pcsRef.current.has(other.id)) continue;
          if (peerIdRef.current < other.id) {
            const pc = makePc(other.id);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            void send({ action: "signal", to: other.id, kind: "offer", data: offer });
            if (screenRef.current) {
              void send({ action: "signal", to: other.id, kind: "note", data: { type: "screen", on: true } });
            }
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

  useEffect(() => {
    if (phase !== "live") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => {
    const videos = document.querySelectorAll<HTMLVideoElement>("video");
    for (const v of videos) {
      if (v.muted) continue;
      void v.play().catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "NotAllowedError") setSoundBlocked(true);
      });
    }
  }, [streams]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    // Names are hidden until a permission is granted, but the list itself is free — so the lobby can
    // offer the right camera without ever lighting the camera light before the person asks.
    const t = setTimeout(() => void loadDevices(), 0);
    return () => clearTimeout(t);
  }, [loadDevices]);

  /* ------------------------------------------------------------------ join */

  const join = useCallback(async () => {
    setPhase("checking");
    setError(null);
    void rtcConfig();
    peerIdRef.current ||= crypto.randomUUID();

    let stream = localRef.current;
    if (!stream) {
      stream = previewRef.current;
      previewRef.current = null;
      setPreview(null);
    }
    if (!stream) {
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
          setError("Your browser would not share the camera or mic. Allow access in the address bar, then try again.");
          return;
        }
      }
    }

    stream.getAudioTracks().forEach((t) => (t.enabled = micOn));
    stream.getVideoTracks().forEach((t) => (t.enabled = camOn));
    localRef.current = stream;
    setSelfStream(stream);
    liveRef.current = true;
    sinceRef.current = 0;
    knownRef.current.clear();
    await send({ action: "join", name });
    setPhase("live");
    setSeconds(0);
    void poll();
  }, [camOn, micOn, name, poll, send]);

  const toggleMic = () => {
    const next = !micOn;
    localRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
    previewRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
  };

  const toggleCam = () => {
    const next = !camOn;
    localRef.current?.getVideoTracks().forEach((t) => (t.enabled = next));
    previewRef.current?.getVideoTracks().forEach((t) => (t.enabled = next));
    setCamOn(next);
  };

  /* -------------------------------------------------------- screen sharing */

  /** Remember whether this browser can share a screen at all (phones mostly cannot). */
  useEffect(() => {
    const md = navigator.mediaDevices as MediaDevices & { getDisplayMedia?: unknown } | undefined;
    void Promise.resolve().then(() => setCanShare(Boolean(md && typeof md.getDisplayMedia === "function")));
  }, []);

  /** Only needed when a track is added after the connection is up (no camera at join time). */
  const renegotiate = useCallback(
    async (pc: RTCPeerConnection) => {
      const entry = [...pcsRef.current.entries()].find(([, p]) => p === pc);
      if (!entry) return;
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      void send({ action: "signal", to: entry[0], kind: "offer", data: offer });
    },
    [send],
  );

  /** Back to the camera (or to nothing, if there never was a camera). */
  const stopScreen = useCallback(async () => {
    const stream = screenRef.current;
    if (!stream) return;
    screenRef.current = null;
    const sharedIds = new Set(stream.getTracks().map((t) => t.id));
    stream.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    setSharing(false);
    const cam = localRef.current?.getVideoTracks()[0] ?? null;
    for (const pc of pcsRef.current.values()) {
      const sender = pc.getSenders().find((sr) => sr.track && sharedIds.has(sr.track.id));
      if (sender) await sender.replaceTrack(cam).catch(() => null);
    }
    if (liveRef.current) void send({ action: "signal", kind: "note", data: { type: "screen", on: false } });
  }, [send]);

  /**
   * Show the screen instead of the camera. The video slot on every peer connection is handed the
   * screen track, so nothing is renegotiated — the other person simply sees the picture change.
   * Only the picture is shared: voice keeps coming from the mic, so you can talk while you show.
   */
  const startScreen = useCallback(async () => {
    if (screenRef.current) return;
    try {
      const md = navigator.mediaDevices as MediaDevices & {
        getDisplayMedia?: (constraints?: DisplayMediaStreamOptions) => Promise<MediaStream>;
      };
      if (!md.getDisplayMedia) {
        setNotice("This browser cannot share a screen — use Chrome, Edge or Firefox on a computer.");
        setCanShare(false);
        return;
      }
      const stream = await md.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } } });
      const track = stream.getVideoTracks()[0];
      if (!track) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      track.onended = () => void stopScreen();
      screenRef.current = stream;
      setSharing(true);
      if (liveRef.current) void send({ action: "signal", kind: "note", data: { type: "screen", on: true } });
      for (const pc of pcsRef.current.values()) {
        const videoSender = pc.getSenders().find((sr) => sr.track?.kind === "video");
        if (videoSender) await videoSender.replaceTrack(track).catch(() => null);
        else {
          // Joined without a camera: there is no slot yet, so add one and tell the other side.
          // Same stream as the mic, so the other side keeps one stream with both tracks.
          pc.addTrack(track, localRef.current ?? stream);
          await renegotiate(pc).catch(() => null);
        }
      }
      setNotice("You are sharing your screen. Your voice continues from your mic — press S or click the button again to stop.");
    } catch {
      setNotice("Screen sharing did not start — the picker was closed or blocked.");
    }
  }, [send, renegotiate, stopScreen]);

  /** Swap a device mid-call: new tracks go to every open peer without renegotiating. */
  const switchDevice = useCallback(
    async (kind: "video" | "audio", deviceId: string) => {
      if (kind === "video") setCamId(deviceId);
      else setMicId(deviceId);
      // Mid-share the picture on the wire is the screen, not the camera; the choice applies after.
      if (kind === "video" && screenRef.current) return;

      const target = localRef.current ?? previewRef.current;
      if (!target) return; // lobby, before the camera is on: the choice is used when it starts

      try {
        const fresh = await navigator.mediaDevices.getUserMedia(
          kind === "video"
            ? { video: { deviceId: { exact: deviceId } } }
            : { audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true } },
        );
        const track = kind === "video" ? fresh.getVideoTracks()[0] : fresh.getAudioTracks()[0];
        if (!track) return;

        const old = kind === "video" ? target.getVideoTracks()[0] : target.getAudioTracks()[0];
        if (old) {
          target.removeTrack(old);
          old.stop();
        }
        target.addTrack(track);
        if (localRef.current === target) setSelfStream(new MediaStream(target.getTracks()));
        for (const pc of pcsRef.current.values()) {
          const sender = pc.getSenders().find((sr) => sr.track?.kind === track.kind);
          await sender?.replaceTrack(track).catch(() => null);
        }
      } catch {
        setNotice("Could not switch that device — try closing the other app that is using it.");
      }
    },
    [],
  );

  /* ------------------------------------------------------------- shortcuts */

  useEffect(() => {
    if (phase !== "live") return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      // Typing inside the remote-control panel is meant for the other computer, not for shortcuts.
      if (el?.closest("[data-call-remote]")) return;
      if (e.key === "m" || e.key === "M") toggleMic();
      if (e.key === "v" || e.key === "V") toggleCam();
      if (e.key === "s" || e.key === "S") void (sharing ? stopScreen() : startScreen());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const skeleton = (message: string) => (
    <div className="grid aspect-video w-full place-items-center rounded-2xl bg-slate-900 text-slate-400">
      <div className="text-center">
        <Loader2 className="mx-auto size-5 animate-spin" />
        <p className="mt-2 text-xs">{message}</p>
      </div>
    </div>
  );

  /* ----------------------------------------------------------------- lobby */

  if (phase === "lobby" || phase === "checking" || phase === "error" || phase === "left") {
    return (
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-violet-100 text-violet-700">
              <Video className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">{phase === "left" ? "You left the call" : "Ready to join?"}</p>
              <p className="text-[11px] text-slate-500">{hint ?? "Check yourself first — nothing starts until you join."}</p>
            </div>
          </div>
          {phase === "left" ? (
            <button
              type="button"
              onClick={() => setPhase("lobby")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
            >
              <RotateCw className="size-3.5" /> Rejoin
            </button>
          ) : null}
        </div>

        <div className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="relative overflow-hidden rounded-2xl bg-slate-900">
            {preview && camOn ? (
              <video
                ref={(el) => {
                  if (el && preview && el.srcObject !== preview) el.srcObject = preview;
                }}
                autoPlay
                playsInline
                muted
                className="aspect-video w-full scale-x-[-1] object-cover"
              />
            ) : (
              <div className="grid aspect-video w-full place-items-center">
                <div className="text-center">
                  <span className="mx-auto grid size-16 place-items-center rounded-full bg-white/10 text-lg font-semibold text-white">
                    {initials(name) || <UserRound className="size-6" />}
                  </span>
                  <p className="mt-3 text-xs text-slate-400">
                    {preview ? "Camera is off" : "Camera and mic are off until you allow them"}
                  </p>
                </div>
              </div>
            )}

            {preview ? (
              <div className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-2 rounded-xl bg-black/55 px-2.5 py-1.5 backdrop-blur">
                <div className="flex items-center gap-1.5">
                  <Mic className={cn("size-3.5", micOn ? "text-emerald-400" : "text-rose-400")} />
                  <div className="flex h-3 items-end gap-0.5">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <span
                        key={i}
                        className={cn(
                          "w-1 rounded-full transition-all duration-75",
                          level * 5 > i ? "bg-emerald-400" : "bg-white/25",
                          i === 0 ? "h-1.5" : i === 1 ? "h-2" : i === 2 ? "h-2.5" : i === 3 ? "h-3" : "h-3.5",
                        )}
                      />
                    ))}
                  </div>
                  <span className="text-[10px] text-white/70">{level > 0.08 && micOn ? "Mic is picking you up" : "Say something to test"}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleMic}
                    title={micOn ? "Mute (M)" : "Unmute (M)"}
                    className={cn(
                      "grid size-7 place-items-center rounded-full text-white transition",
                      micOn ? "bg-white/15 hover:bg-white/25" : "bg-rose-600 hover:bg-rose-700",
                    )}
                  >
                    {micOn ? <Mic className="size-3.5" /> : <MicOff className="size-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={toggleCam}
                    title={camOn ? "Camera off (V)" : "Camera on (V)"}
                    className={cn(
                      "grid size-7 place-items-center rounded-full text-white transition",
                      camOn ? "bg-white/15 hover:bg-white/25" : "bg-rose-600 hover:bg-rose-700",
                    )}
                  >
                    {camOn ? <Camera className="size-3.5" /> : <CameraOff className="size-3.5" />}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            {error ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-[11px] leading-relaxed text-rose-700">{error}</p> : null}

            {!preview ? (
              <button
                type="button"
                onClick={() => void startPreview(camId, micId)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Camera className="size-4" /> Check my camera
              </button>
            ) : (
              <div className="space-y-2">
                <label className="block text-[11px] font-medium text-slate-600">
                  Camera
                  <select
                    value={camId}
                    onChange={(e) => void switchDevice("video", e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 outline-none focus:border-brand-500"
                  >
                    {cameras.length === 0 ? <option value="">Default camera</option> : null}
                    {cameras.map((d) => (
                      <option key={d.id} value={d.id}>{d.label}</option>
                    ))}
                  </select>
                </label>
                <label className="block text-[11px] font-medium text-slate-600">
                  Microphone
                  <select
                    value={micId}
                    onChange={(e) => void switchDevice("audio", e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 outline-none focus:border-brand-500"
                  >
                    {mics.length === 0 ? <option value="">Default microphone</option> : null}
                    {mics.map((d) => (
                      <option key={d.id} value={d.id}>{d.label}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <button
              type="button"
              onClick={() => void join()}
              disabled={phase === "checking"}
              className="mt-auto inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-[0_1px_2px_rgba(106,84,230,0.28)] transition hover:bg-brand-700 disabled:opacity-60"
            >
              {phase === "checking" ? <Loader2 className="size-4 animate-spin" /> : <Video className="size-4" />}
              {phase === "checking" ? "Joining…" : micOn && camOn ? "Join with camera and mic" : micOn ? "Join with mic only" : "Join muted"}
            </button>
            <p className="text-[10px] leading-relaxed text-slate-500">
              Nothing is recorded, and the video travels straight between the two browsers. Keep this page open while you talk.
            </p>
            <ul className="grid grid-cols-3 gap-1.5 border-t border-slate-100 pt-2">
              {[
                { icon: <Mic className="size-3.5" />, label: "Talk" },
                { icon: <ScreenShare className="size-3.5" />, label: "Share screen" },
                control
                  ? { icon: <MonitorSmartphone className="size-3.5" />, label: "Control PC" }
                  : { icon: <Users className="size-3.5" />, label: "See them" },
              ].map((item) => (
                <li key={item.label} className="flex items-center gap-1.5 text-[10px] font-medium text-slate-600">
                  <span className="text-brand-600">{item.icon}</span>
                  {item.label}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    );
  }

  /* --------------------------------------------------------------- in call */

  const tiles = peers.filter((p) => streams[p.id]);
  const alone = peers.length === 0;
  const sharer = tiles.find((p) => remoteScreen[p.id]) ?? null;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-white/10 px-3 py-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
          <span className={cn("size-1.5 rounded-full", reconnecting ? "bg-amber-400" : "bg-emerald-400")} />
          {reconnecting ? "Reconnecting…" : alone ? "Waiting for them to join" : "In the call"}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-white/60">{clock(seconds)}</span>
        <span className="flex items-center gap-1 text-[11px] text-white/60">
          <Users className="size-3.5" /> {peers.length + 1}
        </span>
        {sharing ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-400/40">
            <MonitorUp className="size-3" /> You are sharing
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          {alone ? (
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(window.location.href);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                } catch {
                  setNotice("Copy is blocked — select the address bar instead");
                }
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-md bg-white/10 px-2 text-[11px] font-medium text-white hover:bg-white/20"
            >
              {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
              {copied ? "Link copied" : "Copy invite link"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            title="Camera and microphone"
            className={cn(
              "grid size-7 place-items-center rounded-md transition hover:bg-white/10 hover:text-white",
              settingsOpen ? "bg-white/10 text-white" : "text-white/70",
            )}
          >
            <Settings2 className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              const el = document.getElementById(`room-${room}`);
              if (!el) return;
              if (document.fullscreenElement) void document.exitFullscreen();
              else void el.requestFullscreen?.().catch(() => null);
            }}
            title="Full screen"
            className="grid size-7 place-items-center rounded-md text-white/70 transition hover:bg-white/10 hover:text-white"
          >
            <MonitorUp className="size-3.5" />
          </button>
        </div>
      </div>

      {settingsOpen ? (
        <div className="grid gap-2 border-b border-white/10 bg-white/[0.03] p-3 sm:grid-cols-2">
          <label className="text-[10px] font-medium text-white/60">
            Camera
            <select
              value={camId}
              onChange={(e) => void switchDevice("video", e.target.value)}
              className="mt-1 w-full rounded-md border border-white/15 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              {cameras.map((d) => (
                <option key={d.id} value={d.id}>{d.label}</option>
              ))}
            </select>
          </label>
          <label className="text-[10px] font-medium text-white/60">
            Microphone
            <select
              value={micId}
              onChange={(e) => void switchDevice("audio", e.target.value)}
              className="mt-1 w-full rounded-md border border-white/15 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              {mics.map((d) => (
                <option key={d.id} value={d.id}>{d.label}</option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      <div
        id={`room-${room}`}
        className={cn(
          "grid gap-2 p-2 sm:p-3",
          sharer ? "grid-cols-1 sm:grid-cols-2" : tiles.length > 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1",
        )}
      >
        {tiles.map((peer) => {
          const muted = streams[peer.id]?.getAudioTracks().every((t) => !t.enabled) ?? false;
          const isScreen = Boolean(remoteScreen[peer.id]);
          return (
            <div
              key={peer.id}
              className={cn(
                "relative overflow-hidden rounded-xl bg-black",
                isScreen && "sm:col-span-2 ring-1 ring-emerald-400/40",
              )}
            >
              <video
                ref={(el) => {
                  if (el && streams[peer.id] && el.srcObject !== streams[peer.id]) el.srcObject = streams[peer.id];
                }}
                autoPlay
                playsInline
                className={cn("aspect-video w-full", isScreen ? "object-contain" : "object-cover")}
              />
              <span className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-0.5 text-[11px] text-white">
                {isScreen ? (
                  <MonitorUp className="size-3 text-emerald-400" />
                ) : muted ? (
                  <MicOff className="size-3 text-rose-400" />
                ) : (
                  <Volume2 className="size-3 text-emerald-400" />
                )}
                {isScreen ? "Screen · " : ""}
                {peer.name || "Teammate"}
              </span>
              {isScreen ? (
                <span className="absolute right-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white/80">
                  Full screen
                  <button
                    type="button"
                    aria-label="Their screen full screen"
                    onClick={(e) => void e.currentTarget.closest("div")?.requestFullscreen?.().catch(() => null)}
                    className="ml-1.5 inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200"
                  >
                    <MonitorUp className="size-3" /> enlarge
                  </button>
                </span>
              ) : null}
            </div>
          );
        })}

        {tiles.length === 0 ? (
          <div className="grid aspect-video place-items-center rounded-xl bg-slate-900/70">
            <div className="px-6 text-center">
              <span className="mx-auto grid size-12 place-items-center rounded-full bg-white/10 text-white">
                <Users className="size-5" />
              </span>
              <p className="mt-3 text-sm font-semibold text-white">Nobody else is here yet</p>
              <p className="mt-1 text-xs text-slate-400">
                Send them the invite link — the call starts the moment they open it.
              </p>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(window.location.href);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  } catch {
                    setNotice("Copy is blocked — select the address bar instead");
                  }
                }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
              >
                {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                {copied ? "Link copied" : "Copy invite link"}
              </button>
            </div>
          </div>
        ) : null}

        <div className="relative overflow-hidden rounded-xl bg-black/60">
          <video
            ref={(el) => {
              if (el && selfStream && el.srcObject !== selfStream) el.srcObject = selfStream;
            }}
            autoPlay
            playsInline
            muted
            className={cn("aspect-video w-full object-cover", camOn ? "scale-x-[-1]" : "opacity-0")}
          />
          {!camOn ? (
            <span className="absolute inset-0 grid place-items-center">
              <span className="grid size-12 place-items-center rounded-full bg-white/10 text-sm font-semibold text-white">
                {initials(name) || <UserRound className="size-5" />}
              </span>
            </span>
          ) : null}
          {sharing ? (
            <span className="absolute inset-0 grid place-items-center bg-black/70">
              <span className="flex items-center gap-2 text-xs font-medium text-white/80">
                <MonitorUp className="size-4 text-emerald-400" /> Your screen is showing instead of your camera
              </span>
            </span>
          ) : null}
          <span className="absolute bottom-2 left-2 rounded-md bg-black/60 px-2 py-0.5 text-[11px] text-white">You{micOn ? "" : " · muted"}</span>
        </div>
      </div>

      {control ? (
        <div
          className={cn(
            "absolute inset-y-0 right-0 z-20 w-full max-w-md border-l border-white/10 shadow-[-20px_0_50px_rgba(0,0,0,0.45)] transition-transform duration-200",
            panelOpen ? "translate-x-0" : "translate-x-full",
          )}
          aria-hidden={!panelOpen}
          data-call-remote
        >
          {panelOpen ? (
            <CallRemotePanel
              memberId={control.memberId}
              memberName={control.memberName}
              phone={control.phone}
              onClose={() => setPanelOpen(false)}
            />
          ) : null}
        </div>
      ) : null}

      {notice ? (
        <p className="mx-3 mb-2 rounded-lg bg-white/10 px-3 py-1.5 text-center text-[11px] text-white/80">{notice}</p>
      ) : null}

      {soundBlocked ? (
        <button
          type="button"
          onClick={() => {
            setSoundBlocked(false);
            void document.querySelectorAll("video").forEach((v) => v.play().catch(() => null));
          }}
          className="mx-3 mb-2 flex w-[calc(100%-1.5rem)] items-center justify-center gap-1.5 rounded-lg bg-amber-400/20 px-3 py-1.5 text-[11px] font-semibold text-amber-200"
        >
          <Volume2 className="size-3.5" /> Tap to turn the sound on
        </button>
      ) : null}

      <div className="flex items-start justify-center gap-3 border-t border-white/10 px-3 py-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom))] sm:gap-5">
        <ControlButton
          label={micOn ? "Mute" : "Unmute"}
          icon={micOn ? <Mic className="size-5" /> : <MicOff className="size-5" />}
          onClick={toggleMic}
          title="Microphone (M)"
          danger={!micOn}
        />
        <ControlButton
          label={camOn ? "Camera off" : "Camera on"}
          icon={camOn ? <Camera className="size-5" /> : <CameraOff className="size-5" />}
          onClick={toggleCam}
          title="Camera (V)"
          danger={!camOn}
        />
        {canShare ? (
          <ControlButton
            label={sharing ? "Stop sharing" : "Share screen"}
            icon={sharing ? <ScreenShareOff className="size-5" /> : <ScreenShare className="size-5" />}
            onClick={() => void (sharing ? stopScreen() : startScreen())}
            title="Share your screen (S)"
            active={sharing}
          />
        ) : null}
        {control ? (
          <ControlButton
            label="Control PC"
            icon={<MonitorSmartphone className="size-5" />}
            onClick={() => setPanelOpen((v) => !v)}
            title="Take control of their computer"
            active={panelOpen}
          />
        ) : null}
        <button
          type="button"
          onClick={hangUp}
          className="ml-1 inline-flex h-12 items-center gap-2 rounded-full bg-rose-600 px-5 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(225,29,72,0.35)] transition hover:bg-rose-700"
        >
          <PhoneOff className="size-4" /> Leave
        </button>
      </div>

      <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-white/5 px-3 py-1.5 text-[10px] text-slate-400">
        <span>
          <kbd className="rounded bg-white/10 px-1 font-sans">M</kbd> mute
        </span>
        <span>
          <kbd className="rounded bg-white/10 px-1 font-sans">V</kbd> camera
        </span>
        {canShare ? (
          <span>
            <kbd className="rounded bg-white/10 px-1 font-sans">S</kbd> share screen
          </span>
        ) : null}
        <span>Nothing is recorded. Keep this tab open.</span>
      </p>
    </div>
  );
}
