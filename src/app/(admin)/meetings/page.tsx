import MeetingsStudio from "@/components/MeetingsStudio";
import { activeMembers } from "@/lib/data";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Meeting Studio" };

export default async function MeetingsPage() {
  const [s, team] = await Promise.all([getSettings(), activeMembers()]);
  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
      <MeetingsStudio assistantName={s.assistantName} teamNames={team.map((m) => m.name)} />
    </div>
  );
}
