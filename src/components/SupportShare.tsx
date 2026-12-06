"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, MonitorUp, ShieldCheck, Square, TriangleAlert, Wifi, WifiOff } from "lucide-react";
import { rtcConfig } from "@/lib/rtc-config";
import { cn } from "@/lib/utils";

/**
 * The teammate's side of remote support — inside the browser, nothing to install.
 *
 * They press one button, the browser asks which screen/window to share, and the owner sees it
 * live in the dashboard. The owner can point at things and send a one-line instruction; those
 * arrive here as an overlay. The teammate keeps control of their own mouse and keyboard.
 */

export const supportRoom = (token: string) => `sup-${token.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60)}`;

type Note = { type: "pointer"; x: number; y: number } | { type: "text"; text: string };

export default function SupportShare({
  token,
  owner,
  onStop,
}: {
  token: string;
  owner: string;
  onStop: () => void;
}) {
  const [phase, setPhase] = useState<"idle" | "starting" | "live">("idle");
  const [error, setError] = useState<string | null>(null);
  const [watchers, setWatchers] = useState(0);
  const [transport, setTransport] = useState<"p2p" | "relay" | "none">("none");
  const relayRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lostRef = useRef(0);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const clearTimers = useRef<{ pointer?: ReturnType<typeof setTimeout>; note?: ReturnType<typeof setTimeout> }>({});

  const videoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const peerIdRef = useRef("");
  const sinceRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const makingOffer = useRef(false);

  useEffect(() => {
    peerIdRef.current ||= `host-${crypto.randomUUID().slice(0, 8)}`;
  }, []);

  const signal = useCallback(
    async (payload: Record<string, unknown>) => {
      await fetch("/api/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room: supportRoom(token), peer: peerIdRef.current, ...payload }),
      }).catch(() => undefined);
    },
    [token],
  );

  const teardown = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void signal({ action: "leave" });
    if (relayRef.current) clearInterval(relayRef.current);
    relayRef.current = null;
    setTransport("none");
    setPhase("idle");
    setWatchers(0);
    setPointer(null);
    setNote(null);
  }, [signal]);

  /** Slow but unstoppable: 2.5 stills a second over plain HTTPS, straight to this server. */
  const startRelay = useCallback(() => {
    if (relayRef.current) return;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    setTransport((t) => (t === "p2p" ? t : "relay"));
    relayRef.current = setInterval(() => {
      const video = videoRef.current;
      if (!video || !ctx || video.readyState < 2) return;
      if (document.visibilityState === "hidden") return;
      const maxW = 1280;
      const scale = Math.min(1, maxW / (video.videoWidth || maxW));
      canvas.width = Math.round((video.videoWidth || 640) * scale);
      canvas.height = Math.round((video.videoHeight || 360) * scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const jpeg = canvas.toDataURL("image/jpeg", 0.55).split(",")[1] ?? "";
      if (!jpeg) return;
      void fetch("/api/live/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, jpeg, w: video.videoWidth || canvas.width, h: video.videoHeight || canvas.height }),
      })
        .then((res) => {
          if (res.status === 410) teardown();
        })
        .catch(() => undefined);
    }, 400);
  }, [teardown, token]);

  const stopRelay = useCallback(() => {
    if (relayRef.current) clearInterval(relayRef.current);
    relayRef.current = null;
    setTransport((t) => (t === "relay" ? "none" : t));
  }, []);

  const start = useCallback(async () => {
    setError(null);
    setPhase("starting");
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      const [track] = stream.getVideoTracks();
      track?.addEventListener("ended", () => {
        teardown();
        onStop();
      });

      await signal({ action: "join", name: "Screen" });
      setPhase("live");
      startRelay();

      const poll = async () => {
        try {
          const res = await fetch(
            `/api/call?room=${encodeURIComponent(supportRoom(token))}&peer=${encodeURIComponent(peerIdRef.current)}&since=${sinceRef.current}`,
            { cache: "no-store" },
          );
          if (!res.ok) return;
          const data = (await res.json()) as {
            seq: number;
            peers: { id: string; name: string }[];
            messages: { seq: number; from: string; kind: string; data: unknown }[];
          };
          sinceRef.current = data.seq;
          const others = data.peers.filter((p) => p.id !== peerIdRef.current);
          setWatchers(others.filter((p) => p.id.startsWith("view")).length);

          for (const m of data.messages) {
            if (m.from === peerIdRef.current) continue;
            if (m.kind === "answer" && pcRef.current) {
              const answer = m.data as RTCSessionDescriptionInit;
              if (pcRef.current.signalingState === "have-local-offer") {
                await pcRef.current.setRemoteDescription(answer).catch(() => undefined);
              }
            } else if (m.kind === "ice" && pcRef.current) {
              await pcRef.current.addIceCandidate(m.data as RTCIceCandidateInit).catch(() => undefined);
            } else if (m.kind === "note") {
              const n = m.data as Note;
              if (n.type === "pointer") {
                setPointer({ x: n.x, y: n.y });
                clearTimeout(clearTimers.current.pointer);
                clearTimers.current.pointer = setTimeout(() => setPointer(null), 4000);
              } else if (n.type === "text") {
                setNote(n.text);
                clearTimeout(clearTimers.current.note);
                clearTimers.current.note = setTimeout(() => setNote(null), 15000);
              }
            }
          }

          // Someone opened the viewer and is waiting: offer the screen to them.
          const wantsViewer = others.some((p) => p.id.startsWith("view"));
          if (wantsViewer && !pcRef.current && !makingOffer.current && lostRef.current < 4) {
            makingOffer.current = true;
            const config = await rtcConfig();
            const pc = new RTCPeerConnection(config);
            pcRef.current = pc;
            for (const t of stream.getTracks()) pc.addTrack(t, stream);
            pc.onicecandidate = (e) => {
              if (e.candidate) void signal({ action: "signal", kind: "ice", data: e.candidate.toJSON() });
            };
            pc.onconnectionstatechange = () => {
              if (pc.connectionState === "connected") {
                setTransport("p2p");
                stopRelay();
                lostRef.current = 0;
                return;
              }
              if (["failed", "closed", "disconnected"].includes(pc.connectionState)) {
                lostRef.current += 1;
                pcRef.current?.close();
                pcRef.current = null;
                makingOffer.current = false;
                setTransport("none");
                // A relay frame is better than a blank screen while a new offer is prepared.
                startRelay();
              }
            };
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await signal({ action: "signal", kind: "offer", data: { type: offer.type, sdp: offer.sdp } });
            makingOffer.current = false;
          }
          if (!wantsViewer && pcRef.current) {
            pcRef.current.close();
            pcRef.current = null;
          }
        } catch {
          // keep polling
        }
      };
      await poll();
      timerRef.current = setInterval(poll, 1200);
    } catch (err) {
      const name = (err as DOMException)?.name ?? "";
      setPhase("idle");
      setError(
        name === "NotAllowedError"
          ? "You cancelled the screen picker. Press the button again and choose what to share."
          : name === "NotSupportedError"
            ? "This browser cannot share a screen. Chrome, Edge or Safari on desktop can."
            : "The screen could not be captured. Reload the page and try again.",
      );
    }
  }, [onStop, signal, startRelay, stopRelay, teardown, token]);

  const stop = useCallback(() => {
    teardown();
    onStop();
  }, [onStop, teardown]);

  useEffect(() => () => {
    pcRef.current?.close();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  return (
    <div className="mt-4">
      {phase !== "live" ? (
        <>
          <button
            type="button"
            onClick={() => void start()}
            disabled={phase === "starting"}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
          >
            {phase === "starting" ? <Loader2 className="size-4 animate-spin" /> : <MonitorUp className="size-4" />}
            {phase === "starting" ? "Opening the screen picker…" : "Share my screen"}
          </button>
          <p className="mt-2 text-center text-[11px] text-slate-500">
            Nothing to install. Your browser asks which screen to share, and you can stop it at any moment.
          </p>
          {error && (
            <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> {error}
            </p>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
              <Wifi className="size-3" /> Sharing now
            </span>
            <span className="text-[11px] text-slate-500">
              {watchers > 0 ? `${owner} is watching` : `Waiting for ${owner} to open the screen…`}
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1",
                transport === "p2p"
                  ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                  : transport === "relay"
                    ? "bg-sky-50 text-sky-700 ring-sky-200"
                    : "bg-slate-100 text-slate-600 ring-slate-200",
              )}
            >
              {transport === "p2p" ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}
              {transport === "p2p" ? "Direct" : transport === "relay" ? "Relayed" : "Connecting"}
            </span>
            <button
              type="button"
              onClick={stop}
              className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-600 px-2.5 text-xs font-semibold text-white transition hover:bg-rose-700"
            >
              <Square className="size-3.5" /> Stop sharing
            </button>
          </div>

          <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
            <video ref={videoRef} muted playsInline className="block w-full" />
            {pointer && (
              <span
                className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${pointer.x * 100}%`, top: `${pointer.y * 100}%` }}
              >
                <span className="block size-6 animate-ping rounded-full bg-rose-500/40" />
                <span className="absolute inset-0 m-auto block size-3 rounded-full bg-rose-500 ring-2 ring-white" />
              </span>
            )}
            {note && (
              <p className="absolute inset-x-2 bottom-2 rounded-lg bg-slate-900/85 px-3 py-2 text-xs text-white">
                <span className="font-semibold">{owner}: </span>
                {note}
              </p>
            )}
          </div>
          <p className="flex items-start gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
            {owner} sees the screen you picked and can point at it — you keep using your own mouse and keyboard.
          </p>
        </div>
      )}
      <span className={cn("hidden", phase === "live" && watchers > 0 && "block")} />
    </div>
  );
}
