import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { MonitorSmartphone, Phone, Video } from "lucide-react";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import InviteCallButton from "@/components/InviteCallButton";
import PortalLinkButton from "@/components/PortalLinkButton";
import VideoRoom from "@/components/VideoRoom";
import { Avatar, Card, PageHeader } from "@/components/ui";
import { latestInviteToken } from "@/lib/callInvite";
import { ensurePortalToken, portalCallRoom } from "@/lib/portal";
import { publicBaseUrl } from "@/lib/url";
import { getSettings } from "@/lib/settings";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calls" };

export default async function CallPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await ensureDb();
  const sp = await searchParams;
  const requestedId = Number(Array.isArray(sp.member) ? sp.member[0] : sp.member);

  const [s, team] = await Promise.all([
    getSettings(),
    db.select().from(members).where(eq(members.active, true)).orderBy(asc(members.name)),
  ]);

  const teammates = team.map((m) => ({
    id: m.id,
    name: m.name,
    phone: m.phone,
    avatar: m.avatar,
    role: m.role,
    department: m.department,
  }));

  // A real two-way room with one teammate: the room name comes from their private link.
  // `video=1` is kept so older links keep working; every call is the video room now.
  const partner = teammates.find((t) => t.id === requestedId);
  let videoRoom: string | null = null;
  let inviteUrl: string | null = null;
  if (partner) {
    const token = await ensurePortalToken(partner.id);
    if (token) videoRoom = portalCallRoom(token);
    if (partner.phone) {
      const old = await latestInviteToken(partner.id);
      const base = publicBaseUrl();
      if (old) inviteUrl = `${base}/j/${old}`;
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Calls"
        description="Call a teammate, share your screen, or take control of their computer to fix something — all in the same room."
      />

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Who are you calling?</h2>
          <Link href="/team" className="text-xs font-medium text-emerald-600 hover:text-emerald-700">
            Team
          </Link>
        </div>
        <ul className="grid gap-2 p-3 sm:grid-cols-2 xl:grid-cols-3">
          {teammates.map((m) => {
            const selected = partner?.id === m.id;
            return (
              <li
                key={m.id}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition",
                  selected ? "border-brand-300 bg-brand-50/60 ring-1 ring-brand-200" : "border-slate-200/80",
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={m.name} size="sm" src={m.avatar} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{m.name}</p>
                    <p className="truncate text-[11px] text-slate-500">{m.role || m.department || "Teammate"}</p>
                  </div>
                </div>
                <Link
                  href={`/call?member=${m.id}`}
                  aria-current={selected ? "page" : undefined}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                    selected
                      ? "bg-brand-600 text-white shadow-[0_1px_2px_rgba(106,84,230,0.28)]"
                      : "bg-slate-900 text-white hover:bg-slate-700",
                  )}
                >
                  <Phone className="size-3.5" /> {selected ? "In the room" : "Call"}
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>

      {partner && videoRoom ? (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">Call with {partner.name}</h2>
              <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-slate-500">
                Send {partner.name.split(" ")[0] || partner.name} the link — they join from the browser, nothing to install. Once you
                are both in the room, <span className="font-medium text-slate-700">Share screen</span> shows them your display, and{" "}
                <span className="font-medium text-slate-700">Control PC</span> lets you use their mouse and keyboard.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <InviteCallButton memberId={partner.id} memberName={partner.name} initialUrl={inviteUrl} />
              <PortalLinkButton memberId={partner.id} memberName={partner.name} phone={partner.phone} />
            </div>
          </div>
          <div className="p-3 sm:p-4">
            <VideoRoom
              room={videoRoom}
              name={s.ownerName || "You"}
              hint={`Camera and mic switch on when you tap join. ${partner.name} joins from the link you send them.`}
              control={{ memberId: partner.id, memberName: partner.name, phone: partner.phone }}
            />
          </div>
        </Card>
      ) : (
        <div className="grid place-items-center rounded-2xl border border-dashed border-slate-200 bg-white/60 px-6 py-10 text-center">
          <div>
            <span className="mx-auto grid size-12 place-items-center rounded-xl bg-slate-100 text-slate-500">
              <Video className="size-5" />
            </span>
            <p className="mt-3 text-sm font-medium text-slate-700">Pick a teammate to open the room</p>
            <p className="mt-1 text-xs text-slate-500">
              You can also call without a camera — the room works with just a microphone, or just the screen.
            </p>
            <p className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <MonitorSmartphone className="size-3.5" /> Remote support now lives inside the call.
            </p>
          </div>
        </div>
      )}

      <p className="text-xs text-slate-500">
        Need to invite someone who is not on the team?{" "}
        <Link href="/messages" className="font-medium text-emerald-600 hover:text-emerald-700">
          Message them in the inbox
        </Link>
        .
      </p>
    </div>
  );
}
