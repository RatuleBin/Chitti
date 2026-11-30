import AutoDeployCenter from "@/components/AutoDeployCenter";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Auto Deploy" };

export default async function DeployPage() {
  const s = await getSettings();
  return (
    <div>
      <AutoDeployCenter assistantName={s.assistantName} />
    </div>
  );
}
