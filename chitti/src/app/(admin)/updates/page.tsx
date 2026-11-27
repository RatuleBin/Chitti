import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { ChevronLeft, ChevronRight, ClipboardList, Download } from "lucide-react";
import { db } from "@/db";
import { checkins, members, updates } from "@/db/schema";
import { Avatar, Card, PageHeader, Pill, Stars, btn } from "@/components/ui";
import { STATUS_EMOJI } from "@/lib/constants";
import { activeMembers } from "@/lib/data";
import { getSettings } from "@/lib/settings";
import { addDays, formatClock, formatDay, zonedNow } from "@/lib/time";
import { UPDATE_STATUS_STYLES, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Work updates" };

export default async function UpdatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const s = await getSettings();
  const today = zonedNow(s.timezone).date;
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;

  const [rows, team, cks] = await Promise.all([
    db
      .select({ u: updates, name: members.name, role: members.role })
      .from(updates)
      .innerJoin(members, eq(members.id, updates.memberId))
      .where(eq(updates.date, date))
      .orderBy(desc(updates.id)),
    activeMembers(),
    db.select().from(checkins).where(eq(checkins.date, date)),
  ]);
  const latest = new Map<number, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.u.memberId)) latest.set(r.u.memberId, r);
  const list = Array.from(latest.values());
  const missing = team.filter((m) => !latest.has(m.id));

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Work updates"
        description="Daily updates parsed into Completed / In progress / Blockers / Status — the original Chitti sheet, now with AI review."
        actions={
          <a href="/api/updates/export" className={btn.secondary}>
            <Download /> Export CSV
          </a>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/updates?date=${addDays(date, -1)}`} className={cn(btn.secondary, "px-3")} aria-label="Previous day">
          <ChevronLeft />
        </Link>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-800">
          {date === today ? "Today" : formatDay(date)} <span className="font-normal text-slate-400">· {date}</span>
        </div>
        <Link
          href={`/updates?date=${addDays(date, 1)}`}
          className={cn(btn.secondary, "px-3", date >= today && "pointer-events-none opacity-40")}
          aria-label="Next day"
        >
          <ChevronRight />
        </Link>
        {date !== today && (
          <Link href="/updates" className={btn.ghost}>
            Back to today
          </Link>
        )}
        <span className="ml-auto text-sm text-slate-500">
          {list.length}/{team.length} reported · {rows.length} message{rows.length === 1 ? "" : "s"} parsed
        </span>
      </div>

      <Card className="overflow-hidden">
        {list.length === 0 ? (
          <div className="p-12 text-center">
            <ClipboardList className="mx-auto size-10 text-slate-300" />
            <p className="mt-3 font-medium text-slate-700">No updates for this day</p>
            <p className="mt-1 text-sm text-slate-400">Updates appear here as team members reply to {s.assistantName} on WhatsApp.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Member</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Completed</th>
                  <th className="px-4 py-3">In progress</th>
                  <th className="px-4 py-3">Blockers</th>
                  <th className="px-4 py-3">Quality</th>
                  <th className="px-4 py-3">{s.assistantName}&apos;s review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.map(({ u, name, role }) => (
                  <tr key={u.id} className="align-top hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <Link href={`/team/${u.memberId}`} className="flex items-center gap-2.5">
                        <Avatar name={name} size="sm" />
                        <div>
                          <div className="whitespace-nowrap font-medium text-slate-900 hover:underline">{name}</div>
                          <div className="text-xs text-slate-400">
                            {role || "Team member"} · {formatClock(u.createdAt, s.timezone)}
                          </div>
                        </div>
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <Pill className={UPDATE_STATUS_STYLES[u.status]}>
                        {STATUS_EMOJI[u.status]} {u.status}
                      </Pill>
                    </td>
                    <td className="min-w-48 max-w-xs px-4 py-3 text-slate-700">{u.completed}</td>
                    <td className="min-w-48 max-w-xs px-4 py-3 text-slate-700">{u.inProgress}</td>
                    <td className={cn("min-w-40 max-w-xs px-4 py-3", u.blockers !== "None" ? "text-rose-600" : "text-slate-400")}>{u.blockers}</td>
                    <td className="px-4 py-3">
                      <Stars value={u.quality} />
                    </td>
                    <td className="min-w-56 max-w-sm px-4 py-3 text-xs text-slate-500">{u.assessment || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {missing.length > 0 && (
        <Card className="p-5">
          <h2 className="font-semibold text-slate-900">No update from</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {missing.map((m) => {
              const c = cks.find((x) => x.memberId === m.id);
              return (
                <Link key={m.id} href={`/team/${m.id}`} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50">
                  <Avatar name={m.name} size="sm" />
                  <span className="font-medium text-slate-700">{m.name}</span>
                  <Pill className={c?.status === "missed" ? UPDATE_STATUS_STYLES.Missed : UPDATE_STATUS_STYLES.Waiting}>
                    {c?.status === "missed" ? "missed" : c?.remindedAt ? "reminded" : c?.sentAt ? "asked" : "not asked"}
                  </Pill>
                </Link>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
