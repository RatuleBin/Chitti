/**
 * The address teammates should open. Prefers an explicit APP_URL, then the request's own
 * host (so the link always points at whatever domain the dashboard is being used from).
 */
export function publicBaseUrl(headers?: Headers | null): string {
  const configured = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const host = (headers?.get("x-forwarded-host") || headers?.get("host") || "").split(",")[0].trim();
  if (!host) return "";
  const proto = (headers?.get("x-forwarded-proto") || "").split(",")[0].trim() || (/^(localhost|127\.|\[::1\])/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

export function portalUrl(base: string, token: string, taskId?: number | null): string {
  const url = `${base.replace(/\/+$/, "")}/m/${token}`;
  // `?task=<id>` opens the teammate's portal with that task expanded and scrolled into view.
  return taskId ? `${url}?task=${taskId}` : url;
}

/**
 * Finds web addresses inside plain text, so the portal can make them clickable and the message
 * sanitizer can leave them alone (it would otherwise turn a URL's hyphens into spaces). Besides
 * http(s) and www. addresses it recognises bare domains with a common ending, such as
 * figma.com/file/abc, which is how people usually paste them.
 */
const URL_SOURCE =
  String.raw`(?:https?:\/\/|www\.)[^\s<>"'()]+` +
  String.raw`|\b[a-z\d-]+\.(?:com|org|net|io|dev|app|co|bd|ai|design|me|info|tv|cloud|gg)\b(?:\/[^\s<>"'()]*)?`;

export type TextPiece = { kind: "text"; text: string } | { kind: "url"; text: string; href: string };

export function splitOnUrls(text: string): TextPiece[] {
  const out: TextPiece[] = [];
  let last = 0;
  for (const m of text.matchAll(new RegExp(URL_SOURCE, "gi"))) {
    const idx = m.index ?? 0;
    // A bare word after "@" or "/" belongs to an email address or a path, not a link of its own.
    const before = idx > 0 ? text[idx - 1] : "";
    if (!/^(https?:\/\/|www\.)/i.test(m[0]) && /[@/]/.test(before)) continue;
    // Trailing punctuation belongs to the sentence, not to the address.
    const url = m[0].replace(/[.,;:!?)]+$/, "");
    if (idx > last) out.push({ kind: "text", text: text.slice(last, idx) });
    out.push({ kind: "url", text: url, href: /^https?:\/\//i.test(url) ? url : `https://${url}` });
    if (url.length < m[0].length) out.push({ kind: "text", text: m[0].slice(url.length) });
    last = idx + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}
