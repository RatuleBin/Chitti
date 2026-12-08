import { NextResponse, type NextRequest } from "next/server";
import { endSupportRequest } from "@/lib/support";

export const dynamic = "force-dynamic";

/** Close a request: the code stops being shown and the page tells the teammate it is done. */
export async function PATCH(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const num = Number(id);
  const ok = await endSupportRequest(Number.isInteger(num) && num > 0 ? num : id);
  if (!ok) return NextResponse.json({ ok: false, error: "Request not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
