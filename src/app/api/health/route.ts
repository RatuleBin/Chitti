import { db, ensureDb } from "@/db";
import { sql } from "drizzle-orm";
import { getAIConfig } from "@/lib/ai";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureDb();
    await db.execute(sql`select 1`);
    const ai = getAIConfig();
    return Response.json({
      ok: true,
      ai: { configured: ai.configured, provider: ai.provider },
    });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
}
