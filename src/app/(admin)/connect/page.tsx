import { asc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import ConnectWizard from "@/components/ConnectWizard";
import WhatsAppDiagnose from "@/components/WhatsAppDiagnose";
import { isDemoPhone } from "@/lib/data";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "WhatsApp setup" };

export default async function ConnectPage() {
  await ensureDb();
  const s = await getSettings();
  const team = await db.select().from(members).where(eq(members.active, true)).orderBy(asc(members.name));
  return (
    <div>
      <div className="mb-4">
        <WhatsAppDiagnose />
      </div>
      <ConnectWizard
        assistantName={s.assistantName}
        ownerName={s.ownerName}
        ownerPhone={s.ownerPhone}
        evolutionUrl={s.evolutionUrl}
        evolutionApiKey={s.evolutionApiKey}
        evolutionInstance={s.evolutionInstance}
        humanMembersCount={team.filter((m) => !isDemoPhone(m.phone)).length}
      />
    </div>
  );
}
