import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { members } from "@/db/schema";
import ConnectWizard from "@/components/ConnectWizard";
import { isDemoPhone } from "@/lib/data";
import { teamInviteText } from "@/lib/intro";
import { getSettings } from "@/lib/settings";
import { formatWorkdays } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "WhatsApp setup" };

export default async function ConnectPage() {
  const s = await getSettings();
  const team = await db.select().from(members).where(eq(members.active, true)).orderBy(asc(members.name));
  const days = formatWorkdays(s.workdays);
  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6 lg:p-8">
      <ConnectWizard
        assistantName={s.assistantName}
        ownerName={s.ownerName}
        ownerPhone={s.ownerPhone}
        welcomedAt={s.welcomedAt ? s.welcomedAt.toISOString() : null}
        autoIntroduce={s.autoIntroduce}
        inviteText={teamInviteText(s, s.chittiNumber)}
        checkinLabel={days === "every day" ? `every day at ${s.checkinTime}` : `${days} at ${s.checkinTime}`}
        mode={s.whatsappMode === "personal" ? "personal" : "dedicated"}
        inboxMode={s.inboxMode}
        summaryTime={s.summaryTime}
        members={team.map((m) => ({
          id: m.id,
          name: m.name,
          phone: m.phone,
          introducedAt: m.introducedAt ? m.introducedAt.toISOString() : null,
          lastMessageAt: m.lastMessageAt ? m.lastMessageAt.toISOString() : null,
          demo: m.isAi || isDemoPhone(m.phone),
        }))}
      />
    </div>
  );
}
