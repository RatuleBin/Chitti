/**
 * Admin dashboard authentication.
 * Default login password configured for Ratul: 64325319 (overrideable via ADMIN_PASSWORD env var;
 * set ADMIN_PASSWORD=off to disable login).
 */
export const AUTH_COOKIE = "chitti_admin";
export const DEFAULT_ADMIN_PASSWORD = "";
export const CONFIGURED_ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD ?? "64325319").trim();

export function getActiveAdminPassword(dbPassword?: string | null): string {
  const envRaw = process.env.ADMIN_PASSWORD;
  if (envRaw !== undefined) {
    const trimmed = envRaw.trim();
    if (trimmed.toLowerCase() === "off" || trimmed.toLowerCase() === "none" || trimmed === "") {
      return "";
    }
    return trimmed;
  }
  const fromDb = typeof dbPassword === "string" ? dbPassword.trim() : "";
  if (fromDb.toLowerCase() === "off" || fromDb.toLowerCase() === "none") return "";
  return fromDb || "64325319";
}

export function isAuthEnabled(dbPassword?: string | null): boolean {
  return Boolean(getActiveAdminPassword(dbPassword));
}

export async function authToken(passwordOverride?: string | null): Promise<string> {
  const pw = getActiveAdminPassword(passwordOverride);
  const data = new TextEncoder().encode(`chitti-admin:${pw}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
