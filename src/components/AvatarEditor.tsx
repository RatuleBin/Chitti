"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";
import { btn } from "./ui";
import { useDialogDismiss } from "./useDialogDismiss";

const OUTPUT = 256; // what gets saved
const PREVIEW = 320; // preview canvas; CSS scales it to the box
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

/** zoom 1 = the picture just fills the square; x/y are offsets in preview pixels; rot counts quarter turns. */
type Placement = { zoom: number; x: number; y: number; rot: number };

/** Width/height of the picture as it stands after rotation. */
function rotatedSize(img: ImageBitmap, rot: number) {
  return rot % 2 === 0 ? { w: img.width, h: img.height } : { w: img.height, h: img.width };
}

/** Paints the picture into a square: cover-fit, then zoom, then offset, then rotation. */
function drawSquare(ctx: CanvasRenderingContext2D, img: ImageBitmap, size: number, p: Placement) {
  const { w, h } = rotatedSize(img, p.rot);
  const scale = (size / Math.min(w, h)) * p.zoom;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  ctx.save();
  ctx.translate(size / 2 + p.x, size / 2 + p.y);
  ctx.rotate((p.rot * Math.PI) / 2);
  ctx.scale(scale, scale);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  ctx.restore();
}

/** Offsets stay within the picture, so the square is always completely filled — no empty edges. */
function clampPlacement(p: Placement, img: ImageBitmap, size: number): Placement {
  const { w, h } = rotatedSize(img, p.rot);
  const scale = (size / Math.min(w, h)) * p.zoom;
  const mx = Math.max(0, (w * scale) / 2 - size / 2);
  const my = Math.max(0, (h * scale) / 2 - size / 2);
  return { ...p, x: Math.min(mx, Math.max(-mx, p.x)), y: Math.min(my, Math.max(-my, p.y)) };
}

type Drag = { px: number; py: number; x: number; y: number };
type Pinch = { dist: number; zoom: number; mx: number; my: number; x: number; y: number };

/**
 * "Adjust the photo": the square shows exactly what will be saved. Drag to move, slider or
 * pinch to zoom, rotate for pictures taken sideways. One tap saves a 256px square.
 */
export default function AvatarEditor({
  bitmap,
  saving = false,
  onCancel,
  onSave,
}: {
  bitmap: ImageBitmap;
  saving?: boolean;
  onCancel: () => void;
  onSave: (dataUrl: string) => Promise<void> | void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [p, setP] = useState<Placement>({ zoom: 1, x: 0, y: 0, rot: 0 });
  const dragRef = useRef<Drag | null>(null);
  const pinchRef = useRef<Pinch | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  // Stays active while saving so focus and the scroll lock do not jump back mid-save; Escape is just ignored then.
  useDialogDismiss(true, () => {
    if (!saving) onCancel();
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = canvas.height = PREVIEW;
    drawSquare(canvas.getContext("2d")!, bitmap, PREVIEW, p);
  }, [bitmap, p]);

  // Scrolling over the picture zooms it instead of scrolling the page (React's onWheel is passive).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setP((prev) => clampPlacement({ ...prev, zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.zoom - e.deltaY * 0.002)) }, bitmap, PREVIEW));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [bitmap]);

  const set = (patch: Partial<Placement>) => setP((prev) => clampPlacement({ ...prev, ...patch }, bitmap, PREVIEW));
  /** Pointer coordinates in preview pixels (the canvas is displayed smaller or larger than 320). */
  const toCanvas = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const k = PREVIEW / rect.width;
    return { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * k };
  };

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchRef.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: p.zoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, x: p.x, y: p.y };
      dragRef.current = null;
    } else {
      const c = toCanvas(e);
      dragRef.current = { px: c.x, py: c.y, x: p.x, y: p.y };
    }
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pinch = pinchRef.current;
    if (pinch && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const rect = e.currentTarget.getBoundingClientRect();
      const k = PREVIEW / rect.width;
      set({
        zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (pinch.zoom * dist) / Math.max(1, pinch.dist))),
        x: pinch.x + ((a.x + b.x) / 2 - pinch.mx) * k,
        y: pinch.y + ((a.y + b.y) / 2 - pinch.my) * k,
      });
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    const c = toCanvas(e);
    set({ x: d.x + (c.x - d.px), y: d.y + (c.y - d.py) });
  }

  function onPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(e.pointerId);
    dragRef.current = null;
    pinchRef.current = null;
  }

  async function save() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = OUTPUT;
    drawSquare(canvas.getContext("2d")!, bitmap, OUTPUT, p);
    await onSave(canvas.toDataURL("image/jpeg", 0.86));
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4 backdrop-blur-xs" onClick={() => !saving && onCancel()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Adjust the photo"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Adjust the photo</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              Drag to move, scroll or pinch to zoom. The square is exactly what others will see.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            aria-label="Close"
            className="grid size-8 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="mx-auto mt-4 aspect-square w-full max-w-[320px] overflow-hidden rounded-xl bg-slate-900 ring-1 ring-slate-200">
          <canvas
            ref={canvasRef}
            className="block size-full cursor-move touch-none select-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />
        </div>

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => set({ zoom: p.zoom - 0.25 })}
            disabled={p.zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
          >
            <ZoomOut className="size-4" />
          </button>
          <input
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.01}
            value={p.zoom}
            onChange={(e) => set({ zoom: Number(e.target.value) })}
            aria-label="Zoom"
            autoFocus
            className="min-w-0 flex-1 accent-brand-600"
          />
          <button
            type="button"
            onClick={() => set({ zoom: p.zoom + 0.25 })}
            disabled={p.zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
          >
            <ZoomIn className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => set({ rot: p.rot + 1 })}
            aria-label="Rotate 90 degrees"
            title="Rotate"
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50"
          >
            <RotateCw className="size-4" />
          </button>
          <span className="w-10 text-right text-[11px] tabular-nums text-slate-500">{Math.round(p.zoom * 100)}%</span>
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={saving} className={btn.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={saving} className={btn.primary}>
            {saving ? <Loader2 className="animate-spin" /> : <Check />}
            {saving ? "Saving…" : "Save photo"}
          </button>
        </div>
      </div>
    </div>
  );
}
