import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { members } from "@/db/schema";
import TalkToChitti from "@/components/TalkToChitti";
import { getAIConfig } from "@/lib/ai";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Talk to Chitti" };

export default async function ChatPage() {
  const s = await getSettings();
  const team = await db
    .select({ id: members.id, name: members.name, role: members.role })
    .from(members)
    .where(eq(members.active, true))
    .orderBy(asc(members.name));
  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
      <TalkToChitti members={team} ownerName={s.ownerName} assistantName={s.assistantName} aiConfigured={getAIConfig().configured} />
    </div>
  );
}
