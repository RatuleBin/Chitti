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
        description="Ask a teammate for their screen — they open a WhatsApp link and press one button, nothing is downloaded. You watch it live here and point at what to click."
      />
      <SupportCenter targets={targets} />
    </div>
  );
}
