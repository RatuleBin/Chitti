import PulseDashboard from "@/components/PulseDashboard";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Team Pulse" };

export default async function PulsePage() {
  const s = await getSettings();
  return (
    <div>
      <PulseDashboard assistantName={s.assistantName} />
    </div>
  );
}
