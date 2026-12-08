"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Circle, Loader2, MousePointerClick, Power, Wifi, WifiOff } from "lucide-react";

type State = {
  ok?: boolean;
  ended?: boolean;
  paired?: boolean;
  machine?: string;
  os?: string;
  frame?: { jpeg: string; w: number; h: number } | null;
  frameSeq?: number;
  live?: boolean;
  memberName?: string;
  notice?: string;
};

const POLL_MS = 160;
const FLUSH_MS = 60;

/** Virtual-key codes the agent understands, keyed by what the browser reports. */
const KEYS: Record<string, number> = {
  Backspace: 0x08, Tab: 0x09, Enter: 0x0d, Shift: 0x10, Control: 0x11, Alt: 0x12, CapsLock: 0x14, Escape: 0x1b,
  " ": 0x20, PageUp: 0x21, PageDown: 0x22, End: 0x23, Home: 0x24, ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27,
  ArrowDown: 0x28, Insert: 0x2d, Delete: 0x2e, Meta: 0x5b, ContextMenu: 0x5d,
  ";": 0xba, "=": 0xbb, ",": 0xbc, "-": 0xbd, ".": 0xbe, "/": 0xbf, "`": 0xc0, "[": 0xdb, "\\": 0xdc, "]": 0xdd, "'": 0xde,
};

function vkFor(e: React.KeyboardEvent): number | null {
  if (KEYS[e.key]) return KEYS[e.key];
  if (/^F([1-9]|1[0-2])$/.test(e.key)) return 0x6f + Number(e.key.slice(1));
  if (e.key.length === 1) return e.key.toUpperCase().charCodeAt(0);
  return null;
}

/**
 * The control surface: a live picture of their desktop, driven by this machine's mouse and keyboard
 * through Chitti's own relay. Every event is batched for one round trip per flush.
 */
export default function RemoteScreen({ token }: { token: string }) {
  const [state, setState] = useState<State>({});
  const [ended, setEnded] = useState(false);
  const queueRef = useRef<unknown[]>([]);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const aliveRef = useRef(true);

  const send = useCallback(
    async (events: unknown[]) => {
      if (!events.length) return;
      await fetch("/api/remote/input", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, events }),
      }).catch(() => null);
    },
    [token],
  );

  const push = useCallback((event: unknown) => {
    queueRef.current.push(event);
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    const flush = setInterval(() => {
      const pending = queueRef.current.splice(0, queueRef.current.length);
      if (pending.length) void send(pending);
    }, FLUSH_MS);
    return () => {
      aliveRef.current = false;
      clearInterval(flush);
    };
  }, [send]);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/remote/state?token=${encodeURIComponent(token)}`, { cache: "no-store" });
        if (res.status === 404) {
          if (!stop) setEnded(true);
          return;
        }
        const data = (await res.json()) as State;
        if (!stop) setState(data);
      } catch {
        // offline for a moment — the next tick recovers
      }
    };
    void tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [token]);

  const point = (e: React.MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)),
      y: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)),
    };
  };

  async function hangUp() {
    await fetch("/api/remote/end", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }).catch(() => null);
    setEnded(true);
  }

  if (ended) {
    return (
      <div className="grid min-h-[320px] place-items-center rounded-xl border border-slate-200 bg-white p-8 text-center">
        <div>
          <span className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500">
            <Power className="size-5" />
          </span>
          <p className="mt-3 text-sm font-semibold text-slate-800">Session closed</p>
          <p className="mt-1 text-xs text-slate-500">Start a new one from a video call when you need it again.</p>
        </div>
      </div>
    );
  }

  const frame = state.frame;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span
          className={
            state.live
              ? "inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 ring-1 ring-emerald-200"
              : "inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-700 ring-1 ring-amber-200"
          }
        >
          {state.live ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}
          {state.live ? "Live · you have control" : state.paired ? "Agent connected — waiting for a frame" : "Waiting for the code"}
        </span>
        {state.machine ? (
          <span className="text-slate-500">
            {state.machine}
            {state.os ? ` · ${state.os}` : ""}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => void hangUp()}
          className="ml-auto inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
        >
          <Power className="size-3" /> End session
        </button>
      </div>

      {state.notice ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800">
          <span className="font-semibold">Their PC says:</span> {state.notice}
        </p>
      ) : null}

      <div
        tabIndex={0}
        role="application"
        aria-label="Remote screen"
        className="relative overflow-hidden rounded-xl border border-slate-300 bg-slate-900 outline-none focus:ring-2 focus:ring-brand-500"
        onMouseMove={(e) => {
          const p = point(e);
          push({ type: "move", ...p });
        }}
        onMouseDown={(e) => {
          e.preventDefault();
          e.currentTarget.focus();
          const p = point(e);
          push({ type: "click", ...p, button: e.button === 2 ? "right" : e.button === 1 ? "middle" : "left" });
        }}
        onContextMenu={(e) => e.preventDefault()}
        onWheel={(e) => {
          e.preventDefault();
          push({ type: "wheel", dy: e.deltaY });
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          const vk = vkFor(e);
          if (vk === null) return;
          e.preventDefault();
          push({ type: "key", vk, down: true });
        }}
        onKeyUp={(e) => {
          e.stopPropagation();
          const vk = vkFor(e);
          if (vk === null) return;
          e.preventDefault();
          push({ type: "key", vk, down: false });
        }}
      >
        {frame ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={imgRef}
            src={`data:image/jpeg;base64,${frame.jpeg}`}
            alt="Their screen"
            draggable={false}
            className="block h-auto w-full select-none"
          />
        ) : (
          <div className="grid aspect-video place-items-center text-slate-400">
            <div className="text-center">
              <Loader2 className="mx-auto size-5 animate-spin" />
              <p className="mt-2 text-xs">Waiting for {state.memberName || "the agent"} to start sharing…</p>
            </div>
          </div>
        )}
      </div>

      <p className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          <MousePointerClick className="size-3" /> Click the picture once to give it the keyboard.
        </span>
        <span className="inline-flex items-center gap-1">
          <Circle className="size-2 fill-rose-500 text-rose-500" /> Everything you do lands on their PC until you end.
        </span>
      </p>
    </div>
  );
}
