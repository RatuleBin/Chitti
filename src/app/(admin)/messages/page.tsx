import { asc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { clients, members } from "@/db/schema";
import MessagesInbox from "@/components/MessagesInbox";
import { clientThread, memberThread } from "@/lib/data";
import { getEvolutionConfig } from "@/lib/evolution";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "WhatsApp inbox" };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ensureDb();
  const sp = await searchParams;
  const one = (key: string) => Number(Array.isArray(sp[key]) ? (sp[key] as string[])[0] : sp[key]);
  let id = one("t");
  const memberId = one("member");
  const clientId = one("client");

  // Deep links from Team / Clients land straight in the right conversation.
  if (!(Number.isInteger(id) && id > 0)) {
    if (Number.isInteger(memberId) && memberId > 0) {
      const [m] = await db.select().from(members).where(eq(members.id, memberId)).limit(1);
      if (m) id = (await memberThread(m)).id;
    } else if (Number.isInteger(clientId) && clientId > 0) {
      const [c] = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1);
      if (c) id = (await clientThread(c)).id;
    }
  }

  const s = await getSettings();
  const evo = getEvolutionConfig();

  const [team, clientRows] = await Promise.all([
    db
      .select({ id: members.id, name: members.name, phone: members.phone, phone2: members.phone2, role: members.role, avatar: members.avatar })
      .from(members)
      .where(eq(members.active, true))
      .orderBy(asc(members.name)),
    db
      .select({ id: clients.id, name: clients.name, phone: clients.phone, company: clients.company, avatar: clients.avatar })
      .from(clients)
      .where(eq(clients.active, true))
      .orderBy(asc(clients.name)),
  ]);

  const f = typeof sp.f === "string" ? sp.f : "all";
  const initialFilter =
    f === "attention" || f === "team" || f === "clients" || f === "contacts"
      ? f
      : Number.isInteger(memberId) && memberId > 0
        ? "team"
        : Number.isInteger(clientId) && clientId > 0
          ? "clients"
          : "all";

  return (
    <MessagesInbox
      initialId={Number.isInteger(id) && id > 0 ? id : null}
      initialFilter={initialFilter}
      assistantName={s.assistantName}
      team={team}
      clients={clientRows}
      whatsapp={{
        configured: evo.configured,
        linked: evo.configured && s.waState === "open",
      }}
    />
  );
}
