"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2, X } from "lucide-react";
import { Avatar } from "./ui";
import { toast } from "./Toast";
import { cn } from "@/lib/utils";

/** Any picture becomes a small square JPEG (~20 KB): centered crop, 256px, no upload of a 6 MB photo. */
async function toSquareDataUrl(file: File, size = 256): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser could not process the picture.");
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", 0.86);
}

/**
 * A profile picture you can click. Shows the photo or the initials; one click opens the file
 * picker, the picture is cropped and shrunk in the browser and saved straight away.
 */
export default function AvatarPicker({
  name,
  src,
  kind,
  id,
  size = "lg",
  onSaved,
  className,
}: {
  name: string;
  src?: string | null;
  kind: "member" | "client";
  id: number;
  size?: "sm" | "md" | "lg";
  /** Called with the saved data URL ("" when removed) so a list can update in place. */
  onSaved?: (avatar: string) => void;
  className?: string;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  // undefined = nothing changed yet, so the parent's value stays the source of truth.
  const [local, setLocal] = useState<string | undefined>(undefined);
  const shown = local === undefined ? src ?? "" : local;

  async function save(avatar: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/${kind}s/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not save that photo.");
      setLocal(avatar);
      onSaved?.(avatar);
      toast(avatar ? "Photo updated" : "Photo removed");
      // Server-rendered pages (the teammate or client page) pick the new picture up on refresh.
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not read that picture", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("group relative inline-flex shrink-0", className)}>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        title={shown ? "Change photo" : "Add a photo"}
        aria-label={shown ? `Change the photo of ${name}` : `Add a photo for ${name}`}
        className="relative rounded-full disabled:opacity-70"
      >
        <Avatar name={name} size={size} src={shown} />
        <span
          className={cn(
            "absolute -bottom-0.5 -right-0.5 grid size-5 place-items-center rounded-full text-white ring-2 ring-white transition",
            shown ? "bg-slate-700 group-hover:bg-brand-600" : "bg-brand-600 group-hover:bg-brand-700",
          )}
        >
          {busy ? <Loader2 className="size-3 animate-spin" /> : <Camera className="size-3" />}
        </span>
      </button>
      {shown && !busy ? (
        <button
          type="button"
          onClick={() => void save("")}
          title="Remove photo"
          aria-label={`Remove the photo of ${name}`}
          className="absolute -left-1 -top-1 grid size-5 place-items-center rounded-full bg-white text-slate-500 shadow ring-1 ring-slate-200 transition hover:text-rose-600"
        >
          <X className="size-3" />
        </button>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void toSquareDataUrl(file).then(save).catch(() => toast("Could not read that picture — try a JPG or PNG.", "error"));
        }}
      />
    </div>
  );
}
