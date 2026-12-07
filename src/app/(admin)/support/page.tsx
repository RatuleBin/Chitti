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
        description="A teammate opens a WhatsApp link and shares their screen in the browser — nothing is installed. You watch live, point at things and leave notes."
      />
      <SupportCenter targets={targets} />
    </div>
  );
}
