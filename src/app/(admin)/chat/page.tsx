import { MessageCircle } from "lucide-react";
import TeamChat from "@/components/TeamChat";
import { PageHeader } from "@/components/ui";
import { getSettings } from "@/lib/settings";

export const metadata = { title: "Team chat" };
export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const s = await getSettings();
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1">
            <MessageCircle className="size-3" /> Whole team
          </span>
        }
        title="Team chat"
        description={`One conversation for everyone, opened from the dashboard and from each teammate's portal link. Mention ${s.assistantName || "Chitti"} and it answers with the day's status, someone's tasks or a review of a task; your own WhatsApp commands work here too.`}
      />
      <TeamChat loadUrl="/api/chat" postUrl="/api/chat" viewer={{ kind: "owner", name: s.ownerName || "Owner", role: "Owner" }} />
    </div>
  );
}
