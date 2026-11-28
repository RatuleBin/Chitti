import tls from "node:tls";
import { desc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { gmailProducts, settings, type GmailProduct, type Settings } from "@/db/schema";
import { chatCompletion, getAIConfig, resolveModel } from "./ai";
import { logActivity } from "./data";
import { polishGrammarOffline, sanitizeHumanText } from "./humanize";
import { saveMemoryRule } from "./manager";
import { getSettings } from "./settings";

export type RawEmailItem = {
  messageId: string;
  subject: string;
  from: string;
  date: string;
  body: string;
};

export type ExtractedProduct = {
  name: string;
  vendor: string;
  category: "software" | "cloud" | "ecommerce" | "domain" | "hardware" | "service";
  price: string;
  billingCycle: "monthly" | "yearly" | "one_time";
  status: "active" | "shipped" | "delivered" | "trial" | "cancelled" | "renewal_due";
  orderRef: string;
  renewalDate: string | null;
  purchaseDate: string | null;
  summary: string;
};

// ---------- Lightweight Zero-Dependency Gmail IMAP TLS Client ----------

function decodeMimeWords(input: string): string {
  return input.replace(/=\?([^?]+)\?([BQbq])\?([^?]*)\?=/g, (_m, charset: string, enc: string, text: string) => {
    try {
      const cs = charset.toLowerCase() === "utf-8" ? "utf8" : "latin1";
      if (enc.toUpperCase() === "B") {
        return Buffer.from(text, "base64").toString(cs as BufferEncoding);
      }
      const qp = text
        .replace(/_/g, " ")
        .replace(/=([0-9A-Fa-f]{2})/g, (_x, hex: string) => String.fromCharCode(parseInt(hex, 16)));
      return Buffer.from(qp, "binary").toString(cs as BufferEncoding);
    } catch {
      return text;
    }
  });
}

function cleanEmailBody(raw: string): string {
  // Strip HTML tags, quoted-printable soft breaks, and extra whitespace
  return raw
    .replace(/=\r?\n/g, "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2500);
}

function parseRawRfc822(raw: string, fallbackId: string): RawEmailItem {
  const splitIdx = raw.indexOf("\r\n\r\n");
  const headerPart = (splitIdx >= 0 ? raw.slice(0, splitIdx) : raw).replace(/\r?\n[ \t]+/g, " ");
  const bodyPart = splitIdx >= 0 ? raw.slice(splitIdx + 4) : "";

  const getHeader = (name: string) => {
    const m = new RegExp(`^${name}:\\s*(.+)$`, "im").exec(headerPart);
    return m ? decodeMimeWords(m[1].trim()) : "";
  };

  const subject = getHeader("Subject") || "Order or Product Update";
  const from = getHeader("From") || "Unknown Sender";
  const date = getHeader("Date") || new Date().toISOString().slice(0, 10);
  const messageId = getHeader("Message-ID") || fallbackId;

  return {
    messageId: messageId.slice(0, 180),
    subject: subject.slice(0, 240),
    from: from.slice(0, 180),
    date,
    body: cleanEmailBody(bodyPart),
  };
}

export async function fetchRecentGmailProductsImap(
  email: string,
  appPassword: string,
  maxMessages = 20,
): Promise<RawEmailItem[]> {
  const cleanEmail = email.trim();
  const cleanPass = appPassword.replace(/\s+/g, "").trim();
  if (!cleanEmail || !cleanPass) {
    throw new Error("Enter both your Gmail address and 16 character Gmail App Password first.");
  }

  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: "imap.gmail.com", port: 993, servername: "imap.gmail.com" });
    let buffer = "";
    let step = 0;
    let uids: string[] = [];
    let fetchIdx = 0;
    const collected: RawEmailItem[] = [];

    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("Gmail IMAP connection timed out."));
    }, 25_000);

    const finish = (err?: Error) => {
      clearTimeout(timer);
      try {
        socket.end();
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve(collected);
    };

    const send = (tag: string, cmd: string) => {
      socket.write(`${tag} ${cmd}\r\n`);
    };

    socket.on("error", (err) => finish(new Error(`Gmail connection error: ${err.message}`)));

    socket.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");

      if (step === 0 && /\* OK/i.test(buffer)) {
        buffer = "";
        step = 1;
        const escapedUser = cleanEmail.replace(/"/g, '\\"');
        const escapedPass = cleanPass.replace(/"/g, '\\"');
        send("A1", `LOGIN "${escapedUser}" "${escapedPass}"`);
        return;
      }

      if (step === 1 && /A1 (OK|NO|BAD)/i.test(buffer)) {
        if (!/A1 OK/i.test(buffer)) {
          finish(
            new Error(
              "Gmail rejected the login. Make sure 2 Step Verification is enabled on Google and use a 16 character Gmail App Password.",
            ),
          );
          return;
        }
        buffer = "";
        step = 2;
        send("A2", 'SELECT "INBOX"');
        return;
      }

      if (step === 2 && /A2 (OK|NO|BAD)/i.test(buffer)) {
        if (!/A2 OK/i.test(buffer)) {
          finish(new Error("Could not open Gmail INBOX."));
          return;
        }
        buffer = "";
        step = 3;
        // Search product, receipt, invoice, subscription, order, domain, or license emails via Gmail X-GM-RAW
        send(
          "A3",
          'UID SEARCH X-GM-RAW "(receipt OR invoice OR order OR subscription OR renewal OR billing OR purchase OR license OR shipped)"',
        );
        return;
      }

      if (step === 3 && /A3 (OK|NO|BAD)/i.test(buffer)) {
        const searchLine = /\* SEARCH([\d\s]*)/i.exec(buffer);
        if (searchLine && searchLine[1].trim()) {
          const allIds = searchLine[1].trim().split(/\s+/).filter(Boolean);
          uids = allIds.slice(-maxMessages).reverse();
        }
        buffer = "";
        if (!uids.length) {
          send("A9", "LOGOUT");
          finish();
          return;
        }
        step = 4;
        fetchIdx = 0;
        send(`F${fetchIdx}`, `UID FETCH ${uids[fetchIdx]} (BODY.PEEK[HEADER.FIELDS (SUBJECT FROM DATE MESSAGE-ID)] BODY.PEEK[TEXT]<0.4000>)`);
        return;
      }

      if (step === 4 && new RegExp(`F${fetchIdx} (OK|NO|BAD)`, "i").test(buffer)) {
        collected.push(parseRawRfc822(buffer, `gmail-uid-${uids[fetchIdx]}`));
        buffer = "";
        fetchIdx++;
        if (fetchIdx >= uids.length) {
          step = 5;
          send("A9", "LOGOUT");
          finish();
        } else {
          send(
            `F${fetchIdx}`,
            `UID FETCH ${uids[fetchIdx]} (BODY.PEEK[HEADER.FIELDS (SUBJECT FROM DATE MESSAGE-ID)] BODY.PEEK[TEXT]<0.4000>)`,
          );
        }
      }
    });
  });
}

