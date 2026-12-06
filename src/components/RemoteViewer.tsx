"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MousePointer2, Power, Send, Wifi, WifiOff } from "lucide-react";
import { toast } from "./Toast";
import { rtcConfig } from "@/lib/rtc-config";
import { cn } from "@/lib/utils";

const roomFor = (token: string) => `sup-${token.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60)}`;

/**
 * The owner's window into the teammate's screen — a plain browser tab, no download.
 *
 * The teammate's page publishes their screen over WebRTC; this side plays it and sends back
 * pointer positions and short notes, which appear as an overlay on their screen. They keep
 * the keyboard and mouse: a browser cannot drive someone else's computer, so this is
 * "watch and guide" rather than "take over".
 */
export default function RemoteViewer({
  token,
  memberName,
  note,
  ownerName,
}: {
  token: string;
  memberName: string;
  note: string;
  ownerName: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const peerIdRef = useRef("");
  const sinceRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [live, setLive] = useState(false);
  const [relay, setRelay] = useState<{ seq: number; src: string } | null>(null);
  const [retried, setRetried] = useState(0);
  const [hostHere, setHostHere] = useState(false);
  const [ended, setEnded] = useState(false);
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    peerIdRef.current ||= `view-${crypto.randomUUID().slice(0, 8)}`;
  }, []);

  const signal = useCallback(
    async (payload: Record<string, unknown>) => {
      await fetch("/api/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room: roomFor(token), peer: peerIdRef.current, ...payload }),
      }).catch(() => undefined);
    },
    [token],
  );

  useEffect(() => {
    let stopped = false;
    const start = async () => {
      await signal({ action: "join", name: "Owner" });
      const poll = async () => {
        if (stopped) return;
        try {
          const res = await fetch(
            `/api/call?room=${encodeURIComponent(roomFor(token))}&peer=${encodeURIComponent(peerIdRef.current)}&since=${sinceRef.current}`,
            { cache: "no-store" },
          );
          if (res.status === 404 || res.status === 410) {
            setEnded(true);
            return;
          }
          if (res.ok) {
            const data = (await res.json()) as {
              seq: number;
              peers: { id: string; name: string }[];
              messages: { seq: number; from: string; kind: string; data: unknown }[];
            };
            sinceRef.current = data.seq;
            const others = data.peers.filter((p) => p.id !== peerIdRef.current);
            setHostHere(others.some((p) => p.id.startsWith("host")));

            for (const m of data.messages) {
              if (m.from === peerIdRef.current) continue;
              if (m.kind === "offer") {
                pcRef.current?.close();
                const config = await rtcConfig();
                const pc = new RTCPeerConnection(config);
                pcRef.current = pc;
                pc.ontrack = (e) => {
                  const [stream] = e.streams;
                  if (videoRef.current && stream) {
                    videoRef.current.srcObject = stream;
                    void videoRef.current.play().catch(() => undefined);
                  }
                  setLive(true);
                };
                pc.onicecandidate = (e) => {
                  if (e.candidate) void signal({ action: "signal", kind: "ice", data: e.candidate.toJSON() });
                };
                pc.onconnectionstatechange = () => {
                  if (["failed", "closed", "disconnected"].includes(pc.connectionState)) setLive(false);
                };
                await pc.setRemoteDescription(m.data as RTCSessionDescriptionInit).catch(() => undefined);
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                await signal({ action: "signal", kind: "answer", data: { type: answer.type, sdp: answer.sdp } });
              } else if (m.kind === "ice" && pcRef.current) {
                await pcRef.current.addIceCandidate(m.data as RTCIceCandidateInit).catch(() => undefined);
              }
            }
          }
        } catch {
          // keep polling
        }
        if (!stopped) timerRef.current = setTimeout(poll, 1200);
      };
      await poll();
    };
    void start();
    return () => {
      stopped = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      pcRef.current?.close();
      pcRef.current = null;
      void signal({ action: "leave" });
    };
  }, [signal, token]);

  /**
   * Fallback pictures. The teammate's browser also uploads still frames over HTTPS; if the
   * direct line has not produced a track yet, showing those beats a black rectangle. The
   * WebRTC attempt keeps running and takes over the moment it connects.
   */
  useEffect(() => {
    let stopped = false;
    let seq = 0;
    const tick = async () => {
      if (stopped) return;
      try {
        const res = await fetch(`/api/live/pull/${token}?since=${seq}`, { cache: "no-store" });
        if (res.ok) {
          const d = (await res.json()) as { changed?: boolean; seq?: number; jpeg?: string };
          if (d.changed && d.jpeg) {
            seq = d.seq ?? seq;
            setRelay({ seq, src: `data:image/jpeg;base64,${d.jpeg}` });
          }
        }
      } catch {
        // ignore
      }
      if (!stopped) setTimeout(tick, 420);
    };
    void tick();
    return () => {
      stopped = true;
    };
  }, [token]);

  // If the direct line is not up after a few seconds, ask the browser for a fresh offer once.
  useEffect(() => {
    if (live || ended) return;
    const t = setTimeout(async () => {
      setRetried((n) => n + 1);
      await signal({ action: "join", name: "Owner" });
    }, 7000);
    return () => clearTimeout(t);
  }, [ended, live, retried, signal]);

  // If the teammate (or another tab) closes the request, stop showing anything useful.
  useEffect(() => {
    let stopped = false;
    const check = async () => {
      try {
        const res = await fetch(`/api/support/session/${token}`, { cache: "no-store" });
        if (res.ok) {
          const d = (await res.json()) as { view?: { status?: string } };
          if (d.view?.status === "ended" || d.view?.status === "expired") {
            setEnded(true);
            setLive(false);
            pcRef.current?.close();
            pcRef.current = null;
          }
        }
      } catch {
        // ignore
      }
      if (!stopped) setTimeout(check, 5000);
    };
    void check();
    return () => {
      stopped = true;
    };
  }, [token]);

  async function stop() {
    const res = await fetch(`/api/support/session/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stop: true }),
    });
    if (res.ok) {
      setEnded(true);
      setLive(false);
      toast("Session closed — their screen is no longer shared", "success");
    } else {
      toast("Couldn't close the session", "error");
    }
  }

  /** Point at something: normalised coordinates, drawn on their screen for a few seconds. */
  function point(e: React.MouseEvent<HTMLElement>) {
    if (ended) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    void signal({ action: "signal", kind: "note", data: { type: "pointer", x, y } });
  }

  async function sendNote(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    await signal({ action: "signal", kind: "note", data: { type: "text", text: text.slice(0, 200) } });
    setDraft("");
    setSent(true);
    setTimeout(() => setSent(false), 1600);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href="/support"
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
        >
          <ArrowLeft className="size-3.5" /> Support
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">{memberName}&rsquo;s screen</p>
          <p className="truncate text-[11px] text-slate-500">{note || "Remote support"}</p>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1",
            live
              ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
              : relay
                ? "bg-sky-50 text-sky-700 ring-sky-200"
                : "bg-slate-100 text-slate-600 ring-slate-200",
          )}
        >
          {live ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}
          {live ? "Live · direct" : relay ? "Live · relayed" : hostHere ? "Connecting…" : "Waiting for them"}
        </span>
        <button
          type="button"
          onClick={() => void stop()}
          disabled={ended}
          className="inline-flex h-7 items-center gap-1 rounded-lg bg-rose-600 px-2 text-[11px] font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
        >
          <Power className="size-3.5" /> End
        </button>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
        <video
          ref={videoRef}
          muted
          playsInline
          onClick={point}
          className={cn("block max-h-[74vh] w-full cursor-crosshair bg-slate-900", !live && relay && "hidden")}
        />
        {!live && relay && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={relay.src}
            alt="Their screen"
            onClick={point}
            className="block max-h-[74vh] w-full cursor-crosshair object-contain"
          />
        )}
        {!live && !relay && (
          <div className="absolute inset-0 grid place-items-center bg-slate-900/80 px-6 text-center">
            <div>
              <span className="mx-auto grid size-11 place-items-center rounded-xl bg-white/10 text-white/80">
                <MousePointer2 className="size-5" />
              </span>
              <p className="mt-2 text-sm font-semibold text-white">
                {ended ? "Session closed" : hostHere ? "Connecting to their screen…" : "Waiting for their screen"}
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-300">
                {ended
                  ? "Their screen is no longer shared. Ask again from Remote support if you need another look."
                  : `${memberName.split(" ")[0]} opens the WhatsApp link and presses “Share my screen”. It appears here in a second.`}
              </p>
            </div>
          </div>
        )}
      </div>

      <form onSubmit={sendNote} className="flex flex-wrap items-center gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Tell ${memberName.split(" ")[0]} what to click — it shows on their screen`}
          className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 text-xs outline-none focus:border-brand-500"
        />
        <button
          type="submit"
          disabled={!draft.trim() || ended}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
        >
          <Send className="size-3.5" /> {sent ? "Sent" : "Show on their screen"}
        </button>
      </form>

      <p className="text-[11px] leading-relaxed text-slate-500">
        Click anywhere on the picture to point at it — a red marker appears on their screen. They keep their own mouse
        and keyboard: a browser can&rsquo;t press keys on someone else&rsquo;s computer, so they make the clicks.
        {relay && !live ? " The picture is coming through the relay (a couple of frames a second) — that means their network blocked the direct line, not that the session failed." : ""}
      </p>
    </div>
  );
}
