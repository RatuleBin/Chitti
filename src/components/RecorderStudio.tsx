"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Circle,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Pencil,
  Play,
  Search,
  Share2,
  Square,
  Trash2,
  Upload,
  UserRound,
  Video as VideoIcon,
  VideoOff,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "./Toast";
import { useDialogDismiss } from "./useDialogDismiss";
import { btn, inputCls } from "./ui";
import { cn } from "@/lib/utils";

export type RecordingRow = {
  id: string;
  name: string;
  durationSec: number;
  sizeBytes: number;
  createdAt: string;
  shareToken?: string | null;
  sharedAt?: string | null;
  views?: number;
  mime?: string;
  memberId?: number | null;
};

const fmtDuration = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
    : `${m}:${String(r).padStart(2, "0")}`;
};

const fmtSize = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

type Phase = "idle" | "arming" | "recording" | "paused" | "review" | "saving";

export default function RecorderStudio({
  initial,
  members = [],
}: {
  initial: RecordingRow[];
  members?: Array<{ id: number; name: string }>;
}) {
  const [recordings, setRecordings] = useState<RecordingRow[]>(initial);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [withScreen, setWithScreen] = useState(true);
  const [withCamera, setWithCamera] = useState(true);
  const [withMic, setWithMic] = useState(true);
  const [micIssue, setMicIssue] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const testRef = useRef<{ stream: MediaStream | null; ctx: AudioContext | null; raf: number | null }>({
    stream: null,
    ctx: null,
    raf: null,
  });
  const [withSystemAudio, setWithSystemAudio] = useState(false);
  const [previewUrlState, setPreviewUrlState] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [player, setPlayer] = useState<RecordingRow | null>(null);
  const [saved, setSaved] = useState<RecordingRow | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [clipExt, setClipExt] = useState("webm");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest" | "longest" | "largest">("newest");
  const [prefsReady, setPrefsReady] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveRef = useRef<HTMLVideoElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamsRef = useRef<MediaStream[]>([]);
  const blobRef = useRef<Blob | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const drawLoopRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const secondsRef = useRef(0);

  useDialogDismiss(player !== null, () => setPlayer(null));

  // Deep link from ⌘K or a bookmarked URL: /recordings?play=<id>
  useEffect(() => {
    void Promise.resolve().then(() => {
      const play = new URLSearchParams(window.location.search).get("play");
      if (!play) return;
      const found = initial.find((r) => r.id === play);
      window.history.replaceState(null, "", "/recordings");
      if (found) setPlayer(found);
    });
  }, [initial]);

  const stopTest = useCallback(() => {
    const slot = testRef.current;
    if (slot.raf) cancelAnimationFrame(slot.raf);
    slot.raf = null;
    slot.stream?.getTracks().forEach((t) => t.stop());
    slot.stream = null;
    void slot.ctx?.close().catch(() => undefined);
    slot.ctx = null;
    setMicLevel(0);
    setTesting(false);
  }, []);

  /** Shows a live level for five seconds so "is my microphone working?" is answerable before recording. */
  const testMic = useCallback(async () => {
    setMicIssue(null);
    setTesting(true);
    const slot = testRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      slot.stream = stream;
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) throw new Error("no audio support");
      const ctx = new Ctor();
      slot.ctx = ctx;
      if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const started = Date.now();
      const loop = () => {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
        setMicLevel(Math.min(1, peak * 2.2));
        if (Date.now() - started < 5000) slot.raf = requestAnimationFrame(loop);
        else stopTest();
      };
      slot.raf = requestAnimationFrame(loop);
    } catch (err) {
      const name = (err as DOMException)?.name ?? "";
      setMicIssue(
        name === "NotAllowedError"
          ? "The browser blocked the microphone. Click the padlock in the address bar, allow the microphone, then record again."
          : name === "NotReadableError" || name === "AbortError"
            ? "Another app is using the microphone. Close it (Zoom, Teams, the Windows recorder) and test again."
            : "No microphone was found on this computer.",
      );
      stopTest();
    }
  }, [stopTest]);

  useEffect(() => () => stopTest(), [stopTest]);

  const stopEverything = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    if (drawLoopRef.current) clearInterval(drawLoopRef.current);
    drawLoopRef.current = null;
    if (liveRef.current) liveRef.current.srcObject = null;
    for (const stream of streamsRef.current) stream.getTracks().forEach((t) => t.stop());
    streamsRef.current = [];
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
  }, []);

  useEffect(() => () => stopEverything(), [stopEverything]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  // Remember which sources were used last time — nobody wants to re-pick every recording.
  useEffect(() => {
    void Promise.resolve().then(() => {
      try {
        const raw = window.localStorage.getItem("chitti:recorder:v2");
        if (raw) {
          const prefs = JSON.parse(raw) as Record<string, unknown>;
          if (typeof prefs.screen === "boolean") setWithScreen(prefs.screen);
          if (typeof prefs.camera === "boolean") setWithCamera(prefs.camera);
          if (typeof prefs.mic === "boolean") setWithMic(prefs.mic);
          if (typeof prefs.system === "boolean") setWithSystemAudio(prefs.system);
        }
      } catch {
        // ignore a broken preference blob
      }
      setPrefsReady(true);
    });
  }, []);

  useEffect(() => {
    if (!prefsReady) return;
    try {
      window.localStorage.setItem(
        "chitti:recorder:v2",
        JSON.stringify({ screen: withScreen, camera: withCamera, mic: withMic, system: withSystemAudio }),
      );
    } catch {
      // storage may be blocked — preferences are a nicety, not a requirement
    }
  }, [prefsReady, withScreen, withCamera, withMic, withSystemAudio]);

  function reset() {
    stopEverything();
    if (previewUrlState) URL.revokeObjectURL(previewUrlState);
    setPreviewUrlState(null);
    blobRef.current = null;
    setPhase("idle");
    setSeconds(0);
    secondsRef.current = 0;
    setTitle("");
    setError(null);
  }

  const pickMime = () => {
    const candidates = [
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ];
    for (const type of candidates) {
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type)) return type;
    }
    return "";
  };

  const friendly = (err: unknown) => {
    const e = err as DOMException | undefined;
    const name = e?.name ?? "";
    if (name === "NotAllowedError") return "Screen sharing was cancelled or blocked. Press record and choose a screen.";
    if (name === "NotSupportedError" || name === "TypeError")
      return "This browser cannot capture that source. Try Chrome or Edge on desktop.";
    if (name === "NotReadableError") return "Windows blocked the capture. Close other screen-sharing apps and retry.";
    if (name === "InvalidStateError") return "Another capture is already running in this tab.";
    return e?.message || (err instanceof Error ? err.message : "Could not start the recording.");
  };

  async function start() {
    setError(null);
    setNotice(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices) {
      setError("This browser cannot capture screen or camera. Try Chrome, Edge or Safari on desktop.");
      return;
    }
    setPhase("arming");
    try {
      const streams: MediaStream[] = [];
      const warnings: string[] = [];
      let screenStream: MediaStream | null = null;
      let camStream: MediaStream | null = null;
      let micStream: MediaStream | null = null;

      // ---- Microphone first ----
      // Asking for the mic before the screen keeps the permission prompt from being swallowed
      // by the screen picker. A failure is reported, never silently switched off.
      if (withMic) {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
          for (const track of micStream.getAudioTracks()) track.enabled = true;
          const [audioTrack] = micStream.getAudioTracks();
          if (audioTrack?.muted) {
            setMicIssue("Windows is muting this microphone. Open Settings → Privacy → Microphone and allow the browser.");
          } else {
            setMicIssue(null);
          }
          streams.push(micStream);
        } catch (err) {
          const name = (err as DOMException)?.name ?? "";
          const reason =
            name === "NotAllowedError"
              ? "the browser blocked it — click the padlock in the address bar and allow the microphone"
              : name === "NotReadableError" || name === "AbortError"
                ? "another app is holding it — close Zoom/Teams or the Windows sound recorder, then record again"
                : name === "NotFoundError"
                  ? "no microphone was found on this computer"
                  : "it could not start";
          setMicIssue(`Microphone off — ${reason}.`);
          warnings.push(`Recording without your voice: ${reason}.`);
        }
      }
      // ---- Screen ----
      // Whole-screen capture is the fragile one: asking for audio makes Chrome and
      // Safari reject "Entire screen" on many machines, so audio is only requested
      // when the operator explicitly turns computer sound on.
      if (withScreen) {
        const video = { frameRate: { ideal: 30, max: 30 } };
        try {
          screenStream = await navigator.mediaDevices.getDisplayMedia({ video, audio: withSystemAudio });
        } catch (err) {
          const name = (err as DOMException)?.name ?? "";
          const retryable = withSystemAudio && ["NotSupportedError", "TypeError", "NotReadableError", "InvalidStateError"].includes(name);
          if (!retryable) throw new Error(friendly(err));
          screenStream = await navigator.mediaDevices.getDisplayMedia({ video, audio: false }).catch((err2) => {
            throw new Error(friendly(err2));
          });
          warnings.push("Computer sound was not available for this source, so only your voice is recorded.");
        }
        streams.push(screenStream);
        const [track] = screenStream.getVideoTracks();
        if (track) {
          track.addEventListener("ended", () => {
            // The user pressed the browser's "Stop sharing" button.
            const rec = recorderRef.current;
            if (rec && rec.state !== "inactive") rec.stop();
          });
        }
      }

      // ---- Camera ----
      if (withCamera) {
        try {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: 24 },
            audio: false,
          });
          streams.push(camStream);
        } catch {
          if (!withScreen) throw new Error("Camera permission was blocked. Allow the camera or pick the screen.");
          warnings.push("Camera blocked — recording the screen only.");
          setWithCamera(false);
        }
      }

      if (!screenStream && !camStream) throw new Error("Choose the screen or the camera to record.");


      streamsRef.current = streams;

      // ---- Picture ----
      // Screen only? Record the screen track straight through — no canvas, no
      // animation frames, nothing to freeze when this tab is in the background
      // (which is exactly what happens while recording the whole screen).
      let videoTracks: MediaStreamTrack[] = [];

      if (screenStream && !camStream) {
        videoTracks = screenStream.getVideoTracks();
        // 4K/5K screens otherwise produce enormous files; ask the browser to downscale.
        const [track] = videoTracks;
        if (track?.applyConstraints) {
          await track
            .applyConstraints({ width: { max: 1920 }, height: { max: 1080 } } as MediaTrackConstraints)
            .catch(() => undefined);
        }
      } else {
        const canvas = canvasRef.current;
        if (!canvas) throw new Error("Recorder surface missing, reload the page.");
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas is not available in this browser.");

        const screenVideo = document.createElement("video");
        screenVideo.muted = true;
        screenVideo.playsInline = true;
        const camVideo = document.createElement("video");
        camVideo.muted = true;
        camVideo.playsInline = true;

        if (screenStream) {
          screenVideo.srcObject = new MediaStream(screenStream.getVideoTracks());
          await screenVideo.play().catch(() => undefined);
          await new Promise<void>((resolve) => {
            if (screenVideo.videoWidth) return resolve();
            const timer = setTimeout(resolve, 2500);
            screenVideo.addEventListener(
              "loadedmetadata",
              () => {
                clearTimeout(timer);
                resolve();
              },
              { once: true },
            );
          });
        }

        if (camStream) {
          camVideo.srcObject = new MediaStream(camStream.getVideoTracks());
          await camVideo.play().catch(() => undefined);
          if (!screenStream) {
            await new Promise<void>((resolve) => {
              if (camVideo.videoWidth) return resolve();
              const timer = setTimeout(resolve, 1500);
              camVideo.addEventListener(
                "loadedmetadata",
                () => {
                  clearTimeout(timer);
                  resolve();
                },
                { once: true },
              );
            });
          }
        }

        const srcW = screenVideo.videoWidth || camVideo.videoWidth || 1920;
        const srcH = screenVideo.videoHeight || camVideo.videoHeight || 1080;
        const scale = Math.min(1, 1920 / srcW, 1080 / srcH);
        canvas.width = Math.max(2, Math.round(srcW * scale));
        canvas.height = Math.max(2, Math.round(srcH * scale));

        const drawFrame = () => {
          const { width, height } = canvas;
          if (!width || !height) return;
          ctx.fillStyle = "#0b1220";
          ctx.fillRect(0, 0, width, height);

          if (screenVideo.videoWidth) {
            ctx.drawImage(screenVideo, 0, 0, width, height);
          } else if (camVideo.videoWidth) {
            const fit = Math.min(width / camVideo.videoWidth, height / camVideo.videoHeight);
            const w = camVideo.videoWidth * fit;
            const h = camVideo.videoHeight * fit;
            ctx.drawImage(camVideo, (width - w) / 2, (height - h) / 2, w, h);
          }

          if (camStream && camVideo.videoWidth && screenVideo.videoWidth) {
            const bubble = Math.round(Math.min(width, height) * 0.26);
            const pad = Math.round(bubble * 0.12);
            const x = width - bubble - pad;
            const y = height - bubble - pad;
            ctx.save();
            ctx.beginPath();
            ctx.arc(x + bubble / 2, y + bubble / 2, bubble / 2, 0, Math.PI * 2);
            ctx.closePath();
            ctx.clip();
            const scaleCam = Math.max(bubble / camVideo.videoWidth, bubble / camVideo.videoHeight);
            const dw = camVideo.videoWidth * scaleCam;
            const dh = camVideo.videoHeight * scaleCam;
            ctx.drawImage(camVideo, x + (bubble - dw) / 2, y + (bubble - dh) / 2, dw, dh);
            ctx.restore();
            ctx.beginPath();
            ctx.arc(x + bubble / 2, y + bubble / 2, bubble / 2, 0, Math.PI * 2);
            ctx.strokeStyle = "rgba(255,255,255,0.9)";
            ctx.lineWidth = Math.max(2, bubble * 0.02);
            ctx.stroke();
          }
        };

        drawFrame();
        const loop = () => {
          drawFrame();
          rafRef.current = requestAnimationFrame(loop);
        };
        loop();
        // Browsers throttle requestAnimationFrame hard when the tab is hidden, so a
        // timer keeps the canvas (and the recording) moving while you demo other apps.
        drawLoopRef.current = setInterval(drawFrame, 40);

        videoTracks = canvas.captureStream(30).getVideoTracks();
        if (!videoTracks.length) throw new Error("Could not create a video track from the canvas.");
      }

      // ---- Sound: mic + optional computer audio, mixed into one track ----
      const micTracks = micStream ? micStream.getAudioTracks() : [];
      const systemTracks = screenStream ? screenStream.getAudioTracks() : [];
      const audioTracks: MediaStreamTrack[] = [];
      if (micTracks.length || systemTracks.length) {
        const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtor) {
          const audioCtx = new AudioCtor();
          audioCtxRef.current = audioCtx;
          if (audioCtx.state === "suspended") await audioCtx.resume().catch(() => undefined);
          const destination = audioCtx.createMediaStreamDestination();
          for (const track of [...micTracks, ...systemTracks]) {
            const src = audioCtx.createMediaStreamSource(new MediaStream([track]));
            const gain = audioCtx.createGain();
            gain.gain.value = systemTracks.includes(track) ? 0.7 : 1;
            src.connect(gain).connect(destination);
          }
          audioTracks.push(...destination.stream.getAudioTracks());
        } else {
          audioTracks.push(...micTracks);
        }
      }

      const composed = new MediaStream([...videoTracks, ...audioTracks]);

      // Live preview of exactly what is being written to the file.
      if (liveRef.current) {
        liveRef.current.srcObject = composed;
        await liveRef.current.play().catch(() => undefined);
      }

      const mimeType = pickMime();
      const recorder = new MediaRecorder(composed, mimeType ? { mimeType, videoBitsPerSecond: 4_000_000 } : undefined);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        stopEverything();
        const blob = new Blob(chunks, { type: mimeType || "video/webm" });
        blobRef.current = blob;
        setClipExt(blob.type.includes("mp4") ? "mp4" : "webm");
        setPreviewUrlState(URL.createObjectURL(blob));
        setPhase("review");
        setTitle((prev) => prev || `Screen recording · ${new Date().toLocaleDateString("en-GB")}`);
      };
      recorderRef.current = recorder;
      recorder.start(1000);

      if (warnings.length) setNotice(warnings.join(" "));

      secondsRef.current = 0;
      setSeconds(0);
      timerRef.current = setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
      }, 1000);

      setPhase("recording");
    } catch (err) {
      stopEverything();
      setPhase("idle");
      setError(err instanceof Error ? err.message : "Could not start the recording.");
    }
  }

  function stop() {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }

  function togglePause() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recorder.state === "recording") {
      recorder.pause();
      setPhase("paused");
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
    } else if (recorder.state === "paused") {
      recorder.resume();
      setPhase("recording");
      timerRef.current = setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
      }, 1000);
    }
  }

  /**
   * Uploads the clip in parts. One request per clip would be refused by proxies in front of the
   * app — Nginx allows 1 MB by default, Cloudflare 100 MB — long before the server saw it, which
   * is why a long recording used to fail with "Could not save the recording". Parts stay under
   * those limits while the server still enforces its 400 MB cap on the whole upload.
   *
   * Sizes are tried largest first. Should a proxy refuse a part (an HTML 413 rather than the
   * app's own JSON), the upload restarts in smaller pieces — 900 KB fits under Nginx's default,
   * 400 KB under even stricter proxies — so saving still works on a server whose limit was never
   * raised, just in more requests.
   */
  const UPLOAD_PART_SIZES = [12 * 1024 * 1024, 900 * 1024, 400 * 1024];

  class UploadRefused extends Error {
    constructor(
      message: string,
      readonly status: number,
      /** True when the answer did not come from Chitti itself (a proxy's error page). */
      readonly fromProxy: boolean,
    ) {
      super(message);
    }
  }

  async function uploadInParts(partBytes: number): Promise<RecordingRow> {
    const blob = blobRef.current;
    if (!blob) throw new Error("There is no recording to save.");
    const parts = Math.max(1, Math.ceil(blob.size / partBytes));
    const uploadId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    let recording: RecordingRow | undefined;
    for (let part = 0; part < parts; part++) {
      const slice = blob.slice(part * partBytes, (part + 1) * partBytes);
      const sentBefore = part * partBytes;
      const data = await new Promise<{ status: number; recording?: RecordingRow; error?: string; json: boolean }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/recordings");
        xhr.setRequestHeader("Content-Type", "application/octet-stream");
        xhr.setRequestHeader("x-recording-name", encodeURIComponent(title.trim() || "Untitled recording"));
        xhr.setRequestHeader("x-recording-duration", String(secondsRef.current));
        xhr.setRequestHeader("x-recording-mime", blob.type || "video/webm");
        xhr.setRequestHeader("x-recording-upload-id", uploadId);
        xhr.setRequestHeader("x-recording-parts", String(parts));
        xhr.setRequestHeader("x-recording-part", String(part));
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setUploadPct(Math.min(100, Math.round(((sentBefore + event.loaded) / blob.size) * 100)));
          }
        };
        xhr.onload = () => {
          let parsed: { recording?: RecordingRow; error?: string } = {};
          let json = false;
          try {
            parsed = JSON.parse(xhr.responseText) as { recording?: RecordingRow; error?: string };
            json = true;
          } catch {
            // a proxy error page instead of JSON (for example Nginx's 413)
          }
          resolve({ status: xhr.status, json, ...parsed });
        };
        xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
        xhr.ontimeout = () => reject(new Error("The upload timed out. Try a shorter recording."));
        xhr.send(slice);
      });
      const last = part === parts - 1;
      if (data.status < 200 || data.status >= 300 || (last && !data.recording)) {
        throw new UploadRefused(
          data.error ||
            `The upload was refused (HTTP ${data.status}). Something in front of Chitti — Nginx or the hosting proxy — limits upload size; ask whoever runs the server to allow request bodies of 20 MB.`,
          data.status,
          !data.json,
        );
      }
      recording = data.recording;
    }
    if (!recording) throw new Error("Could not save the recording.");
    return recording;
  }

  async function save() {
    const blob = blobRef.current;
    if (!blob) return;
    setSaving(true);
    setPhase("saving");
    setError(null);
    setUploadPct(0);
    try {
      let recording: RecordingRow | undefined;
      let refusal: UploadRefused | null = null;
      for (const [index, size] of UPLOAD_PART_SIZES.entries()) {
        try {
          recording = await uploadInParts(size);
          break;
        } catch (err) {
          if (!(err instanceof UploadRefused) || err.status !== 413 || !err.fromProxy) throw err;
          refusal = err;
          if (index < UPLOAD_PART_SIZES.length - 1) {
            setNotice("This server only accepts small uploads, so the recording is going up in smaller pieces. Keep this tab open.");
            setUploadPct(0);
          }
        }
      }
      if (!recording) throw refusal;
      setRecordings((prev) => [recording, ...prev]);
      setSaved(recording);
      setNotice(null);
      reset();
      toast("Recording saved — share link ready");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the recording.");
      setPhase("review");
    } finally {
      setSaving(false);
      setUploadPct(null);
    }
  }

  const shareUrl = (r: RecordingRow) =>
    r.shareToken ? `${typeof window !== "undefined" ? window.location.origin : ""}/r/${r.shareToken}` : "";

  async function copyLink(r: RecordingRow) {
    const url = shareUrl(r);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(r.id);
      setTimeout(() => setCopied(null), 2000);
      toast("Share link copied");
    } catch {
      toast("Could not copy — open the share page and copy the address bar instead.", "error");
    }
  }

  async function assign(r: RecordingRow, memberId: number | null) {
    const res = await fetch(`/api/recordings/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId }),
    });
    const data = (await res.json().catch(() => ({}))) as { recording?: RecordingRow; error?: string };
    if (!res.ok || !data.recording) {
      toast(data.error || "Could not assign the recording.", "error");
      return;
    }
    const next = data.recording.memberId ?? null;
    setRecordings((prev) => prev.map((x) => (x.id === r.id ? { ...x, memberId: next } : x)));
    setPlayer((prev) => (prev?.id === r.id ? { ...prev, memberId: next } : prev));
    const who = members.find((m) => m.id === next)?.name;
    toast(who ? `Sent to ${who}'s portal` : "No longer shared to a portal", "info");
  }

  async function toggleSharing(r: RecordingRow) {
    const enabled = !r.shareToken;
    const res = await fetch(`/api/recordings/${r.id}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
    const data = (await res.json().catch(() => ({}))) as { recording?: RecordingRow; error?: string };
    if (!res.ok || !data.recording) {
      toast(data.error || "Could not update the share link.", "error");
      return;
    }
    setRecordings((prev) => prev.map((x) => (x.id === r.id ? data.recording! : x)));
    toast(enabled ? "Public link on — anyone can watch it" : "Public link off — link no longer works", enabled ? "success" : "info");
  }

  async function remove(id: string) {
    if (!confirm("Delete this recording? The file is removed from the server.")) return;
    const res = await fetch(`/api/recordings/${id}`, { method: "DELETE" });
    if (res.ok) {
      setRecordings((prev) => prev.filter((r) => r.id !== id));
      if (player?.id === id) setPlayer(null);
      toast("Recording deleted", "info");
    } else {
      toast("Could not delete the recording.", "error");
    }
  }

  function startRename(r: RecordingRow) {
    setRenaming(r.id);
    setRenameValue(r.name);
  }

  async function commitRename(r: RecordingRow) {
    const name = renameValue.trim();
    setRenaming(null);
    if (!name || name === r.name) return;
    const res = await fetch(`/api/recordings/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = (await res.json().catch(() => ({}))) as { recording?: RecordingRow; error?: string };
    if (!res.ok || !data.recording) {
      toast(data.error || "Could not rename the recording.", "error");
      return;
    }
    setRecordings((prev) => prev.map((x) => (x.id === r.id ? { ...x, name: data.recording!.name } : x)));
    setSaved((prev) => (prev?.id === r.id ? { ...prev, name: data.recording!.name } : prev));
    setPlayer((prev) => (prev?.id === r.id ? { ...prev, name: data.recording!.name } : prev));
    toast("Renamed");
  }

  const q = query.trim().toLowerCase();
  const visible = recordings
    .filter((r) => (q ? r.name.toLowerCase().includes(q) : true))
    .sort((a, b) => {
      if (sort === "oldest") return a.createdAt.localeCompare(b.createdAt);
      if (sort === "longest") return b.durationSec - a.durationSec;
      if (sort === "largest") return b.sizeBytes - a.sizeBytes;
      return b.createdAt.localeCompare(a.createdAt);
    });

  const recording = phase === "recording" || phase === "paused";
  const dotClass = phase === "paused" ? "bg-amber-500" : "bg-rose-500";

  return (
    <div className="space-y-5">
      {saved && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-emerald-600 text-white">
                <Check className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">Saved — your share link is ready</p>
                <p className="truncate text-[11px] text-slate-600">
                  {saved.name} · {fmtDuration(saved.durationSec)} · {fmtSize(saved.sizeBytes)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSaved(null)}
              className="grid size-7 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-white hover:text-slate-700"
              aria-label="Dismiss"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md border border-emerald-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-600">
              {shareUrl(saved) || "Link not available"}
            </code>
            <button
              type="button"
              onClick={() => void copyLink(saved)}
              className={btn.secondary}
            >
              {copied === saved.id ? <Check /> : <Copy />} {copied === saved.id ? "Copied" : "Copy link"}
            </button>
            <a
              href={saved.shareToken ? `/r/${saved.shareToken}` : "#"}
              target="_blank"
              rel="noopener noreferrer"
              className={btn.secondary}
            >
              <ExternalLink /> Open
            </a>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${saved.name}
${shareUrl(saved)}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={btn.primary}
            >
              <Share2 /> Send on WhatsApp
            </a>
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Studio */}
        <div className="space-y-4 lg:col-span-2">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900 shadow-sm">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                <Monitor className="size-3.5" /> Studio
              </div>
              <div className="flex items-center gap-2">
                {recording && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white">
                    <span className={cn("size-1.5 animate-pulse rounded-full", dotClass)} />
                    {fmtDuration(seconds)}
                  </span>
                )}
                <span className="text-[11px] text-slate-500">
                  {withScreen ? "Screen" : "Camera"} · {withCamera ? "Camera bubble" : "No bubble"} ·{" "}
                  {withMic ? "Mic" : "Muted"}
                  {withSystemAudio && withScreen ? " · Sound" : ""}
                </span>
              </div>
            </div>

            <div className="relative aspect-video w-full bg-black">
              {/* The canvas is the compositor for the camera bubble. It must stay
                  rendered (not display:none) or captureStream stops emitting frames. */}
              <canvas
                ref={canvasRef}
                aria-hidden
                className="pointer-events-none absolute inset-0 size-full object-contain opacity-0"
              />
              <video
                ref={liveRef}
                muted
                playsInline
                className={cn("size-full object-contain", recording ? "block" : "hidden")}
              />
              {phase === "review" && previewUrlState && (
                <video src={previewUrlState} controls className="size-full object-contain" />
              )}
              {(phase === "idle" || phase === "arming") && (
                <div className="absolute inset-0 grid place-items-center px-6 text-center">
                  <div>
                    <div className="mx-auto grid size-12 place-items-center rounded-full bg-white/10 text-white">
                      <VideoIcon className="size-5" />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-white">Record your screen with your voice and camera</p>
                    <p className="mx-auto mt-1 max-w-sm text-[12px] text-slate-400">
                      Pick your sources below, then hit record. Everything is combined into one video you can keep,
                      download or share.
                    </p>
                  </div>
                </div>
              )}
              {phase === "saving" && (
                <div className="absolute inset-0 grid place-items-center bg-slate-900/70">
                  <span className="inline-flex items-center gap-2 text-sm font-medium text-white">
                    <Loader2 className="size-4 animate-spin" /> Saving…
                    {uploadPct !== null && <span className="text-slate-300">{uploadPct}%</span>}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-white/10 px-4 py-3">
              {phase === "idle" && (
                <button type="button" onClick={() => void start()} className={btn.primary}>
                  <Circle className="fill-current" /> Start recording
                </button>
              )}
              {phase === "arming" && (
                <span className="inline-flex items-center gap-2 text-sm text-slate-300">
                  <Loader2 className="size-4 animate-spin" /> Waiting for permissions…
                </span>
              )}
              {recording && (
                <>
                  <button
                    type="button"
                    onClick={stop}
                    className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-rose-700"
                  >
                    <Square className="size-4 fill-current" /> Stop
                  </button>
                  <button
                    type="button"
                    onClick={togglePause}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm font-medium text-white transition hover:bg-white/10"
                  >
                    {phase === "paused" ? <Play className="size-4" /> : <Pause className="size-4" />}
                    {phase === "paused" ? "Resume" : "Pause"}
                  </button>
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                    <span className={cn("size-1.5 rounded-full", dotClass)} />
                    {phase === "paused" ? "Paused" : "Recording"} · {fmtDuration(seconds)}
                  </span>
                </>
              )}
              {phase === "review" && (
                <>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Recording name"
                    className="h-9 min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-brand-400"
                  />
                  <button
                    type="button"
                    onClick={() => void save()}
                    disabled={saving}
                    className={cn(btn.primary, "disabled:opacity-60")}
                  >
                    {saving ? <Loader2 className="animate-spin" /> : <Upload />} Save
                  </button>
                  <a
                    href={previewUrlState ?? "#"}
                    download={`${(title || "recording").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.${clipExt}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-sm font-medium text-white transition hover:bg-white/10"
                  >
                    <Download className="size-4" /> Download
                  </a>
                  <button
                    type="button"
                    onClick={reset}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/10"
                  >
                    <Trash2 className="size-4" /> Discard
                  </button>
                </>
              )}
            </div>
          </div>

          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}
          {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">{notice}</p>}
        </div>

        {/* Sources */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200/80 bg-white p-4">
            <h2 className="text-sm font-semibold text-slate-900">Sources</h2>
            <p className="mt-0.5 text-[11px] text-slate-500">Choose what goes into the video.</p>
            <div className="mt-3 space-y-2">
              {[
                { key: "screen", label: "Screen", icon: Monitor, on: withScreen, set: setWithScreen, hint: "Tab, window or full screen" },
                { key: "camera", label: "Camera", icon: withCamera ? VideoIcon : VideoOff, on: withCamera, set: setWithCamera, hint: "Bubble in the corner" },
                { key: "mic", label: "Microphone", icon: withMic ? Mic : MicOff, on: withMic, set: setWithMic, hint: "Your voice" },
                {
                  key: "system",
                  label: "Computer sound",
                  icon: Volume2,
                  on: withSystemAudio,
                  set: setWithSystemAudio,
                  hint: "Optional — off keeps whole-screen capture reliable",
                },
              ].map((src) => {
                const Icon = src.icon;
                return (
                  <button
                    key={src.key}
                    type="button"
                    disabled={recording}
                    onClick={() => src.set(!src.on)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition disabled:opacity-50",
                      src.on ? "border-brand-200 bg-brand-50/70" : "border-slate-200 bg-white hover:border-slate-300",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-7 place-items-center rounded-md",
                        src.on ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-500",
                      )}
                    >
                      <Icon className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-slate-800">{src.label}</span>
                      <span className="block text-[10px] text-slate-500">{src.hint}</span>
                    </span>
                    <span
                      className={cn(
                        "h-4 w-7 rounded-full p-0.5 transition",
                        src.on ? "bg-brand-600" : "bg-slate-200",
                      )}
                    >
                      <span className={cn("block size-3 rounded-full bg-white transition", src.on && "translate-x-3")} />
                    </span>
                  </button>
                );
              })}
            </div>
            {micIssue && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed text-amber-800">
                {micIssue}
              </p>
            )}
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void testMic()}
                disabled={testing || recording}
                className={cn(btn.secondary, "h-7 px-2 text-[11px]")}
              >
                {testing ? <Loader2 className="size-3 animate-spin" /> : <Mic className="size-3" />}
                {testing ? "Listening…" : "Test microphone"}
              </button>
              <div className="flex h-4 items-end gap-0.5" aria-hidden="true">
                {Array.from({ length: 12 }).map((_, i) => (
                  <span
                    key={i}
                    className={cn(
                      "w-1 rounded-sm transition-all",
                      micLevel * 12 > i ? "bg-emerald-500" : "bg-slate-200",
                    )}
                    style={{ height: `${4 + i}px` }}
                  />
                ))}
              </div>
              {!testing && micLevel === 0 && withMic && <span className="text-[10px] text-slate-400">Mic level shows here</span>}
            </div>
            <p className="mt-3 text-[10px] leading-relaxed text-slate-400">
              Whole screen, a single window or one tab all work. Recording stops automatically when you press the
              browser&apos;s “Stop sharing”.
            </p>
            {withCamera && (
              <p className="mt-2 rounded-md bg-amber-50 px-2.5 py-2 text-[10px] font-medium leading-relaxed text-amber-700">
                With the camera bubble on, keep this tab open on screen (another window in front is fine — a
                minimised tab pauses the bubble).
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white p-4">
            <h2 className="text-sm font-semibold text-slate-900">Tips</h2>
            <ul className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-slate-500">
              <li>• Whole screen or a single window both work; keep this tab in a corner if you need the live preview.</li>
              <li>• Turn on “Computer sound” only if you need the audio from what you are playing.</li>
              <li>• The camera bubble sits bottom-right at 26% of the frame.</li>
              <li>• Pause instead of stopping when you need a break.</li>
            </ul>
          </div>
        </div>
      </div>

      {/* Library */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
        <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900">Recording library</h2>
            <p className="text-[11px] text-slate-500">
              {recordings.length} video{recordings.length === 1 ? "" : "s"} ·{" "}
              {fmtSize(recordings.reduce((n, r) => n + r.sizeBytes, 0))} stored on this server · share links open
              without a login
            </p>
            {recordings.reduce((n, r) => n + r.sizeBytes, 0) > 2 * 1024 * 1024 * 1024 && (
              <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                <AlertTriangle className="size-3" /> The library is getting big — delete old clips so the server disk
                stays healthy.
              </p>
            )}
          </div>
          {recordings.length > 0 && (
            <div className="flex shrink-0 items-center gap-2">
              <div className="relative min-w-0 flex-1 sm:w-44 sm:flex-none">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Find a recording"
                  aria-label="Search recordings"
                  className={cn(inputCls, "h-8 py-0 pl-8 text-[12px]")}
                />
              </div>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as typeof sort)}
                aria-label="Sort recordings"
                className={cn(inputCls, "h-8 w-auto py-0 pr-7 text-[12px]")}
              >
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="longest">Longest</option>
                <option value="largest">Largest</option>
              </select>
            </div>
          )}
        </div>

        {recordings.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-xs text-slate-500">
              Nothing recorded yet. Hit record and the video — plus a share link — lands here.
            </p>
            <button type="button" onClick={() => void start()} className={cn(btn.secondary, "mt-3")}>
              <Circle className="fill-current" /> Start recording
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-xs text-slate-500">No recording matches “{query}”.</p>
            <button type="button" onClick={() => setQuery("")} className={cn(btn.secondary, "mt-3")}>
              Clear search
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setPlayer(r)}
                  className="group relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-900 text-white"
                  title="Play"
                >
                  <Play className="size-4 transition group-hover:scale-110" />
                </button>

                <div className="min-w-0 flex-1">
                  {renaming === r.id ? (
                    <input
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={() => void commitRename(r)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void commitRename(r);
                        }
                        if (e.key === "Escape") setRenaming(null);
                      }}
                      aria-label="Recording name"
                      className={cn(inputCls, "h-7 py-0 text-[13px]")}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPlayer(r)}
                      onDoubleClick={() => startRename(r)}
                      className="block max-w-full truncate text-left text-[13px] font-medium text-slate-900 hover:text-brand-700"
                      title="Click to play · double-click to rename"
                    >
                      {r.name}
                    </button>
                  )}
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                    <span>{fmtDuration(r.durationSec)}</span>
                    <span>·</span>
                    <span>{fmtSize(r.sizeBytes)}</span>
                    <span>·</span>
                    <span>{fmtDate(r.createdAt)}</span>
                    {r.memberId ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700">
                        <UserRound className="size-2.5" />
                        {members.find((m) => m.id === r.memberId)?.name ?? "Teammate"}
                      </span>
                    ) : null}
                    {r.shareToken ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                        <Link2 className="size-2.5" /> Link on
                        {(r.views ?? 0) > 0 ? ` · ${r.views} view${r.views === 1 ? "" : "s"}` : ""}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                        Private
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  {members.length > 0 && (
                    <select
                      value={r.memberId ?? ""}
                      onChange={(event) => void assign(r, event.target.value ? Number(event.target.value) : null)}
                      title="Show this clip in a teammate's own portal"
                      className="h-8 max-w-24 rounded-md border border-slate-200 bg-white px-1 text-[11px] text-slate-600"
                    >
                      <option value="">Portal: none</option>
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => startRename(r)}
                    className="grid size-8 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                    title="Rename"
                  >
                    <Pencil className="size-4" />
                  </button>
                  {r.shareToken && (
                    <button
                      type="button"
                      onClick={() => void copyLink(r)}
                      className="inline-flex h-8 items-center gap-1 rounded-md bg-slate-100 px-2.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-200"
                      title="Copy the share link"
                    >
                      {copied === r.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      {copied === r.id ? "Copied" : "Share"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void toggleSharing(r)}
                    className="grid size-8 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                    title={r.shareToken ? "Turn the public link off" : "Turn the public link on"}
                  >
                    {r.shareToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                  <a
                    href={`/api/recordings/${r.id}?download=1`}
                    className="grid size-8 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                    title="Download"
                  >
                    <Download className="size-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void remove(r.id)}
                    className="grid size-8 place-items-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    title="Delete"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Player modal */}
      {player && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4"
          onClick={() => setPlayer(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Play ${player.name}`}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-3xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">{player.name}</p>
                <p className="text-[11px] text-slate-500">
                  {fmtDuration(player.durationSec)} · {fmtSize(player.sizeBytes)} · {fmtDate(player.createdAt)}
                  {player.views ? ` · ${player.views} view${player.views === 1 ? "" : "s"}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {player.shareToken && (
                  <>
                    <button
                      type="button"
                      onClick={() => void copyLink(player)}
                      className="inline-flex h-8 items-center gap-1 rounded-md bg-slate-100 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                    >
                      {copied === player.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      {copied === player.id ? "Copied" : "Copy link"}
                    </button>
                    <a
                      href={`/r/${player.shareToken}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="grid size-8 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      title="Open share page"
                    >
                      <ExternalLink className="size-4" />
                    </a>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPlayer(null);
                    startRename(player);
                  }}
                  className="grid size-8 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  title="Rename"
                >
                  <Pencil className="size-4" />
                </button>
                <a
                  href={`/api/recordings/${player.id}?download=1`}
                  className="grid size-8 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  title="Download"
                >
                  <Download className="size-4" />
                </a>
                <button
                  type="button"
                  onClick={() => setPlayer(null)}
                  className="grid size-8 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Close player"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
            <video src={`/api/recordings/${player.id}`} controls autoPlay className="aspect-video w-full bg-black" />
          </div>
        </div>
      )}
    </div>
  );
}
