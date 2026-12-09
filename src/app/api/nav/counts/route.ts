import { NextResponse, type NextRequest } from "next/server";
import { navCounts } from "@/lib/nav";

export const dynamic = "force-dynamic";

/** Sidebar badges: overdue tasks, chats waiting on you, new team chat lines since the last one read. */
export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(await navCounts(Number(req.nextUrl.searchParams.get("chatSince")) || 0));
  } catch {
    return NextResponse.json({ inbox: 0, tasks: 0, chat: 0 });
  }
}
