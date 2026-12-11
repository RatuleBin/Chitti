import { NextResponse, type NextRequest } from "next/server";
import { gunzip } from "node:zlib";
import { promisify } from "node:util";
import { readBackupFile, restoreWorkspaceExport } from "@/lib/backup";

export const dynamic = "force-dynamic";

const gunzipAsync = promisify(gunzip);

/**
 * Puts a snapshot back into the workspace — the restore the recovery message promises.
 * Body: `{ "snapshot": "chitti-2026-12-11-1414.json.gz" }` for a file on the server, or
 * `{ "export": { …a downloaded backup JSON… } }` for one from the browser. Every row lands
 * by id, so a restore overwrites what an id holds and leaves the rest alone.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { snapshot?: unknown; export?: unknown };
  let data: Record<string, unknown> | null = null;
  if (typeof body.snapshot === "string") {
    const file = await readBackupFile(body.snapshot);
    if (!file) return NextResponse.json({ error: "That snapshot is not on the server any more." }, { status: 404 });
    try {
      data = JSON.parse((await gunzipAsync(file)).toString("utf8")) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "That snapshot could not be read." }, { status: 400 });
    }
  } else if (body.export && typeof body.export === "object" && !Array.isArray(body.export)) {
    data = body.export as Record<string, unknown>;
  } else {
    return NextResponse.json({ error: "Send a snapshot name or the backup JSON itself." }, { status: 400 });
  }
  if (data.app !== "chitti") {
    return NextResponse.json({ error: "That file is not a Chitti backup." }, { status: 400 });
  }
  try {
    const restored = await restoreWorkspaceExport(data);
    return NextResponse.json({ ok: true, restored });
  } catch (err) {
    console.error("[chitti] restore failed:", err);
    // Row-by-row: a stop partway leaves the earlier tables in place. Say so honestly.
    return NextResponse.json(
      { error: "The restore stopped partway — earlier tables are in place, later ones are not. See the server log." },
      { status: 500 },
    );
  }
}
