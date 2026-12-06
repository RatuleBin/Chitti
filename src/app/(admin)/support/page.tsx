import SupportCenter from "@/components/SupportCenter";
import { supportTargets } from "@/lib/support";

export const dynamic = "force-dynamic";
export const metadata = { title: "Remote support" };

export default async function SupportPage() {
  const targets = await supportTargets();
  return <SupportCenter targets={targets} />;
}
