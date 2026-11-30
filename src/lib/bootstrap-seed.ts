import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { clients, gmailProducts, members, tasks, threads } from "@/db/schema";
import { AGENCY_TEAM_ROSTER } from "./agency";
import { addDays, zonedNow } from "./time";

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
    name: "OpenRouter Multi-Model AI Credits",
    vendor: "OpenRouter",
    category: "ai",
    price: "$50.00",
    billingCycle: "monthly",
    status: "active",
    summary: "Powers Chitti Super Brain LLM routing across DeepSeek, Claude, and Gemini",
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
 * Ensures a fresh VPS or only-legacy-demo database automatically comes up
 * with the full Bangladeshi 15-year AI agency roster, active clients, and Gmail stack.
 */
export async function ensureInitialWorkspaceSeed(timezone = "Asia/Dhaka"): Promise<void> {
  if (seededThisProcess) return;
  seededThisProcess = true;

  try {
    const existingMembers = await db.select().from(members);
    const onlyLegacyThreeDemo =
      existingMembers.length > 0 &&
      existingMembers.every((m) =>
        ["10000000001", "10000000002", "10000000003"].includes(m.phone) || m.phone.startsWith("100000001"),
      );

    if (existingMembers.length === 0 || onlyLegacyThreeDemo) {
      if (onlyLegacyThreeDemo) {
        await db
          .delete(members)
          .where(
            inArray(
              members.phone,
              existingMembers.map((m) => m.phone),
            ),
          );
      }

      const created = await db
        .insert(members)
        .values(
          AGENCY_TEAM_ROSTER.map((m) => ({
            name: m.name,
            phone: m.phone,
            role: m.role,
            department: m.department,
            experienceYears: m.experienceYears,
            seniorityTier: m.seniorityTier,
            aiSpecialty: m.aiSpecialty,
            aiStack: m.aiStack,
            keyStrengths: m.keyStrengths,
            responsibilities: m.responsibilities,
            isAi: true,
            active: true,
          })),
        )
        .onConflictDoNothing()
        .returning();

      const today = zonedNow(timezone).date;
      for (let i = 0; i < AGENCY_TEAM_ROSTER.length; i++) {
        const seed = AGENCY_TEAM_ROSTER[i];
        if (!seed.sampleTaskTitle) continue;
        const row = created.find((c) => c.phone === seed.phone);
        if (!row) continue;
        const [dupTask] = await db
          .select({ id: tasks.id })
          .from(tasks)
          .where(eq(tasks.title, seed.sampleTaskTitle))
          .limit(1);
        if (!dupTask) {
          await db.insert(tasks).values({
            title: seed.sampleTaskTitle,
            description: seed.sampleTaskDescription ?? "",
            assigneeId: row.id,
            dueDate: addDays(today, (i % 3) + 1),
            priority: seed.sampleTaskPriority ?? "medium",
            status: "todo",
            createdBy: "Chitti",
          });
        }
      }
    }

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
