import Link from "next/link";
import { Brain, Lock, MessageCircle } from "lucide-react";
import MemoryManager from "@/components/MemoryManager";
import { PageHeader } from "@/components/ui";
import { listMemories } from "@/lib/memory";
import { openChatNotes } from "@/lib/chat-brain";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";
import { relativeDay } from "@/lib/brain";

export const metadata = { title: "Memory" };
export const dynamic = "force-dynamic";

export default async function MemoryPage() {
  const s = await getSettings();
  const now = zonedNow(s.timezone);
  const [all, notes] = await Promise.all([listMemories(true), openChatNotes(now.date, 200)]);
  const active = all.filter((m) => !m.archivedAt);
  const rows = all.map((m) => ({ ...m, day: zonedNow(s.timezone, new Date(m.createdAt)).date }));
  const chatNotes = notes.map((n) => ({
    id: n.id,
    kind: n.kind,
    text: n.text,
    memberName: n.memberName,
    taskTitle: n.taskTitle,
    when: relativeDay(n.date ?? zonedNow(s.timezone, new Date(n.createdAt)).date, now.date),
  }));

  const tiles = [
    { label: "In mind", value: active.length, hint: active.length ? "Things you asked Chitti to keep" : "Tell Chitti to remember something" },
    { label: "Decisions", value: active.filter((m) => m.kind === "decision").length, hint: "What you decided, kept as said" },
    { label: "Preferences", value: active.filter((m) => m.kind === "preference").length, hint: "How you like Chitti to answer" },
    { label: "From the team chat", value: notes.length, hint: "Open notes Chitti noticed itself" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1">
            <Lock className="size-3" /> Only you
          </span>
        }
        title="Memory"
        description="What Chitti keeps in mind. Tell it here, on WhatsApp or through Gonok; Chitti brings it back when you ask about the same thing, and forgets it when you say so."
        actions={
          <Link href="/owner" className="text-xs font-medium text-brand-700 hover:text-brand-800">
            Owner notes
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              {t.label === "From the team chat" ? <MessageCircle className="size-3" /> : <Brain className="size-3" />} {t.label}
            </p>
            <p className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">{t.value}</p>
            <p className="text-[11px] text-slate-500">{t.hint}</p>
          </div>
        ))}
      </div>

      <MemoryManager memories={rows} chatNotes={chatNotes} today={now.date} />
    </div>
  );
}
