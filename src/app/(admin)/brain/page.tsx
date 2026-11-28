import SuperBrainHub from "@/components/SuperBrainHub";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Super Brain & Gmail" };

export default async function BrainPage() {
  const s = await getSettings();
  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
      <SuperBrainHub assistantName={s.assistantName} />
    </div>
  );
}
