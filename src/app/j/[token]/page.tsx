import type { Metadata } from "next";
import Link from "next/link";
import { PhoneOff, Video } from "lucide-react";
import VideoRoom from "@/components/VideoRoom";
import { loadCallInvite } from "@/lib/callInvite";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  // No title or description: WhatsApp builds its link-preview card from these head tags,
  // and Chitti's messages should carry plain links. The page itself is unchanged.
  title: { absolute: "" },
  description: "",
  referrer: "no-referrer",
  robots: { index: false, follow: false, nocache: true },
};

export default async function JoinCallPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await loadCallInvite(token);

  if (!invite || invite.expired) {
    return (
      <main className="grid min-h-dvh place-items-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center text-slate-900 shadow-sm">
          <span className="mx-auto grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500">
            <PhoneOff className="size-5" />
          </span>
          <h1 className="mt-3 text-lg font-semibold">This call link has expired</h1>
          <p className="mt-1 text-sm text-slate-600">Ask for a fresh invite — each call gets its own link.</p>
          <Link href="/login" className="mt-4 inline-block text-sm font-medium text-brand-700">
            Go to the dashboard
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-8 text-slate-900">
      <div className="mx-auto w-full max-w-2xl space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <span className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-600">
            <Video className="size-5" />
          </span>
          <h1 className="mt-3 text-xl font-semibold tracking-tight">{invite.owner} is calling you</h1>
          <p className="mt-1 text-sm text-slate-600">
            Hi {invite.memberName} — check your camera, press join, and you are in the same private room. Nothing to
            install. Inside the room you can show your screen with one button, and leave at any time.
          </p>
          <div className="mt-4">
            <VideoRoom
              room={invite.room}
              name={invite.memberName}
              hint={`Only you and ${invite.owner} can join this room.`}
            />
          </div>
        </div>
        <p className="text-center text-[11px] text-slate-500">
          The call is peer to peer: video and voice travel straight between your browser and theirs, not through the
          server. Keep this tab open — closing it leaves the call.
        </p>
      </div>
    </main>
  );
}
