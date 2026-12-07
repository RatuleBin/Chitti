import { NextResponse } from "next/server";
import { agentDownloadUrl } from "@/lib/remoteDownload";

export const dynamic = "force-dynamic";

/** One stable Chitti address for the agent, wherever the file actually lives. */
export function GET() {
  return NextResponse.redirect(agentDownloadUrl(), 302);
}
