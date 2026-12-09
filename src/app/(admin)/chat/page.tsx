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
        description={`One conversation for everyone, opened from the dashboard and from each teammate's portal link. Your posts also reach every teammate on WhatsApp with a link to answer here. ${s.assistantName || "Chitti"} reads the chat and remembers what matters (blockers, work called done, questions for you) without writing a word.`}
      />
      <TeamChat
        loadUrl="/api/chat"
        actionBase="/api/chat/"
        imageBase="/api/chat/image/"
        notesUrl="/api/chat/notes"
        notifyDefault={s.chatNotifyTeam}
        viewer={{ kind: "owner", id: null, name: s.ownerName || "Owner", role: "Owner" }}
      />
    </div>
  );
}
