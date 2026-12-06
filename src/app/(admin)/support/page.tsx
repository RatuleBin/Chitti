import SupportCenter from "@/components/SupportCenter";
import { PageHeader } from "@/components/ui";
import { supportTargets } from "@/lib/support";

export const dynamic = "force-dynamic";
export const metadata = { title: "Remote support" };

export default async function SupportPage() {
  const targets = await supportTargets();
  return (
    <div className="space-y-5">
      <PageHeader
        title="Remote support"
        description="Watch their screen from a WhatsApp link — nothing downloaded. Need to move their mouse and type? Send a Windows Quick Assist code instead and you get full control."
      />
      <SupportCenter targets={targets} />
    </div>
  );
}
