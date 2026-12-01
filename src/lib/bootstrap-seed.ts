import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { clients, gmailProducts, members, tasks, threads } from "@/db/schema";

let seededThisProcess = false;

const INITIAL_CLIENTS = [
  {
    name: "Black Star Beauty",
    company: "Black Star Beauty Brand",
    phone: "10000000004",
    email: "",
    project: "Website Concept & Luxury Brand Storefront",
    status: "active" as const,
    retainerAmount: "$850/mo",
    invoiceAmount: "$850 USD",
    invoiceStatus: "pending" as const,
    invoiceDueDate: "Dec 5, 2026",
    nextMilestone: "Homepage visual concept approval and mobile checkout polish",
    notes: "Share weekly progress updates every Thursday afternoon.",
    autoReply: true,
    active: true,
  },
  {
    name: "Transforming Practice",
    company: "Transforming Practice Brand",
    phone: "10000000005",
    email: "",
    project: "Brand Website Redesign & Booking Funnel",
    status: "retainer" as const,
    retainerAmount: "$600/mo",
    invoiceAmount: "$600 USD",
    invoiceStatus: "paid" as const,
    invoiceDueDate: null,
    nextMilestone: "Interactive consultation booking calendar launch",
    notes: "Prefers concise, outcome focused WhatsApp updates.",
    autoReply: true,
    active: true,
  },
  {
    name: "Mysite Brand",
    company: "Mysite Digital",
    phone: "10000000006",
    email: "",
    project: "Custom Web Portal & Growth Automation",
    status: "active" as const,
    retainerAmount: "$500/mo",
    invoiceAmount: "",
    invoiceStatus: "none" as const,
    invoiceDueDate: null,
    nextMilestone: "Core portal staging review and SEO setup",
    notes: "Managed directly by Founder Chitti alongside Ratul.",
    autoReply: true,
    active: true,
  },
];

const INITIAL_PRODUCTS = [
  {
    name: "Hostinger Business VPS & Cloud Hosting",
    vendor: "Hostinger",
    category: "infrastructure",
    price: "$19.99",
    billingCycle: "monthly",
    status: "active",
    summary: "Production VPS hosting chitti.ranstechdigital.com and agency workloads",
  },
  {
    name: "Google Workspace Business Starter",
    vendor: "Google",
    category: "software",
    price: "$7.20",
    billingCycle: "monthly",
    status: "active",
    summary: "Agency email and Google Drive suite",
  },
  {
    name: "ranstechdigital.com Domain Registration",
    vendor: "Namecheap",
    category: "domain",
    price: "$14.98",
    billingCycle: "yearly",
    status: "active",
    summary: "Primary agency domain and DNS for chitti.ranstechdigital.com",
  },
  {
    name: "GitHub Pro & Actions CI",
    vendor: "GitHub",
    category: "software",
    price: "$4.00",
    billingCycle: "monthly",
    status: "active",
    summary: "Code hosting and automated VPS deployment pipelines",
  },
];

/**
 * Seeds a brand new workspace with sample clients and the Gmail stack.
 * Team members are never seeded: you add your own people from the Team page.
 */
export async function ensureInitialWorkspaceSeed(): Promise<void> {
  if (seededThisProcess) return;
  seededThisProcess = true;

  try {
    // Ensure every active member always has a ready conversation thread in Messages Inbox
    const allCurrentMembers = await db.select().from(members);
    for (const m of allCurrentMembers) {
      const cleanPhone = (m.phone || "").replace(/\D/g, "");
      if (!cleanPhone) continue;
      await db
        .insert(threads)
        .values({
          jid: `${cleanPhone}@s.whatsapp.net`,
          phone: cleanPhone,
          name: m.name,
          kind: "member",
          memberId: m.id,
          lastPreview: `Ready to collaborate (${m.department})`,
        })
        .onConflictDoNothing();
    }

    const [{ clientCount }] = await db.select({ clientCount: sql<number>`count(*)::int` }).from(clients);
    if (clientCount === 0) {
      for (const c of INITIAL_CLIENTS) {
        const [created] = await db.insert(clients).values(c).returning();
        if (created) {
          const jid = `${created.phone}@s.whatsapp.net`;
          const displayName = created.company ? `${created.name} (${created.company})` : created.name;
          await db
            .insert(threads)
            .values({
              jid,
              phone: created.phone,
              name: displayName,
              kind: "client",
              clientId: created.id,
            })
            .onConflictDoNothing();
        }
      }
    }

    const [{ prodCount }] = await db.select({ prodCount: sql<number>`count(*)::int` }).from(gmailProducts);
    if (prodCount === 0) {
      await db.insert(gmailProducts).values(INITIAL_PRODUCTS);
    }
  } catch (err) {
    console.warn("[chitti] workspace initial seed skipped:", err);
  }
}
