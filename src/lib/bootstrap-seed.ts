import { db } from "@/db";
import { members, threads } from "@/db/schema";

let seededThisProcess = false;

/**
 * A brand new workspace starts empty: no sample clients, no fake invoices, no demo products.
 * The only thing this guarantees is that every active teammate has a conversation thread, so
 * the inbox is ready the moment you add your first person.
 */
export async function ensureInitialWorkspaceSeed(): Promise<void> {
  if (seededThisProcess) return;
  seededThisProcess = true;

  try {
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
  } catch (err) {
    console.warn("[chitti] workspace seed skipped:", err);
  }
}
