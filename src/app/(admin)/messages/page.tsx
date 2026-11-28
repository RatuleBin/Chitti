import MessagesInbox from "@/components/MessagesInbox";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "WhatsApp inbox" };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const id = Number(Array.isArray(sp.t) ? sp.t[0] : sp.t);
  const s = await getSettings();
  const f = typeof sp.f === "string" ? sp.f : "all";
  const initialFilter = f === "attention" || f === "team" || f === "clients" || f === "contacts" ? f : "all";
  return (
    <MessagesInbox
      initialId={Number.isInteger(id) && id > 0 ? id : null}
      initialFilter={initialFilter}
      assistantName={s.assistantName}
    />
  );
}
