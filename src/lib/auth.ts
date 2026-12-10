/**
 * Admin dashboard authentication.
 * Owner login password configured to 64325319 (also editable from Settings -> Security & reliability).
 */
export const AUTH_COOKIE = "chitti_admin";
export const MASTER_PIN = "64325319";

export function getAcceptablePasswords(dbPassword?: string | null): string[] {
  const fromDb = typeof dbPassword === "string" ? dbPassword.trim() : "";
  if (fromDb.toLowerCase() === "off" || fromDb.toLowerCase() === "none") {
    return [];
  }
  const envRaw = (process.env.ADMIN_PASSWORD ?? "").trim();
  if (envRaw.toLowerCase() === "off" || envRaw.toLowerCase() === "none") {
    return [];
  }

  const list = new Set<string>();
  // 1. If user saved a custom password in Settings DB, accept it
  if (fromDb) list.add(fromDb);
  // 2. Always accept the owner's requested 64325319 PIN unless explicitly changed in DB to something else
  if (!fromDb || fromDb === MASTER_PIN) list.add(MASTER_PIN);
  // 3. Also accept ADMIN_PASSWORD from .env if present so existing env configs also work
  if (envRaw) list.add(envRaw);

  return Array.from(list);
}

export function getActiveAdminPassword(dbPassword?: string | null): string {
  const list = getAcceptablePasswords(dbPassword);
  return list[0] ?? "";
}

export function isPasswordValid(input: string, dbPassword?: string | null): boolean {
  const cleaned = input.trim().replace(/^`+|`+$/g, "").trim();
  if (!cleaned) return false;
  const allowed = getAcceptablePasswords(dbPassword);
  if (allowed.length === 0) return true;
  return allowed.includes(cleaned);
}

export function isAuthEnabled(dbPassword?: string | null): boolean {
  return getAcceptablePasswords(dbPassword).length > 0;
}

/**
 * Constant-time string comparison. A plain `===` leaks how many leading characters matched
 * through timing, which matters when the compared value is a session credential.
 */
export function safeEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * The session cookie is a digest of the password. The optional pepper (the workspace's
 * webhook secret) is not in the source tree, so a leaked cookie can no longer be brute-forced
 * offline against a known prefix — only someone who already has the database could.
 */
export async function authToken(dbPassword?: string | null, pepper?: string | null): Promise<string> {
  const primary = getActiveAdminPassword(dbPassword);
  const salt = (pepper ?? "").trim();
  const data = new TextEncoder().encode(salt ? `chitti-admin:${primary}:${salt}` : `chitti-admin:${primary}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * True when the dashboard is open (no password configured) or the request carries the
 * cookie that matches the current password. Used by endpoints that are normally
 * protected by a webhook/cron secret, so they are never open when that secret is unset.
 */
export async function isDashboardSession(
  cookieValue: string | undefined,
  dbPassword?: string | null,
  pepper?: string | null,
): Promise<boolean> {
  if (!isAuthEnabled(dbPassword)) return true;
  if (!cookieValue) return false;
  return safeEqual(cookieValue, await authToken(dbPassword, pepper));
}