// ---------- Intelligent Product, Subscription & Order Extractor ----------

const KNOWN_VENDORS: Array<{ pattern: RegExp; vendor: string; category: ExtractedProduct["category"] }> = [
  { pattern: /\bvercel\b/i, vendor: "Vercel", category: "cloud" },
  { pattern: /\b(aws|amazon web services)\b/i, vendor: "AWS", category: "cloud" },
  { pattern: /\bamazon\b/i, vendor: "Amazon", category: "ecommerce" },
  { pattern: /\b(openai|chatgpt)\b/i, vendor: "OpenAI", category: "software" },
  { pattern: /\bopenrouter\b/i, vendor: "OpenRouter", category: "software" },
  { pattern: /\banthropic|claude\b/i, vendor: "Anthropic", category: "software" },
  { pattern: /\bgithub\b/i, vendor: "GitHub", category: "software" },
  { pattern: /\bcloudflare\b/i, vendor: "Cloudflare", category: "domain" },
  { pattern: /\bnamecheap\b/i, vendor: "Namecheap", category: "domain" },
  { pattern: /\bgodaddy\b/i, vendor: "GoDaddy", category: "domain" },
  { pattern: /\bdigitalocean\b/i, vendor: "DigitalOcean", category: "cloud" },
  { pattern: /\bhetzner\b/i, vendor: "Hetzner", category: "cloud" },
  { pattern: /\brailway\b/i, vendor: "Railway", category: "cloud" },
  { pattern: /\brender\b/i, vendor: "Render", category: "cloud" },
  { pattern: /\bsupabase\b/i, vendor: "Supabase", category: "cloud" },
  { pattern: /\bneon\b/i, vendor: "Neon", category: "cloud" },
  { pattern: /\bfigma\b/i, vendor: "Figma", category: "software" },
  { pattern: /\bnotion\b/i, vendor: "Notion", category: "software" },
  { pattern: /\bslack\b/i, vendor: "Slack", category: "software" },
  { pattern: /\bgoogle workspace|google cloud\b/i, vendor: "Google", category: "cloud" },
  { pattern: /\bstripe\b/i, vendor: "Stripe", category: "service" },
  { pattern: /\bshopify\b/i, vendor: "Shopify", category: "ecommerce" },
  { pattern: /\bdaraz\b/i, vendor: "Daraz", category: "ecommerce" },
  { pattern: /\bapple\b/i, vendor: "Apple", category: "hardware" },
];

