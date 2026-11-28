import PulseDashboard from "@/components/PulseDashboard";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Team Pulse" };

export default async function PulsePage() {
  const s = await getSettings();
  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
      <PulseDashboard assistantName={s.assistantName} />
    </div>
  );
}
