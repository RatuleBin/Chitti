import { asc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { clients, members } from "@/db/schema";
import ClientsHub from "@/components/ClientsHub";
import { listClientsWithDetails } from "@/lib/clients";
import { projectCountsByClient } from "@/lib/projects";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Clients" };

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await ensureDb();
  const sp = await searchParams;
  const [s, clientList, team, projectCounts] = await Promise.all([
    getSettings(),
    listClientsWithDetails(),
    db
      .select({ id: members.id, name: members.name, role: members.role })
      .from(members)
      .where(eq(members.active, true))
      .orderBy(asc(members.name)),
    projectCountsByClient(),
  ]);
  const counts: Record<string, { total: number; active: number }> = {};
  for (const [clientId, value] of projectCounts) counts[String(clientId)] = value;

  const requested = Number(Array.isArray(sp.client) ? sp.client[0] : sp.client);
  const initialQuery = clientList.find((c) => c.id === requested)?.name ?? "";

  return (
    <div>
      <ClientsHub
        initialClients={clientList}
        members={team}
        assistantName={s.assistantName}
        ownerName={s.ownerName}
        initialQuery={initialQuery}
        today={zonedNow(s.timezone).date}
        projectCounts={counts}
      />
    </div>
  );
}
