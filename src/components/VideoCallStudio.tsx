"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileText,
  ListChecks,
  Loader2,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PhoneOff,
  Send,
  Sparkles,
  Users,
  Video,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Avatar, Pill } from "./ui";
import { cn } from "@/lib/utils";

type CallMember = {
  id: number;
  name: string;
  role: string;
  department: string;
  aiSpecialty: string;
  aiStack: string;
  isAi: boolean;
};

type CallTask = {
  id: number;
  title: string;
  status: "todo" | "in_progress" | "blocked" | "done";
  priority: string;
  dueDate: string | null;
};

type CallTurn = {
  id: string;
  role: "user" | "assistant";
  speaker: string;
  content: string;
  deliverable?: string;
  actions?: Array<{ type: string; title: string; detail?: string }>;
  time: string;
};

const FEMALE_NAMES = new Set(["farhana", "sadia", "nusrat", "tasnim", "maliha", "fatema", "ayesha", "sumaiya", "mim"]);

const DEPT_THEME: Record<string, { glow: string; badge: string; ring: string }> = {
  Management: {
    glow: "from-amber-500/30 via-orange-500/15 to-transparent",
    badge: "bg-amber-500/20 text-amber-200 ring-amber-400/30",
    ring: "ring-amber-400/60",
  },
  "Developer Team": {
    glow: "from-indigo-500/30 via-cyan-500/15 to-transparent",
    badge: "bg-indigo-500/20 text-indigo-200 ring-indigo-400/30",
    ring: "ring-indigo-400/60",
  },
  "Marketing Team": {
    glow: "from-emerald-500/30 via-teal-500/15 to-transparent",
    badge: "bg-emerald-500/20 text-emerald-200 ring-emerald-400/30",
    ring: "ring-emerald-400/60",
  },
  "Design Team": {
    glow: "from-pink-500/30 via-purple-500/15 to-transparent",
    badge: "bg-pink-500/20 text-pink-200 ring-pink-400/30",
    ring: "ring-pink-400/60",
  },
  "Research Team": {
    glow: "from-sky-500/30 via-blue-500/15 to-transparent",
    badge: "bg-sky-500/20 text-sky-200 ring-sky-400/30",
    ring: "ring-sky-400/60",
  },
  "QA Tester Team": {
    glow: "from-teal-500/30 via-emerald-500/15 to-transparent",
    badge: "bg-teal-500/20 text-teal-200 ring-teal-400/30",
    ring: "ring-teal-400/60",
  },
};

