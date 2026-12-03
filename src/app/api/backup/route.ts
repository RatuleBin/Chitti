import { NextResponse, type NextRequest } from "next/server";
import { buildWorkspaceExport, createBackup, getBackupState, readBackupFile } from "@/lib/backup";

export const dynamic = "force-dynamic";

/**
 * GET            → fresh JSON export, downloaded as a file
 * GET ?snapshot= → an existing gzipped snapshot from the server
 * GET ?meta=1    → what snapshots exist (used by Settings)
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const snapshot = params.get("snapshot");

  if (snapshot) {
    const file = await readBackupFile(snapshot);
    if (!file) return NextResponse.json({ error: "Snapshot not found" }, { status: 404 });
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${snapshot}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (params.get("meta")) {
    return NextResponse.json({ state: await getBackupState() });
  }

  const data = await buildWorkspaceExport();
  const name = `chitti-backup-${data.generatedAt.slice(0, 10)}.json`;
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

/** Takes a server-side snapshot right now (the automatic one runs once a day). */
export async function POST() {
  try {
    const made = await createBackup();
    return NextResponse.json({ ok: true, backup: made, state: await getBackupState() });
  } catch (err) {
    console.error("[chitti] backup failed:", err);
    return NextResponse.json({ error: "Could not write the backup" }, { status: 500 });
  }
}
