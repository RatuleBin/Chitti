import { NextResponse } from "next/server";
import { isUpToDate, latestMainCommit, repoSlug, runningBuild } from "@/lib/version";

export const dynamic = "force-dynamic";

/**
 * What this server is actually running, next to what main says it should be running.
 * Behind-the-login only: the middleware guards every /api path that is not listed as public.
 */
export async function GET() {
  const running = runningBuild();
  const latest = await latestMainCommit();
  return NextResponse.json({
    ok: true,
    repo: repoSlug,
    running,
    latest,
    upToDate: isUpToDate(running, latest),
    compareUrl: running.commit && latest ? `https://github.com/${repoSlug}/compare/${running.commit}...main` : null,
    commitUrl: latest ? `https://github.com/${repoSlug}/commit/${latest.sha}` : `https://github.com/${repoSlug}/commits/main`,
  });
}
