import { NextResponse } from "next/server";
import { navCounts } from "@/lib/nav";

export const dynamic = "force-dynamic";

/** Sidebar badges: overdue tasks, chats waiting on you, unanswered support requests. */
export async function GET() {
  try {
    return NextResponse.json(await navCounts());
  } catch {
    return NextResponse.json({ inbox: 0, tasks: 0, support: 0 });
  }
}
