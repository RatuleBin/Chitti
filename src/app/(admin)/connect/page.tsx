import { asc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import ConnectWizard from "@/components/ConnectWizard";
import { isDemoPhone } from "@/lib/data";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "WhatsApp Setup" };

export default async function ConnectPage() {
  await ensureDb();
  const s = await getSettings();
  const team = await db.select().from(members).where(eq(members.active, true)).orderBy(asc(members.name));
  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6 lg:p-8">
      <ConnectWizard
        assistantName={s.assistantName}
        ownerName={s.ownerName}
        ownerPhone={s.ownerPhone}
        evolutionUrl={s.evolutionUrl}
        evolutionApiKey={s.evolutionApiKey}
        evolutionInstance={s.evolutionInstance}
        humanMembersCount={team.filter((m) => !m.isAi && !isDemoPhone(m.phone)).length}
      />
    </div>
  );
}
