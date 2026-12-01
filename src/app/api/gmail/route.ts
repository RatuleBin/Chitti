import { desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { gmailProducts } from "@/db/schema";
import { ingestPastedEmailText, syncGmailInboxNow } from "@/lib/gmail";
import { sanitizeHumanText } from "@/lib/humanize";
import { getSettings, updateSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

async function listProducts() {
  return db.select().from(gmailProducts).orderBy(desc(gmailProducts.id)).limit(40);
}

function productsSummary(products: Awaited<ReturnType<typeof listProducts>>) {
  if (!products.length) return "No products or subscriptions collected from Gmail yet.";
  const active = products.filter((p) => p.status === "active" || p.status === "trial");
  const names = products.slice(0, 4).map((p) => `${p.name}${p.price ? ` (${p.price})` : ""}`).join(", ");
  return `You have ${products.length} saved product${products.length === 1 ? "" : "s"} from Gmail, ${active.length} active. Recent: ${names}.`;
}

export async function GET() {
  await ensureDb();
  const [s, products] = await Promise.all([getSettings(), listProducts()]);
  return NextResponse.json({
    products,
    productsSummary: productsSummary(products),
    gmail: {
      email: s.gmailEmail || process.env.GMAIL_EMAIL || "",
      hasAppPassword: Boolean((s.gmailAppPassword || process.env.GMAIL_APP_PASSWORD || "").trim()),
      autoSync: s.gmailAutoSync,
      lastSyncedAt: s.gmailLastSyncedAt,
    },
  });
}

export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "ingest";

  if (action === "save_config") {
    const patch: Record<string, unknown> = {};
    if (typeof body.gmailEmail === "string") patch.gmailEmail = body.gmailEmail.trim();
    if (typeof body.gmailAppPassword === "string" && body.gmailAppPassword.trim() !== "••••••••") {
      patch.gmailAppPassword = body.gmailAppPassword.trim();
    }
    if (typeof body.gmailAutoSync === "boolean") patch.gmailAutoSync = body.gmailAutoSync;

    const updated = await updateSettings(patch);
    return NextResponse.json({
      ok: true,
      gmail: {
        email: updated.gmailEmail,
        hasAppPassword: Boolean(updated.gmailAppPassword),
        autoSync: updated.gmailAutoSync,
        lastSyncedAt: updated.gmailLastSyncedAt,
      },
    });
  }

  if (action === "sync_imap") {
    try {
      const s = await getSettings();
      const res = await syncGmailInboxNow(s);
      const products = await listProducts();
      return NextResponse.json({
        ok: true,
        scanned: res.scanned,
        addedCount: res.added.length,
        skippedCount: res.skipped,
        products,
        productsSummary: productsSummary(products),
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not sync Gmail inbox." },
        { status: 400 },
      );
    }
  }

  if (action === "add_manual") {
    const name = typeof body.name === "string" ? sanitizeHumanText(body.name.trim()).slice(0, 120) : "";
    if (!name) return NextResponse.json({ error: "Enter a product or subscription name." }, { status: 400 });
    const vendor = typeof body.vendor === "string" ? sanitizeHumanText(body.vendor.trim()).slice(0, 80) : "Vendor";
    const price = typeof body.price === "string" ? sanitizeHumanText(body.price.trim()).slice(0, 40) : "";
    const category = typeof body.category === "string" ? body.category : "software";
    const billingCycle = typeof body.billingCycle === "string" ? body.billingCycle : "monthly";
    const renewalDate =
      typeof body.renewalDate === "string" && body.renewalDate.trim() ? sanitizeHumanText(body.renewalDate.trim()) : null;

    const summary = sanitizeHumanText(
      `${name} from ${vendor}${price ? ` at ${price}` : ""}${
        billingCycle !== "one_time" ? ` (${billingCycle})` : ""
      }${renewalDate ? `, renewing ${renewalDate}` : ""}.`,
    );

    const [created] = await db
      .insert(gmailProducts)
      .values({
        name,
        vendor,
        category,
        price,
        billingCycle,
        status: "active",
        renewalDate,
        summary,
        sourceFrom: vendor,
        sourceSubject: `${name} subscription`,
      })
      .returning();

    return NextResponse.json({ product: created }, { status: 201 });
  }

  // Default: ingest pasted email / receipt text
  const rawText = typeof body.rawText === "string" ? body.rawText.trim() : "";
  if (!rawText) {
    return NextResponse.json({ error: "Paste an order, invoice, or subscription email first." }, { status: 400 });
  }
  const { added } = await ingestPastedEmailText(rawText);
  const products = await listProducts();
  return NextResponse.json({
    ok: true,
    added,
    products,
    productsSummary: productsSummary(products),
  });
}

export async function DELETE(req: NextRequest) {
  await ensureDb();
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await db.delete(gmailProducts).where(eq(gmailProducts.id, id));
  return NextResponse.json({ ok: true });
}