// Web Speech Recognition minimal browser typings
type SpeechRecInstance = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function getSpeechRecognitionCtor(): (new () => SpeechRecInstance) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecInstance;
    webkitSpeechRecognition?: new () => SpeechRecInstance;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function VideoCallStudio({
  initialMember,
  aiRoster,
  ownerName,
}: {
  initialMember: CallMember;
  aiRoster: CallMember[];
  ownerName: string;
}) {
  const router = useRouter();
  const [member, setMember] = useState<CallMember>(initialMember);
  const [turns, setTurns] = useState<CallTurn[]>([]);
  const [tasks, setTasks] = useState<CallTask[]>([]);
  const [latestDeliverable, setLatestDeliverable] = useState<string>("");
  const [sideTab, setSideTab] = useState<"chat" | "work" | "team">("chat");
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [micListening, setMicListening] = useState(false);
  const [interimSpeech, setInterimSpeech] = useState("");
  const [camEnabled, setCamEnabled] = useState(false);
  const [screenEnabled, setScreenEnabled] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [copied, setCopied] = useState(false);
  const [ending, setEnding] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecInstance | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const voiceEnabledRef = useRef(voiceEnabled);

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
  }, [voiceEnabled]);

  const theme = DEPT_THEME[member.department] ?? DEPT_THEME["Developer Team"];

  // Speak AI specialist response aloud using natural browser TTS
  const speakText = useCallback(
    (text: string, speakerName: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window) || !voiceEnabledRef.current) return;
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        const voices = window.speechSynthesis.getVoices();
        const first = speakerName.split(" ")[0].toLowerCase();
        const preferFemale = FEMALE_NAMES.has(first);

        const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
        const picked =
          enVoices.find((v) =>
            preferFemale
              ? /female|samantha|victoria|zira|aria|jenny|sonia|natasha|google uk english female/i.test(v.name)
              : /male|daniel|alex|david|guy|ryan|christopher|google uk english male/i.test(v.name),
          ) || enVoices[0];

        if (picked) utter.voice = picked;
        utter.rate = 1.02;
        utter.pitch = preferFemale ? 1.06 : 0.96;
        utter.onstart = () => setSpeaking(true);
        utter.onend = () => setSpeaking(false);
        utter.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(utter);
      } catch {
        setSpeaking(false);
      }
    },
    [],
  );

  // Load AI member call session & greeting
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const res = await fetch(`/api/members/${member.id}/call`, { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          member: CallMember;
          greeting: string;
          openTasks: CallTask[];
        };
        if (cancelled) return;
        setTasks(data.openTasks ?? []);
        const greetTurn: CallTurn = {
          id: `greet-${Date.now()}`,
          role: "assistant",
          speaker: data.member.name,
          content: data.greeting,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        };
        setTurns([greetTurn]);
        speakText(data.greeting, data.member.name);
      } catch {
        // ignore
      }
    })();

    return () => {
      cancelled = true;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [member.id, speakText]);

  // Call timer
  useEffect(() => {
    const t = setInterval(() => setDurationSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [member.id]);

  // Auto-scroll transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns.length, thinking]);

  // Cleanup camera, screen share, and speech recognition on unmount
  useEffect(() => {
    return () => {
      camStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      recognitionRef.current?.abort();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const sendToAiMember = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      if (!clean || thinking) return;

      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        setSpeaking(false);
      }

      const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const userTurn: CallTurn = {
        id: `u-${Date.now()}`,
        role: "user",
        speaker: ownerName || "You",
        content: clean,
        time: nowStr,
      };

      const nextTranscript = [...turns, userTurn].map((t) => ({ role: t.role, content: t.content }));
      setTurns((prev) => [...prev, userTurn]);
      setInput("");
      setThinking(true);

      try {
        const res = await fetch(`/api/members/${member.id}/call`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: clean,
            transcript: nextTranscript,
          }),
        });
        const data = (await res.json()) as {
          reply?: string;
          deliverable?: string | null;
          actionsTaken?: Array<{ type: string; title: string; detail?: string }>;
          openTasks?: CallTask[];
          error?: string;
        };

        if (res.ok && data.reply) {
          const aiTurn: CallTurn = {
            id: `a-${Date.now()}`,
            role: "assistant",
            speaker: member.name,
            content: data.reply,
            deliverable: data.deliverable || undefined,
            actions: data.actionsTaken,
            time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          };
          setTurns((prev) => [...prev, aiTurn]);
          if (data.openTasks) setTasks(data.openTasks);
          if (data.deliverable) {
            setLatestDeliverable(data.deliverable);
          }
          speakText(data.reply, member.name);
        }
      } finally {
        setThinking(false);
      }
    },
    [member.id, member.name, ownerName, speakText, thinking, turns],
  );

  // Toggle live microphone voice input
  function toggleMic() {
    if (micListening) {
      recognitionRef.current?.stop();
      setMicListening(false);
      setInterimSpeech("");
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMediaNotice("Voice mic isn't supported in this browser — use Chrome/Edge or type below.");
      return;
    }

    try {
      const rec = new Ctor();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = "en-US";
      rec.onresult = (event) => {
        let finalStr = "";
        let interimStr = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          if (item.isFinal) finalStr += item[0].transcript;
          else interimStr += item[0].transcript;
        }
        setInterimSpeech(interimStr);
        if (finalStr.trim()) {
          setInterimSpeech("");
          setMicListening(false);
          void sendToAiMember(finalStr.trim());
        }
      };
      rec.onerror = () => {
        setMicListening(false);
        setInterimSpeech("");
      };
      rec.onend = () => {
        setMicListening(false);
        setInterimSpeech("");
      };
      recognitionRef.current = rec;
      rec.start();
      setMicListening(true);
      setMediaNotice(null);
    } catch {
      setMediaNotice("Allow microphone permission in your browser to talk by voice.");
    }
  }

  // Toggle user webcam preview
  async function toggleCamera() {
    if (camEnabled) {
      camStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      camStreamRef.current = null;
      setCamEnabled(false);
      if (localVideoRef.current && !screenEnabled) localVideoRef.current.srcObject = null;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      camStreamRef.current = stream;
      setCamEnabled(true);
      setMediaNotice(null);
      if (localVideoRef.current && !screenEnabled) {
        localVideoRef.current.srcObject = stream;
      }
    } catch {
      setMediaNotice("Could not access camera — check browser camera permission.");
    }
  }

  // Toggle screen sharing so founder can walk through work visually
  async function toggleScreenShare() {
    if (screenEnabled) {
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current = null;
      setScreenEnabled(false);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = camStreamRef.current ?? null;
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = stream;
      setScreenEnabled(true);
      setMediaNotice(null);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        screenStreamRef.current = null;
        setScreenEnabled(false);
        if (localVideoRef.current) localVideoRef.current.srcObject = camStreamRef.current ?? null;
      });
    } catch {
      // User cancelled screen picker
    }
  }

  function toggleVoiceOutput() {
    const next = !voiceEnabled;
    setVoiceEnabled(next);
    if (!next && typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
    }
  }

  async function toggleTaskDone(t: CallTask) {
    const nextStatus = t.status === "done" ? "in_progress" : "done";
    setTasks((prev) => prev.filter((x) => (nextStatus === "done" ? x.id !== t.id : true)));
    await fetch(`/api/tasks/${t.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
  }

  async function endCall() {
    setEnding(true);
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      camStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      await fetch(`/api/members/${member.id}/call`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "end_call",
          durationSec,
          transcript: turns.map((t) => ({ role: t.role, content: t.content })),
        }),
      });
    } finally {
      router.push(`/messages?member=${member.id}`);
    }
  }

  function switchTeammate(next: CallMember) {
    if (next.id === member.id) return;
    setTurns([]);
    setLatestDeliverable("");
    setDurationSec(0);
    setMember(next);
    window.history.replaceState(null, "", `/call?member=${next.id}`);
  }

  const quickPrompts = [
    "Give me your quick status update",
    `Let's work on a high-impact ${member.department.replace(" Team", "").toLowerCase()} plan today`,
    tasks[0] ? `Complete "${tasks[0].title.slice(0, 36)}"` : "Draft a concrete action plan for our top client",
  ];

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col bg-slate-950 text-white lg:h-dvh">
      {/* Top Call Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-slate-900/90 px-4 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <Link
            href="/team"
            className="grid size-8 place-items-center rounded-xl bg-white/5 text-slate-300 transition hover:bg-white/10 hover:text-white"
            title="Back to Team"
          >
            <ArrowLeft className="size-4" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30">
                <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" /> LIVE VIDEO &amp; WORK ROOM
              </span>
              <span className="font-mono text-xs text-slate-400">{formatDuration(durationSec)}</span>
            </div>
            <h1 className="mt-0.5 text-sm font-semibold text-white">
              {member.name} <span className="font-normal text-slate-400">· {member.role || member.department}</span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href={`/messages?member=${member.id}`}
            className="hidden rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 sm:inline-flex"
          >
            Open Text Chat
          </Link>
          <button
            type="button"
            onClick={endCall}
            disabled={ending}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-500 disabled:opacity-60"
          >
            {ending ? <Loader2 className="size-3.5 animate-spin" /> : <PhoneOff className="size-3.5" />}
            End Call
          </button>
        </div>
      </header>

      {/* Main Split Stage: Left Video Stage + Right Live Collaboration Panel */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left: Interactive Video Call Stage */}
        <div className="relative flex flex-1 flex-col items-center justify-between overflow-hidden bg-gradient-to-b from-slate-900 via-slate-950 to-slate-950 p-4 sm:p-6">
          {/* Ambient radial glow matching department */}
          <div className={cn("pointer-events-none absolute inset-0 bg-radial opacity-80", theme.glow)} />

          {/* Top badges inside stage */}
          <div className="relative z-10 flex w-full items-center justify-between gap-2">
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1", theme.badge)}>
              <Sparkles className="size-3" /> {member.department} · AI High-Brain
            </span>
            {tasks.length > 0 && (
              <button
                type="button"
                onClick={() => setSideTab("work")}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-slate-200 transition hover:bg-white/15"
              >
                <ListChecks className="size-3.5 text-emerald-400" />
                {tasks.length} active task{tasks.length === 1 ? "" : "s"}
              </button>
            )}
          </div>

          {/* Center: AI Specialist Animated Video Avatar + Live Captions */}
          <div className="relative z-10 my-auto flex max-w-xl flex-col items-center py-6 text-center">
            <div className="relative grid place-items-center">
              {/* Speaking / Thinking animated rings */}
              {speaking && (
                <>
                  <span className="absolute size-36 animate-ping rounded-full bg-emerald-500/20 sm:size-44" />
                  <span className="absolute size-32 animate-pulse rounded-full ring-2 ring-emerald-400/50 sm:size-40" />
                </>
              )}
              {thinking && <span className="absolute size-34 animate-spin rounded-full border-2 border-dashed border-violet-400/60 sm:size-40" />}

              <div
                className={cn(
                  "relative grid size-28 place-items-center rounded-full bg-slate-800 shadow-2xl ring-4 transition-transform duration-300 sm:size-36",
                  speaking ? "scale-105 ring-emerald-400" : theme.ring,
                )}
              >
                <div className="scale-[2.2] sm:scale-[2.7]">
                  <Avatar name={member.name} size="lg" />
                </div>
              </div>

              {/* Live status pill under avatar */}
              <span
                className={cn(
                  "mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium",
                  thinking
                    ? "bg-violet-500/20 text-violet-200 ring-1 ring-violet-400/40"
                    : speaking
                      ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40"
                      : micListening
                        ? "bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/40"
                        : "bg-white/10 text-slate-300",
                )}
              >
                {thinking ? (
                  <>
                    <Loader2 className="size-3 animate-spin" /> {member.name.split(" ")[0]} is working &amp; thinking...
                  </>
                ) : speaking ? (
                  <>
                    <Volume2 className="size-3.5 animate-bounce text-emerald-400" /> {member.name.split(" ")[0]} is speaking...
                  </>
                ) : micListening ? (
                  <>
                    <Mic className="size-3.5 animate-pulse text-rose-400" /> Listening to you...
                  </>
                ) : (
                  <>Ready to collaborate with you</>
                )}
              </span>
            </div>

            <h2 className="mt-3 text-xl font-semibold text-white sm:text-2xl">{member.name}</h2>
            <p className="mt-0.5 text-xs text-slate-400 sm:text-sm">{member.aiSpecialty || member.role}</p>

            {/* Live Subtitle Caption Box */}
            <div className="mt-5 w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-sm leading-relaxed text-slate-100 shadow-lg backdrop-blur-xs">
              {interimSpeech ? (
                <p className="italic text-emerald-300">&ldquo;{interimSpeech}...&rdquo;</p>
              ) : turns.length > 0 ? (
                <p>
                  <span className="mr-1.5 font-semibold text-emerald-400">{turns[turns.length - 1].speaker.split(" ")[0]}:</span>
                  {turns[turns.length - 1].content}
                </p>
              ) : (
                <p className="text-slate-400">Connecting video &amp; voice channel with {member.name}...</p>
              )}
            </div>
          </div>

          {/* Picture-in-Picture Self Camera / Screen Share Preview */}
          <div
            className={cn(
              "z-20 overflow-hidden rounded-2xl border border-white/15 bg-slate-900 shadow-xl transition-all",
              camEnabled || screenEnabled
                ? "bottom-20 right-5 h-28 w-44 sm:absolute sm:h-32 sm:w-52"
                : "hidden",
            )}
          >
            <video ref={localVideoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
            <span className="absolute bottom-1.5 left-2 rounded-md bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white">
              {screenEnabled ? "Your Screen" : ownerName || "You"}
            </span>
          </div>

          {mediaNotice && (
            <p className="relative z-10 mb-2 rounded-xl bg-amber-500/20 px-3 py-1.5 text-xs text-amber-200 ring-1 ring-amber-400/30">
              {mediaNotice}
            </p>
          )}

          {/* Bottom Video Call Controls Dock */}
          <div className="relative z-10 flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-slate-900/90 px-4 py-2.5 shadow-xl backdrop-blur-md">
            <button
              type="button"
              onClick={toggleMic}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition",
                micListening
                  ? "bg-rose-600 text-white shadow-md ring-2 ring-rose-400"
                  : "bg-emerald-600 text-white hover:bg-emerald-500",
              )}
              title="Speak with your microphone"
            >
              {micListening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
              {micListening ? "Stop Listening" : "Tap to Speak"}
            </button>

            <button
              type="button"
              onClick={toggleCamera}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition",
                camEnabled ? "bg-white text-slate-900" : "bg-white/10 text-slate-200 hover:bg-white/15",
              )}
              title="Toggle your camera"
            >
              {camEnabled ? <Camera className="size-4" /> : <CameraOff className="size-4" />}
              <span className="hidden sm:inline">{camEnabled ? "Camera On" : "Camera"}</span>
            </button>

            <button
              type="button"
              onClick={toggleScreenShare}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition",
                screenEnabled ? "bg-indigo-600 text-white" : "bg-white/10 text-slate-200 hover:bg-white/15",
              )}
              title="Share your screen"
            >
              {screenEnabled ? <Monitor className="size-4" /> : <MonitorOff className="size-4" />}
              <span className="hidden sm:inline">{screenEnabled ? "Sharing" : "Share Screen"}</span>
            </button>

            <button
              type="button"
              onClick={toggleVoiceOutput}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition",
                voiceEnabled ? "bg-white/10 text-emerald-300 hover:bg-white/15" : "bg-white/5 text-slate-400",
              )}
              title="Toggle AI spoken voice"
            >
              {voiceEnabled ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
              <span className="hidden sm:inline">{voiceEnabled ? "AI Voice On" : "Muted"}</span>
            </button>
          </div>
        </div>

        {/* Right: Collaborative Work & Live Chat Sidebar */}
        <aside className="flex h-[46dvh] w-full shrink-0 flex-col border-t border-white/10 bg-white text-slate-900 lg:h-auto lg:w-[410px] lg:border-t-0 lg:border-l lg:border-slate-200 xl:w-[440px]">
          {/* Sidebar Tabs */}
          <div className="flex border-b border-slate-200 bg-slate-50 p-1.5">
            {[
              { key: "chat" as const, label: "Live Chat & Work", icon: Video },
              { key: "work" as const, label: `Tasks (${tasks.length})`, icon: ListChecks },
              { key: "team" as const, label: `Switch AI (${aiRoster.length})`, icon: Users },
            ].map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => setSideTab(key)}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition",
                  sideTab === key ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800",
                )}
              >
                <Icon className="size-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* Tab 1: Live Conversation + Work Deliverables */}
          {sideTab === "chat" && (
            <>
              <div className="flex-1 space-y-3 overflow-y-auto p-4 scrollbar-thin">
                {turns.map((t) => {
                  const isUser = t.role === "user";
                  return (
                    <div key={t.id} className={cn("flex flex-col", isUser ? "items-end" : "items-start")}>
                      <span className="mb-1 text-[11px] text-slate-400">
                        {t.speaker} · {t.time}
                      </span>
                      <div
                        className={cn(
                          "max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
                          isUser ? "rounded-tr-sm bg-slate-900 text-white" : "rounded-tl-sm bg-slate-100 text-slate-800",
                        )}
                      >
                        {t.content}
                      </div>

                      {/* Real-time work actions executed by the AI member */}
                      {t.actions && t.actions.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {t.actions.map((a, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200"
                            >
                              <CheckCircle2 className="size-3" /> {a.detail ? `${a.detail}: ` : ""}
                              {a.title}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Concrete work deliverable card */}
                      {t.deliverable && (
                        <div className="mt-2 w-full rounded-xl border border-violet-200 bg-violet-50/50 p-3 text-xs text-slate-700">
                          <div className="mb-1.5 flex items-center justify-between">
                            <span className="inline-flex items-center gap-1 font-semibold text-violet-800">
                              <FileText className="size-3.5" /> Work Output from {member.name.split(" ")[0]}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard.writeText(t.deliverable || "");
                                setCopied(true);
                                setTimeout(() => setCopied(false), 2000);
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                            >
                              {copied ? <ClipboardCheck className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                              {copied ? "Copied" : "Copy"}
                            </button>
                          </div>
                          <pre className="whitespace-pre-wrap font-sans leading-relaxed text-slate-700">{t.deliverable}</pre>
                        </div>
                      )}
                    </div>
                  );
                })}

                {thinking && (
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <Loader2 className="size-3.5 animate-spin text-emerald-600" />
                    {member.name.split(" ")[0]} is working on your request...
                  </div>
                )}
                <div ref={transcriptEndRef} />
              </div>

              {/* 1-click collaboration chips */}
              <div className="flex gap-1.5 overflow-x-auto border-t border-slate-100 px-3 py-2 scrollbar-thin">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    disabled={thinking}
                    onClick={() => void sendToAiMember(qp)}
                    className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50"
                  >
                    {qp}
                  </button>
                ))}
              </div>

              {/* Text / Work Prompt Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendToAiMember(input);
                }}
                className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
              >
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={`Talk or assign work to ${member.name.split(" ")[0]}...`}
                  className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-emerald-500 focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={thinking || !input.trim()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  {thinking ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                  Send
                </button>
              </form>
            </>
          )}

          {/* Tab 2: Shared Task & Work Board */}
          {sideTab === "work" && (
            <div className="flex-1 space-y-4 overflow-y-auto p-4 scrollbar-thin">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-900">
                Tell {member.name.split(" ")[0]} <strong>&ldquo;Let&apos;s build...&rdquo;</strong> or{" "}
                <strong>&ldquo;Work on...&rdquo;</strong> in the call and it automatically appears here as an active task!
              </div>

              {latestDeliverable && (
                <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-3.5">
                  <p className="text-xs font-semibold text-violet-900">Latest Work Deliverable</p>
                  <pre className="mt-1.5 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700">
                    {latestDeliverable}
                  </pre>
                </div>
              )}

              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {member.name.split(" ")[0]}&apos;s Open Tasks ({tasks.length})
                </h3>
                {tasks.length === 0 ? (
                  <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
                    No open tasks right now. Give {member.name.split(" ")[0]} something to build!
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {tasks.map((t) => (
                      <li
                        key={t.id}
                        className="flex items-start justify-between gap-2.5 rounded-xl border border-slate-200 bg-white p-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-800">{t.title}</p>
                          <div className="mt-1 flex items-center gap-1.5">
                            <Pill className="bg-sky-50 text-sky-700 ring-sky-200">
                              {t.status.replace("_", " ")}
                            </Pill>
                            {t.priority !== "medium" && <Pill>{t.priority}</Pill>}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void toggleTaskDone(t)}
                          className="shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                        >
                          Mark Done
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* Tab 3: Switch AI Teammate on the Fly */}
          {sideTab === "team" && (
            <div className="flex-1 space-y-2 overflow-y-auto p-3.5 scrollbar-thin">
              <p className="px-1 text-xs text-slate-500">
                Jump into a live 1-on-1 video &amp; work session with any AI High-Brain specialist:
              </p>
              {aiRoster.map((m) => {
                const active = m.id === member.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      switchTeammate(m);
                      setSideTab("chat");
                    }}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border p-3 text-left transition",
                      active
                        ? "border-emerald-300 bg-emerald-50/70"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50",
                    )}
                  >
                    <Avatar name={m.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">{m.name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {m.department} · {m.role}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[11px] font-semibold",
                        active ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-700",
                      )}
                    >
                      {active ? "On Call" : "Call"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
