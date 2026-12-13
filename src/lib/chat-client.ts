/**
 * Browser-side pieces of the team chat, kept free of server imports so the chat component
 * and the sidebar can share them.
 */

/** Where the chat remembers the last line read, for the unread badge on the sidebar and the portal tab. */
export const CHAT_SEEN_KEY = "chitti:chat-seen";

export type ReactionKind = "thumbs_up" | "heart" | "laugh" | "check";
export const REACTION_KINDS: ReactionKind[] = ["thumbs_up", "heart", "laugh", "check"];

/** A photo as the chat accepts it: at most 1600 px on its long side, JPEG, so it uploads quickly on mobile data. */
export async function shrinkImage(file: File, max = 1600, quality = 0.82): Promise<string | null> {
  if (!file.type.startsWith("image/") || file.size > 25 * 1024 * 1024) return null;
  let bitmap: ImageBitmap | HTMLImageElement | null = null;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    bitmap = await new Promise<HTMLImageElement | null>((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  }
  if (!bitmap) return null;
  const width = "width" in bitmap ? bitmap.width : 0;
  const height = "height" in bitmap ? bitmap.height : 0;
  const scale = Math.min(1, max / Math.max(width, height, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if ("close" in bitmap) bitmap.close();
  return canvas.toDataURL("image/jpeg", quality);
}

/** The shrunken photo comes back as a data URL; the upload goes out as a real file part. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, base64] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] || "image/jpeg";
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
