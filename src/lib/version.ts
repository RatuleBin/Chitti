/**
 * "Did the deploy land?" used to be a shell question: ssh in, run git log, compare by eye.
 * These helpers answer it from inside the dashboard instead.
 *
 * The running commit is stamped into the bundle by scripts/update-vps.sh (NEXT_PUBLIC_BUILD_SHA),
 * so it describes the code actually serving traffic — not whatever is on disk or on GitHub.
 */
const REPO = (process.env.GITHUB_REPO || "RatuleBin/Chitti").trim() || "RatuleBin/Chitti";

export const repoSlug = REPO;

export type BuildInfo = {
  /** Short sha of the commit this build was made from, or "" when built outside the deploy script. */
  commit: string;
  builtAt: string;
};

export type LatestCommit = {
  sha: string;
  shortSha: string;
  message: string;
  date: string;
};

export function runningBuild(): BuildInfo {
  return {
    commit: (process.env.NEXT_PUBLIC_BUILD_SHA || "").trim().slice(0, 7),
    builtAt: (process.env.NEXT_PUBLIC_BUILD_TIME || "").trim(),
  };
}

let cache: { at: number; value: LatestCommit | null } = { at: 0, value: null };
const CACHE_MS = 5 * 60_000;

/**
 * Newest commit on main, according to GitHub. Cached for five minutes: Settings is opened rarely,
 * and an unauthenticated GitHub API call is rate limited to 60 an hour per IP.
 * Returns null (never throws) when GitHub is unreachable — a version card must not break Settings.
 */
export async function latestMainCommit(): Promise<LatestCommit | null> {
  if (cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/commits?sha=main&per_page=1`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "chitti-dashboard" },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return cache.value;
    const rows = (await res.json()) as Array<{
      sha?: string;
      commit?: { message?: string; committer?: { date?: string } };
    }>;
    const first = Array.isArray(rows) ? rows[0] : undefined;
    if (!first?.sha) return cache.value;
    const value: LatestCommit = {
      sha: first.sha,
      shortSha: first.sha.slice(0, 7),
      message: (first.commit?.message || "").split("\n")[0].slice(0, 120),
      date: first.commit?.committer?.date || "",
    };
    cache = { at: Date.now(), value };
    return value;
  } catch {
    return cache.value;
  }
}

/** true = running the newest commit, false = behind, null = cannot tell (no stamp, or GitHub down). */
export function isUpToDate(running: BuildInfo, latest: LatestCommit | null): boolean | null {
  if (!running.commit || !latest) return null;
  return latest.sha.startsWith(running.commit);
}
