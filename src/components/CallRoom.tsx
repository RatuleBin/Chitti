"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Loader2, MessageSquareText, Mic, MicOff, Monitor, MonitorOff, PhoneOff, Video } from "lucide-react";
import { Avatar, Pill, btn } from "./ui";
import { cn } from "@/lib/utils";

type CallTeammate = { id: number; name: string; role: string; department: string };

const clock = (secs: number) =>
  `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;

/**
 * A plain room for your own calls: camera and mic check, screen share, and a
 * one-tap jump into that teammate's WhatsApp thread. No bots in the call.
 */
export default function CallRoom({
  teammates,
  initialMemberId,
  ownerName,
}: {
  teammates: CallTeammate[];
  initialMemberId?: number;
  ownerName: string;
}) {
  const [selectedId, setSelectedId] = useState<number | null>(
    initialMemberId && teammates.some((t) => t.id === initialMemberId)
      ? initialMemberId
      : (teammates[0]?.id ?? null),
  );
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const shareRef = useRef<MediaStream | null>(null);
  const warmRef = useRef<Promise<MediaStream | null> | null>(null);

  const selected = teammates.find((t) => t.id === selectedId) ?? null;

  const stopAll = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    shareRef.current?.getTracks().forEach((t) => t.stop());
    shareRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setJoined(false);
    setSharing(false);
    setElapsed(0);
  }, []);

  useEffect(() => () => stopAll(), [stopAll]);

  /**
   * Browsers always need one "Allow" click for camera and mic, so ask for both the
   * moment the room opens instead of on Join. After that the browser remembers the
   * permission and every later call starts with no prompt at all.
   */
  const warmDevices = useCallback(async (): Promise<MediaStream | null> => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("This browser cannot access the camera. Try Chrome, Edge or Safari over https.");
      return null;
    }
    if (streamRef.current) return streamRef.current;
    if (warmRef.current) return warmRef.current;
    const attempt = navigator.mediaDevices
      .getUserMedia({ video: true, audio: true })
      .then((stream) => {
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
        setMicOn(stream.getAudioTracks()[0]?.enabled ?? true);
        setCamOn(stream.getVideoTracks()[0]?.enabled ?? true);
        setError(null);
        return stream;
      })
      .catch((err: unknown) => {
        const name = err instanceof Error ? err.name : "";
        setError(
          name === "NotAllowedError"
            ? "Camera and microphone are blocked. Click the camera icon in the address bar, allow both, then reload this page. It only asks once."
            : name === "NotFoundError"
              ? "No camera or microphone was found on this device."
              : "Could not open the camera or microphone. Check that no other app is using them.",
        );
        return null;
      })
      .finally(() => {
        warmRef.current = null;
      });
    warmRef.current = attempt;
    return attempt;
  }, []);

  useEffect(() => {
    if (!teammates.length) return;
    // Try silently first; the browser only prompts when permission was never granted.
    let cancelled = false;
    void (async () => {
      try {
        const perms = navigator.permissions;
        const [cam, mic] = await Promise.all([
          perms?.query({ name: "camera" as PermissionName }).catch(() => null),
          perms?.query({ name: "microphone" as PermissionName }).catch(() => null),
        ]);
        if (cancelled) return;
        if (cam?.state === "denied" && mic?.state === "denied") {
          setError("Camera and microphone are blocked for this site. Allow them from the address bar, then reload.");
          return;
        }
        await warmDevices();
      } catch {
        await warmDevices();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [teammates.length, warmDevices]);

  useEffect(() => {
    if (!joined) return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [joined]);

  async function join() {
    setJoining(true);
    setError(null);
    try {
      const stream = streamRef.current ?? (await warmDevices());
      if (!stream) return;
      if (videoRef.current && videoRef.current.srcObject !== stream) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setMicOn(stream.getAudioTracks()[0]?.enabled ?? true);
      setCamOn(stream.getVideoTracks()[0]?.enabled ?? true);
      setJoined(true);
    } finally {
      setJoining(false);
    }
  }

  function toggleMic() {
    const track = streamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMicOn(track.enabled);
  }

  function toggleCam() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCamOn(track.enabled);
  }

  async function toggleShare() {
    if (sharing) {
      shareRef.current?.getTracks().forEach((t) => t.stop());
      shareRef.current = null;
      setSharing(false);
      if (videoRef.current && streamRef.current) videoRef.current.srcObject = streamRef.current;
      return;
    }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true });
      shareRef.current = display;
      if (videoRef.current) videoRef.current.srcObject = display;
      setSharing(true);
      display.getVideoTracks()[0]?.addEventListener("ended", () => {
        shareRef.current = null;
        setSharing(false);
        if (videoRef.current && streamRef.current) videoRef.current.srcObject = streamRef.current;
      });
    } catch {
      setError("Screen sharing was cancelled.");
    }
  }

  if (!teammates.length) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <div className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-400">
          <Video className="size-5" />
        </div>
        <p className="mt-3 text-sm font-semibold text-slate-900">No teammates yet</p>
        <p className="mt-1 text-xs text-slate-500">Add real people on the Team page to start a call.</p>
        <Link href="/team" className={cn(btn.primary, "mt-4")}>
          Go to Team
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="relative overflow-hidden rounded-2xl bg-slate-950 shadow-lg ring-1 ring-slate-900/10">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={cn("aspect-video w-full bg-slate-950 object-cover", !joined && "opacity-60")}
          />
          {!joined && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/55 px-6 text-center">
              <div className="grid size-14 place-items-center rounded-2xl bg-white/10 text-white">
                <Video className="size-6" />
              </div>
              <p className="text-sm font-medium text-white">
                {selected ? `Call ${selected.name}` : "Pick a teammate"}
              </p>
              <p className="max-w-sm text-xs leading-relaxed text-slate-300">
                {error
                  ? error
                  : "Camera and mic are already on. Join starts the call instantly, then open the WhatsApp thread to talk."}
              </p>
              <div className="pointer-events-auto flex items-center gap-2">
                <button type="button" onClick={() => void join()} disabled={joining} className={cn(btn.primary, "mt-1")}>
                  {joining ? <Loader2 className="animate-spin" /> : <Video />} Join call
                </button>
                {error && (
                  <button
                    type="button"
                    onClick={() => void warmDevices()}
                    className={cn(btn.secondary, "mt-1 bg-white/15 text-white ring-white/20 hover:bg-white/25")}
                  >
                    Allow camera and mic
                  </button>
                )}
              </div>
            </div>
          )}

          {joined && (
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-gradient-to-t from-slate-950/85 to-transparent p-4">
              <button
                type="button"
                onClick={toggleMic}
                title={micOn ? "Mute" : "Unmute"}
                className={cn(
                  "grid size-10 place-items-center rounded-full text-white ring-1 transition",
                  micOn ? "bg-white/15 ring-white/20 hover:bg-white/25" : "bg-rose-600 ring-rose-400/60 hover:bg-rose-500",
                )}
              >
                {micOn ? <MicB /> : <MicC />}
              </button>
              <button
                type="button"
                onClick={toggleCam}
                title={camOn ? "Turn camera off" : "Turn camera on"}
                className={cn(
                  "grid size-10 place-items-center rounded-full text-white ring-1 transition",
                  camOn ? "bg-white/15 ring-white/20 hover:bg-white/25" : "bg-rose-600 ring-rose-400/60 hover:bg-rose-500",
                )}
              >
                {camOn ? <Cam /> : <CamOff />}
              </button>
              <button
                type="button"
                onClick={() => void toggleShare()}
                title={sharing ? "Stop sharing" : "Share screen"}
                className={cn(
                  "grid size-10 place-items-center rounded-full text-white ring-1 transition",
                  sharing ? "bg-emerald-600 ring-emerald-400/60 hover:bg-emerald-500" : "bg-white/15 ring-white/20 hover:bg-white/25",
                )}
              >
                {sharing ? <MonOff /> : <Mon />}
              </button>
              <button
                type="button"
                onClick={stopAll}
                title="End call"
                className="grid size-10 place-items-center rounded-full bg-rose-600 text-white ring-1 ring-rose-400/60 transition hover:bg-rose-500"
              >
                <PhoneOff className="size-4" />
              </button>
            </div>
          )}

          {joined && (
            <div className="absolute left-3 top-3 flex items-center gap-2">
              <Pill className="bg-slate-950/70 text-white ring-white/20">
                <span className="size-1.5 rounded-full bg-emerald-400" /> Live · {clock(elapsed)}
              </Pill>
              {sharing && <Pill className="bg-emerald-600/85 text-white ring-emerald-300/40">Sharing screen</Pill>}
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Teammate</label>
            <select
              value={selectedId ?? ""}
              onChange={(e) => setSelectedId(Number(e.target.value))}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 outline-none focus:border-emerald-400"
            >
              {teammates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          {selected && (
            <div className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5">
              <Avatar name={selected.name} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">{selected.name}</p>
                <p className="truncate text-xs text-slate-500">{selected.role || selected.department}</p>
              </div>
            </div>
          )}

          <div className="grid gap-2">
            <Link href={selected ? `/messages?member=${selected.id}` : "/messages"} className={btn.primary}>
              <MessageSquareText /> Open WhatsApp thread{selected ? ` with ${selected.name.split(" ")[0]}` : ""}
            </Link>
            <Link href={selected ? `/team/${selected.id}` : "/team"} className={btn.secondary}>
              View {selected ? selected.name.split(" ")[0] : "team"}&apos;s profile
            </Link>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
            You are {ownerName ? ownerName : "the owner"}. This room is just your camera and mic, nothing is recorded or sent anywhere.
          </p>

          {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}
        </div>
      </div>
    </div>
  );
}

const MicB = () => <Mic className="size-4" />;
const MicC = () => <MicOff className="size-4" />;
const Cam = () => <Camera className="size-4" />;
const CamOff = () => <CameraOff className="size-4" />;
const Mon = () => <Monitor className="size-4" />;
const MonOff = () => <MonitorOff className="size-4" />;
