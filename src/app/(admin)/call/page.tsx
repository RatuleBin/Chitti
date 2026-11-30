import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { Sparkles, Users, Video } from "lucide-react";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import VideoCallStudio from "@/components/VideoCallStudio";
import { Card, EmptyState, PageHeader, Pill, Avatar, btn } from "@/components/ui";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Video Call & AI Work Room" };

export default async function VideoCallPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await ensureDb();
  const sp = await searchParams;
  const requestedId = Number(Array.isArray(sp.member) ? sp.member[0] : sp.member);

  const [s, aiMembers] = await Promise.all([
    getSettings(),
    db.select().from(members).where(eq(members.isAi, true)).orderBy(asc(members.id)),
  ]);

  if (aiMembers.length === 0) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader
          title="Video Call & AI Work Room"
          description="Collaborate live over voice & video with your AI High-Brain specialists"
        />
        <EmptyState
          icon={<Users className="size-6" />}
          title="No AI team members generated yet"
          description="Generate your AI High-Brain team on the Team page first, then start a live video call anytime."
          action={
            <Link href="/team" className={btn.primary}>
              Go to Team
            </Link>
          }
        />
      </div>
    );
  }

  // If a specific AI member was selected (`?member=ID`), launch straight into the live video call room
  const selected = Number.isInteger(requestedId) && requestedId > 0 ? aiMembers.find((m) => m.id === requestedId) : null;

  if (selected) {
    return (
      <VideoCallStudio
        initialMember={{
          id: selected.id,
          name: selected.name,
          role: selected.role,
          department: selected.department,
          aiSpecialty: selected.aiSpecialty,
          aiStack: selected.aiStack,
          isAi: selected.isAi,
        }}
        aiRoster={aiMembers.map((m) => ({
          id: m.id,
          name: m.name,
          role: m.role,
          department: m.department,
          aiSpecialty: m.aiSpecialty,
          aiStack: m.aiStack,
          isAi: m.isAi,
        }))}
        ownerName={s.ownerName || "Chitti"}
      />
    );
  }

  // Otherwise show a clean, 1-click Video Call Lobby of all AI High-Brain specialists
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Video Call & AI Work Room"
        description="Pick any AI High-Brain specialist below to start a live face-to-face voice/video call and build work together in real time"
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {aiMembers.map((m) => (
          <Card key={m.id} className="flex flex-col justify-between p-5 transition hover:border-emerald-300 hover:shadow-sm">
            <div>
              <div className="flex items-center gap-3">
                <Avatar name={m.name} size="lg" />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900">{m.name}</p>
                  <p className="truncate text-xs text-slate-500">{m.role || m.department}</p>
                </div>
              </div>

              <div className="mt-3.5 flex flex-wrap gap-1.5">
                <Pill className="bg-violet-50 text-violet-700 ring-violet-200">
                  <Sparkles className="size-3" /> AI High-Brain
                </Pill>
                <Pill className="bg-slate-100 text-slate-700 ring-slate-200">{m.department}</Pill>
              </div>

              {m.aiSpecialty && <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-500">{m.aiSpecialty}</p>}
            </div>

            <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3.5">
              <Link href={`/call?member=${m.id}`} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700">
                <Video className="size-4" /> Start Video Call
              </Link>
              <Link
                href={`/messages?member=${m.id}`}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Chat
              </Link>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
