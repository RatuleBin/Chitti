import { cachedValidity, rememberValidity } from "./remote";
import { effectiveStatus, getSupportSession } from "./support";

/**
 * The helper runs outside the dashboard login, so its calls are checked against the session
 * token instead. Answers are cached briefly so a 2 fps stream never hammers the database, and
 * ending a session clears that cache so the very next upload is refused.
 */
export async function agentSession(token: string): Promise<{ ok: boolean; ended: boolean }> {
  if (!token) return { ok: false, ended: false };
  const hit = cachedValidity(token);
  if (hit) return hit;

  const row = await getSupportSession(token);
  if (!row) {
    rememberValidity(token, { ok: false, ended: false });
    return { ok: false, ended: false };
  }
  const status = effectiveStatus(row);
  const ended = status === "ended" || status === "expired";
  const result = { ok: !ended, ended };
  rememberValidity(token, result);
  return result;
}
