import { eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import MessagesInbox from "@/components/MessagesInbox";
import { memberThread } from "@/lib/data";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "WhatsApp inbox" };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ensureDb();
  const sp = await searchParams;
  let id = Number(Array.isArray(sp.t) ? sp.t[0] : sp.t);
  const memberId = Number(Array.isArray(sp.member) ? sp.member[0] : sp.member);

  if ((!Number.isInteger(id) || id <= 0) && Number.isInteger(memberId) && memberId > 0) {
    const [m] = await db.select().from(members).where(eq(members.id, memberId)).limit(1);
    if (m) {
      const t = await memberThread(m);
      id = t.id;
    }
  }

  const s = await getSettings();
  const f = typeof sp.f === "string" ? sp.f : "all";
  const initialFilter =
    f === "attention" || f === "team" || f === "clients" || f === "contacts"
      ? f
      : Number.isInteger(memberId) && memberId > 0
        ? "team"
        : "all";

  return (
    <MessagesInbox
      initialId={Number.isInteger(id) && id > 0 ? id : null}
      initialFilter={initialFilter}
      assistantName={s.assistantName}
    />
  );
}
