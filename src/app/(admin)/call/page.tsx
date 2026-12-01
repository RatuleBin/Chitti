import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { Video } from "lucide-react";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import CallRoom from "@/components/CallRoom";
import { Avatar, Card, PageHeader } from "@/components/ui";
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
    role: m.role,
    department: m.department,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Call Room"
        description="Start a camera and mic check, then jump straight into that teammate's WhatsApp thread"
      />

      <CallRoom
        teammates={teammates}
        initialMemberId={Number.isInteger(requestedId) && requestedId > 0 ? requestedId : undefined}
        ownerName={s.ownerName}
      />

      {teammates.length > 0 && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Start with someone</h2>
            <Link href="/team" className="text-xs font-medium text-emerald-600 hover:text-emerald-700">
              Team
            </Link>
          </div>
          <ul className="grid gap-2 p-3 sm:grid-cols-2">
            {teammates.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 px-3 py-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={m.name} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{m.name}</p>
                    <p className="truncate text-[11px] text-slate-500">{m.role || m.department}</p>
                  </div>
                </div>
                <Link
                  href={`/call?member=${m.id}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100"
                >
                  <Video className="size-3.5" /> Call
                </Link>
              </li>
            ))}
          </ul>
        </Card>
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
