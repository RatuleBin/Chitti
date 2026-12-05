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

export function portalUrl(base: string, token: string): string {
  return `${base.replace(/\/+$/, "")}/m/${token}`;
}
