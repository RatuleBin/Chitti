import { NextResponse, type NextRequest } from "next/server";
import { getCacheStats, runCacheClean } from "@/lib/cache";

export const dynamic = "force-dynamic";

/** What the cache cleaner can see right now: storage used vs space it can take back. */
export async function GET() {
  try {
    return NextResponse.json({ stats: await getCacheStats() });
  } catch (err) {
    console.error("[chitti] cache stats failed:", err);
    return NextResponse.json({ error: "Could not read storage stats" }, { status: 500 });
  }
}

/** Clean on demand. Only leftovers, old deploy logs and stale job keys are removed. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { keepDays?: unknown } | null;
  const keepDays =
    body && typeof body.keepDays === "number" && Number.isFinite(body.keepDays) ? body.keepDays : undefined;
  try {
    const result = await runCacheClean({ keepDays, forceScan: true });
    return NextResponse.json({ ok: true, result, stats: await getCacheStats() });
  } catch (err) {
    console.error("[chitti] cache clean failed:", err);
    return NextResponse.json({ error: "Could not clean the cache" }, { status: 500 });
  }
}
