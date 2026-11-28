import { asc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import ClientsHub from "@/components/ClientsHub";
import { listClientsWithDetails } from "@/lib/clients";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Clients" };

export default async function ClientsPage() {
  await ensureDb();
  const [s, clients, team] = await Promise.all([
    getSettings(),
    listClientsWithDetails(),
    db
      .select({ id: members.id, name: members.name, role: members.role })
      .from(members)
      .where(eq(members.active, true))
      .orderBy(asc(members.name)),
  ]);

  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
      <ClientsHub
        initialClients={clients}
        members={team}
        assistantName={s.assistantName}
        ownerName={s.ownerName}
      />
    </div>
  );
}
