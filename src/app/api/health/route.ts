import { db, ensureDb } from "@/db";
import { sql } from "drizzle-orm";
import { runningBuild } from "@/lib/version";

export const dynamic = "force-dynamic";

export async function GET() {
  const build = runningBuild();
  try {
    await ensureDb();
    await db.execute(sql`select 1`);
    // The commit lets a shell check answer "is the deploy live?" without trusting the run badge.
    return Response.json({ ok: true, commit: build.commit || null, builtAt: build.builtAt || null });
  } catch {
    return Response.json({ ok: false, commit: build.commit || null }, { status: 500 });
  }
}
