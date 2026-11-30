import SuperBrainHub from "@/components/SuperBrainHub";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI Memory & Gmail" };

export default async function BrainPage() {
  const s = await getSettings();
  return (
    <div>
      <SuperBrainHub assistantName={s.assistantName} />
    </div>
  );
}
