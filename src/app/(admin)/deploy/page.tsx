import AutoDeployCenter from "@/components/AutoDeployCenter";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Auto Deploy" };

export default async function DeployPage() {
  const s = await getSettings();
  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
      <AutoDeployCenter assistantName={s.assistantName} />
    </div>
  );
}
