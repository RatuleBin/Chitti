import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { Video } from "lucide-react";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import CallRoom from "@/components/CallRoom";
import InviteCallButton from "@/components/InviteCallButton";
import PortalLinkButton from "@/components/PortalLinkButton";
import VideoRoom from "@/components/VideoRoom";
import { Avatar, Card, PageHeader } from "@/components/ui";
import { latestInviteToken } from "@/lib/callInvite";
import { ensurePortalToken, portalCallRoom } from "@/lib/portal";
import { publicBaseUrl } from "@/lib/url";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Call Room" };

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
    role: m.role,
    department: m.department,
  }));

  // A real two-way room with one teammate: the room name comes from their private link.
  const videoOn = sp.video === "1";
  const partner = videoOn ? teammates.find((t) => t.id === requestedId) : undefined;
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
        title="Call Room"
        description="Pick a teammate, check your camera in the lobby, then join. Or send them a link and they walk straight into the same room."
      />

      {teammates.length > 0 && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Who are you calling?</h2>
            <Link href="/team" className="text-xs font-medium text-emerald-600 hover:text-emerald-700">
              Team
            </Link>
          </div>
          <ul className="grid gap-2 p-3 sm:grid-cols-2 xl:grid-cols-3">
            {teammates.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 px-3 py-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={m.name} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{m.name}</p>
                    <p className="truncate text-[11px] text-slate-500">{m.role || m.department}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Link
                    href={`/call?member=${m.id}&video=1`}
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-50 px-2.5 py-1.5 text-xs font-semibold text-violet-700 ring-1 ring-violet-200 transition hover:bg-violet-100"
                  >
                    <Video className="size-3.5" /> Video room
                  </Link>
                  <Link
                    href={`/call?member=${m.id}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100"
                  >
                    Call
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {partner && videoRoom && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Call with {partner.name}</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Send the link on WhatsApp and they land in this room. Check your camera below before you join.
              </p>
            </div>
            <PortalLinkButton memberId={partner.id} memberName={partner.name} phone={partner.phone} />
          </div>
          <div className="px-4 pt-3">
            <InviteCallButton memberId={partner.id} memberName={partner.name} initialUrl={inviteUrl} />
          </div>
          <div className="p-4">
            <VideoRoom
              room={videoRoom}
              name={s.ownerName || "You"}
              hint={`Camera and mic switch on when you tap join. ${partner.name} joins from the link you send them.`}
            />
          </div>
        </Card>
      )}

      {/* The real room has its own lobby, join and hang-up controls; showing the camera-check room
          underneath it again gave the page two "Join call" buttons that did different things. */}
      {!videoRoom && (
        <CallRoom
          teammates={teammates}
          initialMemberId={Number.isInteger(requestedId) && requestedId > 0 ? requestedId : undefined}
          ownerName={s.ownerName}
        />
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
