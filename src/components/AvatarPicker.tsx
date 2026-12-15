"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2, X } from "lucide-react";
import { Avatar } from "./ui";
import AvatarEditor from "./AvatarEditor";
import { toast } from "./Toast";
import { cn } from "@/lib/utils";

/**
 * A profile picture you can click. Shows the photo or the initials; one click opens the file
 * picker, the "Adjust the photo" dialog lets you move, zoom and rotate it, then it is saved as a
 * 256px square. `saveUrl` is a PATCH endpoint that accepts { avatar } — the dashboard's member or
 * client route, or a teammate's own portal endpoint.
 */
export default function AvatarPicker({
  name,
  src,
  saveUrl,
  size = "lg",
  shape = "circle",
  onSaved,
  className,
  titleAdd = "Add a photo",
  titleChange = "Change photo",
}: {
  name: string;
  src?: string | null;
  saveUrl: string;
  size?: "sm" | "md" | "lg" | "xl" | "2xl";
  /** "rounded" shows a rounded square — for a client or company logo. */
  shape?: "circle" | "rounded";
  /** Called with the saved data URL ("" when removed) so a list can update in place. */
  onSaved?: (avatar: string) => void;
  className?: string;
  titleAdd?: string;
  titleChange?: string;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  // undefined = nothing changed yet, so the parent's value stays the source of truth.
  const [local, setLocal] = useState<string | undefined>(undefined);
  const [editing, setEditing] = useState<ImageBitmap | null>(null);
  const shown = local === undefined ? src ?? "" : local;

  /** Resolves true when the server has the new picture. */
  async function save(avatar: string) {
    setBusy(true);
    try {
      const res = await fetch(saveUrl, {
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
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not read that picture", "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function closeEditor() {
    editing?.close?.();
    setEditing(null);
  }

  return (
    <div className={cn("group relative inline-flex shrink-0", className)}>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        title={shown ? titleChange : titleAdd}
        aria-label={shown ? `${titleChange}: ${name}` : `${titleAdd}: ${name}`}
        className="relative rounded-full disabled:opacity-70"
      >
        <Avatar name={name} size={size} src={shown} shape={shape} />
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
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          if (file.size > 25 * 1024 * 1024) {
            toast("That picture is too large — use one under 25 MB.", "error");
            return;
          }
          // "from-image" honours the camera's orientation tag, so phone photos arrive upright.
          try {
            const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
            setEditing(bitmap);
          } catch {
            toast("Could not read that picture — try a JPG or PNG.", "error");
          }
        }}
      />
      {editing ? (
        <AvatarEditor
          bitmap={editing}
          saving={busy}
          onCancel={closeEditor}
          onSave={async (dataUrl) => {
            // Keep the editor open on failure so the crop is not lost — the toast says what went wrong.
            if (await save(dataUrl)) closeEditor();
          }}
        />
      ) : null}
    </div>
  );
}
