import { NextResponse, type NextRequest } from "next/server";
import { agentScript } from "@/lib/agent-script";
import { effectiveStatus, getSupportSession } from "@/lib/support";
import { getSettings } from "@/lib/settings";
import { markSupportOpened } from "@/lib/support";

export const dynamic = "force-dynamic";

/** Downloadable helper script, personalised with this session's token. */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const row = await getSupportSession(token);
  if (!row) return new NextResponse("This support link is not active.", { status: 404 });
  const status = effectiveStatus(row);
  if (status === "ended" || status === "expired") {
    return new NextResponse("This support request is closed. Ask for a new link.", { status: 410 });
  }
  await markSupportOpened(token).catch(() => {});

  const s = await getSettings();
  const origin = req.nextUrl.origin;
  const script = agentScript({
    server: (s.publicUrl || process.env.APP_URL || origin).replace(/\/+$/, ""),
    token,
    owner: s.ownerName || s.companyName || "your manager",
  });
  return new NextResponse(script, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="chitti-support-${token.slice(0, 6)}.ps1"`,
      "Cache-Control": "no-store",
    },
  });
}
