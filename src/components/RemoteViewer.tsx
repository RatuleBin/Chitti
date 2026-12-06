"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Monitor, MousePointerClick, Power, Wifi, WifiOff } from "lucide-react";
import { toast } from "./Toast";
import { cn } from "@/lib/utils";

type FrameMeta = { seq: number; at: number; w: number; h: number };

/**
 * The owner's window into the teammate's PC: it draws the frames our helper uploads and sends
 * mouse/keyboard events back. Coordinates travel in screen pixels, so the picture is only ever
 * scaled for display.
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
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const seqRef = useRef(0);
  const pendingRef = useRef<unknown[]>([]);
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastMove = useRef(0);
  const [live, setLive] = useState(false);
  const [frame, setFrame] = useState<FrameMeta | null>(null);
  const [agent, setAgent] = useState<{ os: string; host: string } | null>(null);
  const [ended, setEnded] = useState(false);
  const [control, setControl] = useState(true);

  const send = useCallback(
    (events: unknown[]) => {
      if (!control || ended) return;
      pendingRef.current.push(...events);
      if (flushTimer.current) return;
      flushTimer.current = setTimeout(() => {
        flushTimer.current = null;
        const batch = pendingRef.current.splice(0, 50);
        if (!batch.length) return;
        void fetch(`/api/remote/session/${token}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ events: batch }),
        }).catch(() => {});
      }, 40);
    },
    [control, ended, token],
  );

  // Poll the stream. A still frame every 350 ms is fast enough to feel live at ~2 fps.
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const tick = async () => {
      if (stopped) return;
      try {
        const res = await fetch(`/api/remote/frame/${token}?since=${seqRef.current}`, { cache: "no-store" });
        if (res.status === 404 || res.status === 410) {
          setEnded(true);
          setLive(false);
          return;
        }
        const d = (await res.json()) as {
          changed?: boolean;
          live?: boolean;
          seq?: number;
          w?: number;
          h?: number;
          at?: number;
          jpeg?: string;
        };
        setLive(d.live === true);
        if (d.changed && d.jpeg) {
          seqRef.current = d.seq ?? seqRef.current;
          const img = new Image();
          img.onload = () => {
            imgRef.current = img;
            const canvas = canvasRef.current;
            if (canvas) {
              // The canvas is sized in *screen* pixels, not image pixels, so a click maps
              // straight onto the teammate's screen even when the upload is scaled down.
              const sw = d.w || img.naturalWidth;
              const sh = d.h || img.naturalHeight;
              if (canvas.width !== sw || canvas.height !== sh) {
                canvas.width = sw;
                canvas.height = sh;
              }
              canvas.getContext("2d")?.drawImage(img, 0, 0, sw, sh);
            }
          };
          img.src = `data:image/jpeg;base64,${d.jpeg}`;
          setFrame({ seq: d.seq ?? 0, at: d.at ?? Date.now(), w: d.w ?? 0, h: d.h ?? 0 });
        }
      } catch {
        // transient — keep polling
      } finally {
        if (!stopped) timer = setTimeout(tick, 350);
      }
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [token]);

  // Session meta (status + which machine), slower than the frames.
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      try {
        const res = await fetch(`/api/remote/session/${token}`, { cache: "no-store" });
        if (!res.ok) {
          setEnded(true);
          return;
        }
        const d = (await res.json()) as {
          live?: boolean;
          ended?: boolean;
          agent?: { os: string; host: string } | null;
          status?: string;
        };
        setAgent(d.agent ?? null);
        if (d.status === "ended" || d.status === "expired") setEnded(true);
      } catch {
        // ignore
      } finally {
        if (!stopped) setTimeout(tick, 4000);
      }
    };
    void tick();
    return () => {
      stopped = true;
    };
  }, [token]);

  async function stop() {
    const res = await fetch(`/api/remote/session/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stop: true }),
    });
    if (res.ok) {
      setEnded(true);
      toast("Session closed — their screen is no longer shared", "success");
    } else {
      toast("Couldn't close the session", "error");
    }
  }

  /** Which screen pixel does this point on the canvas mean? */
  function point(e: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    return { x: Math.round(x), y: Math.round(y) };
  }

  function onMove(e: React.MouseEvent<HTMLCanvasElement>) {
    const now = Date.now();
    if (now - lastMove.current < 45) return;
    lastMove.current = now;
    const p = point(e);
    send([{ type: "move", ...p }]);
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
          <p className="truncate text-sm font-semibold text-slate-900">{memberName}&rsquo;s computer</p>
          <p className="truncate text-[11px] text-slate-500">
            {note || "Remote support"}
            {agent?.os ? ` · ${agent.os}` : ""}
            {agent?.host ? ` · ${agent.host}` : ""}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1",
            live ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-slate-100 text-slate-600 ring-slate-200",
          )}
        >
          {live ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}
          {live ? "Live" : "Waiting for their helper"}
        </span>
        <button
          type="button"
          onClick={() => setControl((c) => !c)}
          className={cn(
            "inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold ring-1 transition",
            control
              ? "bg-brand-50 text-brand-700 ring-brand-200"
              : "bg-slate-100 text-slate-600 ring-slate-200",
          )}
          title="Toggle whether your mouse and keyboard reach their PC"
        >
          <MousePointerClick className="size-3.5" /> {control ? "Control on" : "View only"}
        </button>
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
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          tabIndex={0}
          onMouseMove={onMove}
          onMouseDown={(e) => send([{ type: "click", ...point(e), button: e.button === 2 ? "right" : "left" }])}
          onContextMenu={(e) => e.preventDefault()}
          onWheel={(e) => {
            e.preventDefault();
            send([{ type: "wheel", delta: e.deltaY > 0 ? -120 : 120 }]);
          }}
          onKeyDown={(e) => {
            const special = [
              "Enter",
              "Tab",
              "Escape",
              "Backspace",
              "Delete",
              "ArrowUp",
              "ArrowDown",
              "ArrowLeft",
              "ArrowRight",
              "Home",
              "End",
              "PageUp",
              "PageDown",
            ];
            if (special.includes(e.key)) {
              e.preventDefault();
              send([{ type: "key", key: e.key }]);
            } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
              e.preventDefault();
              send([{ type: "text", text: e.key }]);
            }
          }}
          className="block h-auto max-h-[76vh] w-full cursor-crosshair outline-none"
          aria-label="Remote screen"
        />
        {!live && (
          <div className="absolute inset-0 grid place-items-center bg-slate-900/80 px-6 text-center">
            <div>
              <span className="mx-auto grid size-11 place-items-center rounded-xl bg-white/10 text-white/80">
                <Monitor className="size-5" />
              </span>
              <p className="mt-2 text-sm font-semibold text-white">
                {ended ? "Session closed" : "Waiting for their helper"}
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-300">
                {ended
                  ? "Their screen is no longer shared. Ask again from Remote support if you need another look."
                  : `${memberName.split(" ")[0]} needs to open the WhatsApp link and press “Share my screen”. The picture appears here as soon as they do.`}
              </p>
            </div>
          </div>
        )}
      </div>

      <p className="text-[11px] text-slate-500">
        Click the picture, then type or move your mouse — {ownerName}&rsquo;s keystrokes go straight to that PC. Press
        Ctrl alone for browser shortcuts; use the picture for everything else. {frame ? `Frame ${frame.w}×${frame.h}.` : ""}
      </p>
    </div>
  );
}
