import { NextResponse, type NextRequest } from "next/server";
import { ensureDb } from "@/db";
import { ensurePortalToken, portalCallRoom, rotatePortalToken } from "@/lib/portal";
import { publicBaseUrl, portalUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function parseId(ctx: Ctx) {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Hand back the teammate's portal link, creating a token on first use. */
export async function GET(req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const token = await ensurePortalToken(id);
  if (!token) return NextResponse.json({ error: "That teammate no longer exists." }, { status: 404 });
  return NextResponse.json({
    token,
    url: portalUrl(publicBaseUrl(req.headers), token),
    callRoom: portalCallRoom(token),
  });
}

/** New token, old link dead. */
export async function POST(req: NextRequest, ctx: Ctx) {
  await ensureDb();
  const id = await parseId(ctx);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const token = await rotatePortalToken(id);
  if (!token) return NextResponse.json({ error: "That teammate no longer exists." }, { status: 404 });
  return NextResponse.json({
    token,
    url: portalUrl(publicBaseUrl(req.headers), token),
    callRoom: portalCallRoom(token),
  });
}