export function extractProductOffline(item: RawEmailItem): ExtractedProduct | null {
  const combined = `${item.subject}\n${item.from}\n${item.body}`.trim();
  if (combined.length < 10) return null;

  const known = KNOWN_VENDORS.find((k) => k.pattern.test(combined));
  let vendor = known?.vendor || "";
  if (!vendor) {
    const fromName = item.from.replace(/<[^>]+>/g, "").replace(/["']/g, "").trim();
    if (fromName && !/@/.test(fromName) && fromName !== "Unknown Sender") {
      vendor = fromName.split(/\s+/).slice(0, 3).join(" ");
    } else {
      const domainMatch = /@([a-z0-9-]+)\./i.exec(item.from);
      if (domainMatch) {
        vendor = domainMatch[1][0].toUpperCase() + domainMatch[1].slice(1);
      }
    }
  }
  if (!vendor) vendor = "Vendor";

  // Price extraction ($20, USD 49.00, BDT 2500, Tk 1200, €19)
  const priceMatch =
    /(?:(?:\$|USD|EUR|GBP|BDT|Tk\.?)\s*\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s*(?:USD|BDT|EUR|GBP))/i.exec(
      combined,
    );
  const price = priceMatch ? priceMatch[0].replace(/\s+/g, " ").trim() : "";

  // Billing cycle
  const billingCycle: ExtractedProduct["billingCycle"] = /\b(monthly|per\s+month|\/mo)\b/i.test(combined)
    ? "monthly"
    : /\b(annual|annually|yearly|per\s+year|\/yr)\b/i.test(combined)
      ? "yearly"
      : "one_time";

  // Order / Invoice Reference
  const refMatch = /\b(?:order|invoice|receipt|ref|transaction)\s*(?:id|no|number|#)?\s*[:#]?\s*([A-Z0-9]{4,24})\b/i.exec(
    combined,
  );
  const orderRef = refMatch ? refMatch[1] : "";

  // Status
  const status: ExtractedProduct["status"] = /\bdelivered\b/i.test(combined)
    ? "delivered"
    : /\bshipped|dispatched|on\s+the\s+way\b/i.test(combined)
      ? "shipped"
      : /\brenewal\s+due|expiring|expires\s+soon|payment\s+due\b/i.test(combined)
        ? "renewal_due"
        : /\btrial\b/i.test(combined)
          ? "trial"
          : /\bcancelled|canceled\b/i.test(combined)
            ? "cancelled"
            : "active";

  // Renewal / Purchase dates (YYYY-MM-DD or Month DD, YYYY)
  const isoDateMatch = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(combined);
  const renewalMatch =
    /\b(?:renews?|next\s+billing|expires?|due)\s+(?:on\s+)?([A-Z][a-z]{2,8}\s+\d{1,2},?\s+20\d{2}|20\d{2}-\d{2}-\d{2})\b/i.exec(
      combined,
    );
  const renewalDate = renewalMatch ? renewalMatch[1] : null;
  const purchaseDate = isoDateMatch ? isoDateMatch[1] : null;

  // Clean product name
  let cleanName = item.subject
    .replace(/^(?:re|fwd|fw)\s*:\s*/gi, "")
    .replace(/\b(?:your\s+)?(?:receipt|invoice|order\s+confirmation|payment\s+confirmation|billing\s+statement)\s+(?:from|for)\s+/gi, "")
    .trim();
  if (!cleanName || cleanName.length < 3 || cleanName === "Order or Product Update") {
    const firstLine = combined.split(/[.\n]/)[0]?.trim() || "";
    cleanName = firstLine.slice(0, 80) || `${vendor} Product`;
  }
  cleanName = sanitizeHumanText(cleanName).replace(/[.]+$/, "").slice(0, 120);
  if (vendor && !new RegExp(`\\b${vendor}\\b`, "i").test(cleanName) && cleanName.split(/\s+/).length <= 3) {
    cleanName = `${vendor} ${cleanName}`;
  }

  const category: ExtractedProduct["category"] =
    known?.category ||
    (/\b(domain|dns|ssl)\b/i.test(combined)
      ? "domain"
      : /\b(server|vps|hosting|cloud|database|compute)\b/i.test(combined)
        ? "cloud"
        : /\b(shipped|delivery|package|courier|laptop|monitor|phone)\b/i.test(combined)
          ? "hardware"
          : /\b(subscription|saas|pro\s+plan|team\s+plan|license|api)\b/i.test(combined)
            ? "software"
            : "service");

  const summaryBits = [
    `${cleanName} from ${vendor}`,
    price ? `priced at ${price}` : "",
    billingCycle !== "one_time" ? `billed ${billingCycle}` : "",
    status !== "active" ? `status ${status.replace("_", " ")}` : "",
    renewalDate ? `renews ${renewalDate}` : "",
  ].filter(Boolean);

  return {
    name: cleanName,
    vendor: sanitizeHumanText(vendor).slice(0, 80),
    category,
    price: sanitizeHumanText(price).slice(0, 40),
    billingCycle,
    status,
    orderRef: sanitizeHumanText(orderRef).slice(0, 60),
    renewalDate: renewalDate ? sanitizeHumanText(renewalDate) : null,
    purchaseDate,
    summary: sanitizeHumanText(polishGrammarOffline(`${summaryBits.join(", ")}.`)),
  };
}

export async function extractProductsSmart(s: Settings, items: RawEmailItem[]): Promise<
  Array<{ raw: RawEmailItem; product: ExtractedProduct }>
> {
  if (!items.length) return [];

  if (!getAIConfig().configured) {
    return items
      .map((raw) => ({ raw, product: extractProductOffline(raw) }))
      .filter((x): x is { raw: RawEmailItem; product: ExtractedProduct } => Boolean(x.product));
  }

  try {
    const digest = items
      .slice(0, 15)
      .map(
        (it, idx) =>
          `[${idx}] Subject: ${it.subject} | From: ${it.from} | Date: ${it.date}\nSnippet: ${it.body.slice(0, 500)}`,
      )
      .join("\n\n");

    const res = await chatCompletion({
      model: resolveModel(s.model),
      json: true,
      temperature: 0.2,
      maxTokens: 1600,
      messages: [
        {
          role: "system",
          content: `You are ${s.assistantName}'s Super Brain Gmail Product Collector.
Analyze these email headers/snippets and extract every real software subscription, cloud service, domain, order, hardware purchase, or invoice into structured product knowledge.
STRICT RULES:
1. Ignore pure marketing newsletters that are not actual orders, trials, subscriptions, or billing notices.
2. In human text fields ("name", "vendor", "summary"), NEVER use emojis, hyphens (-), underscores (_), or bullet characters. Write clean natural human prose.
Return ONLY valid JSON:
{
  "products": [
    {
      "index": number,
      "name": string,
      "vendor": string,
      "category": "software" | "cloud" | "ecommerce" | "domain" | "hardware" | "service",
      "price": string,
      "billing_cycle": "monthly" | "yearly" | "one_time",
      "status": "active" | "shipped" | "delivered" | "trial" | "cancelled" | "renewal_due",
      "order_ref": string,
      "renewal_date": string | null,
      "purchase_date": string | null,
      "summary": string
    }
  ]
}`,
        },
        { role: "user", content: digest },
      ],
    });

    const parsed = JSON.parse(res.content.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim()) as {
      products?: Array<Record<string, unknown>>;
    };
    const out: Array<{ raw: RawEmailItem; product: ExtractedProduct }> = [];
    for (const p of parsed.products ?? []) {
      const idx = Number(p.index);
      const raw = items[idx];
      if (!raw) continue;
      const fallback = extractProductOffline(raw);
      out.push({
        raw,
        product: {
          name: sanitizeHumanText(String(p.name || fallback?.name || "Product")).slice(0, 120),
          vendor: sanitizeHumanText(String(p.vendor || fallback?.vendor || "Vendor")).slice(0, 80),
          category: (["software", "cloud", "ecommerce", "domain", "hardware", "service"].includes(String(p.category))
            ? String(p.category)
            : fallback?.category || "software") as ExtractedProduct["category"],
          price: sanitizeHumanText(String(p.price || fallback?.price || "")).slice(0, 40),
          billingCycle: (["monthly", "yearly", "one_time"].includes(String(p.billing_cycle))
            ? String(p.billing_cycle)
            : fallback?.billingCycle || "one_time") as ExtractedProduct["billingCycle"],
          status: (["active", "shipped", "delivered", "trial", "cancelled", "renewal_due"].includes(String(p.status))
            ? String(p.status)
            : fallback?.status || "active") as ExtractedProduct["status"],
          orderRef: sanitizeHumanText(String(p.order_ref || fallback?.orderRef || "")).slice(0, 60),
          renewalDate: p.renewal_date ? sanitizeHumanText(String(p.renewal_date)) : fallback?.renewalDate ?? null,
          purchaseDate: p.purchase_date ? String(p.purchase_date) : fallback?.purchaseDate ?? null,
          summary: sanitizeHumanText(String(p.summary || fallback?.summary || "")).slice(0, 300),
        },
      });
    }
    return out;
  } catch {
    return items
      .map((raw) => ({ raw, product: extractProductOffline(raw) }))
      .filter((x): x is { raw: RawEmailItem; product: ExtractedProduct } => Boolean(x.product));
  }
}

export async function ingestEmailItemsIntoBrain(
  s: Settings,
  items: RawEmailItem[],
): Promise<{ added: GmailProduct[]; skipped: number }> {
  await ensureDb();
  const extracted = await extractProductsSmart(s, items);
  const existing = await db.select().from(gmailProducts).orderBy(desc(gmailProducts.id)).limit(200);

  const added: GmailProduct[] = [];
  let skipped = 0;

  for (const { raw, product } of extracted) {
    const duplicate = existing.find(
      (e) =>
        (raw.messageId && e.sourceMessageId === raw.messageId) ||
        (e.name.toLowerCase() === product.name.toLowerCase() &&
          e.vendor.toLowerCase() === product.vendor.toLowerCase() &&
          e.price === product.price),
    );
    if (duplicate) {
      skipped++;
      continue;
    }

    const [saved] = await db
      .insert(gmailProducts)
      .values({
        name: product.name,
        vendor: product.vendor,
        category: product.category,
        price: product.price,
        billingCycle: product.billingCycle,
        status: product.status,
        orderRef: product.orderRef,
        renewalDate: product.renewalDate,
        purchaseDate: product.purchaseDate,
        sourceSubject: sanitizeHumanText(raw.subject).slice(0, 240),
        sourceFrom: sanitizeHumanText(raw.from).slice(0, 180),
        sourceMessageId: raw.messageId.slice(0, 180),
        summary: product.summary,
      })
      .returning();

    if (saved) {
      added.push(saved);
      existing.push(saved);
    }
  }

  if (added.length > 0) {
    const names = added.slice(0, 4).map((a) => `${a.name}${a.price ? ` (${a.price})` : ""}`).join(", ");
    await saveMemoryRule(
      "project",
      `Active tools and products collected from Gmail include ${names}.`,
    );
    await logActivity(
      "gmail",
      `Collected ${added.length} Gmail product${added.length === 1 ? "" : "s"} into Super Brain`,
    );
  }

  return { added, skipped };
}

export async function syncGmailInboxNow(customSettings?: Settings): Promise<{
  added: GmailProduct[];
  skipped: number;
  scanned: number;
}> {
  await ensureDb();
  const s = customSettings ?? (await getSettings());
  const email = (s.gmailEmail || process.env.GMAIL_EMAIL || "").trim();
  const appPass = (s.gmailAppPassword || process.env.GMAIL_APP_PASSWORD || "").trim();

  const rawEmails = await fetchRecentGmailProductsImap(email, appPass, 20);
  const { added, skipped } = await ingestEmailItemsIntoBrain(s, rawEmails);

  await db
    .update(settings)
    .set({ gmailLastSyncedAt: new Date(), updatedAt: new Date() })
    .where(eq(settings.id, 1));

  return { added, skipped, scanned: rawEmails.length };
}

export async function ingestPastedEmailText(rawText: string): Promise<{ added: GmailProduct[] }> {
  await ensureDb();
  const s = await getSettings();
  const chunks = rawText
    .split(/\n{3,}|---+/)
    .map((c) => c.trim())
    .filter((c) => c.length >= 12);

  const items: RawEmailItem[] = chunks.map((chunk, i) => {
    const subjMatch = /^subject:\s*(.+)$/im.exec(chunk);
    const fromMatch = /^from:\s*(.+)$/im.exec(chunk);
    const firstLine = chunk.split("\n")[0]?.trim() || "Product Receipt";
    return {
      messageId: `manual-${Date.now()}-${i}`,
      subject: subjMatch ? subjMatch[1].trim() : firstLine.slice(0, 120),
      from: fromMatch ? fromMatch[1].trim() : "",
      date: new Date().toISOString().slice(0, 10),
      body: chunk,
    };
  });

  const { added } = await ingestEmailItemsIntoBrain(s, items);
  return { added };
}

export async function getGmailProductsContext(): Promise<{
  products: GmailProduct[];
  promptBlock: string;
  humanSummary: string;
}> {
  await ensureDb();
  const products = await db.select().from(gmailProducts).orderBy(desc(gmailProducts.id)).limit(40);
  if (!products.length) {
    return {
      products: [],
      promptBlock: "",
      humanSummary:
        "No Gmail products or subscriptions have been collected yet. You can sync your Gmail inbox or paste any order or subscription email in Super Brain.",
    };
  }

  const lines = products.map((p) => {
    const bits = [
      `${p.name} (${p.vendor}, ${p.category})`,
      p.price ? `price ${p.price}` : "",
      p.billingCycle !== "one_time" ? `${p.billingCycle} plan` : "one time purchase",
      `status ${p.status.replace("_", " ")}`,
      p.renewalDate ? `renews ${p.renewalDate}` : "",
    ].filter(Boolean);
    return bits.join(", ");
  });

  const recurring = products.filter((p) => p.billingCycle === "monthly" || p.billingCycle === "yearly");
  const renewals = products.filter((p) => p.renewalDate || p.status === "renewal_due");

  const summaryParts: string[] = [
    `I currently track ${products.length} product${products.length === 1 ? "" : "s"} and service${
      products.length === 1 ? "" : "s"
    } in my Super Brain${recurring.length ? ` (${recurring.length} recurring subscriptions)` : ""}.`,
  ];
  for (const p of products.slice(0, 8)) {
    summaryParts.push(
      `${p.name} from ${p.vendor}${p.price ? ` at ${p.price}` : ""}${
        p.billingCycle !== "one_time" ? ` (${p.billingCycle})` : ""
      }${p.renewalDate ? `, renewing ${p.renewalDate}` : ""}.`,
    );
  }
  if (renewals.length) {
    summaryParts.push(
      `Upcoming renewals to watch: ${renewals.map((r) => `${r.name}${r.renewalDate ? ` on ${r.renewalDate}` : ""}`).join(", ")}.`,
    );
  }

  return {
    products,
    promptBlock: lines.join("\n"),
    humanSummary: sanitizeHumanText(summaryParts.join(" ")),
  };
}
