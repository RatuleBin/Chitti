/** Optional admin protection: set ADMIN_PASSWORD to require login for the dashboard. */
export const AUTH_COOKIE = "chitti_admin";

export function isAuthEnabled() {
  return Boolean(process.env.ADMIN_PASSWORD);
}

export async function authToken(): Promise<string> {
  const data = new TextEncoder().encode(`chitti-admin:${process.env.ADMIN_PASSWORD ?? ""}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
