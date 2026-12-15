import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { ChevronLeft, ChevronRight, ClipboardList, Download } from "lucide-react";
import { db, ensureDb } from "@/db";
import { checkins, members, updates } from "@/db/schema";
import { AskUpdateButton, QuickActions } from "@/components/QuickActions";
import { Avatar, Card, EmptyState, PageHeader, Pill, btn } from "@/components/ui";
import { activeMembers, isMemberOnLeave } from "@/lib/data";
import { getSettings } from "@/lib/settings";
import { addDays, formatClock, formatDay, zonedNow } from "@/lib/time";
import { UPDATE_STATUS_STYLES, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Daily updates" };

export default async function UpdatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ensureDb();
  const sp = await searchParams;
  const s = await getSettings();
  const today = zonedNow(s.timezone).date;
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;

  const [rows, team, cks] = await Promise.all([
    db
      .select({ u: updates, name: members.name, avatar: members.avatar, role: members.role, department: members.department })
      .from(updates)
      .leftJoin(members, eq(members.id, updates.memberId))
      .where(eq(updates.date, date))
      .orderBy(desc(updates.id)),
    activeMembers(),
    db.select().from(checkins).where(eq(checkins.date, date)),
  ]);

  const latest = new Map<number | null, (typeof rows)[number]>();
  for (const r of rows) if (r.u.memberId !== null && !latest.has(r.u.memberId)) latest.set(r.u.memberId, r);
  // Updates from a removed teammate survive detached; they never count against the team's report rate.
  const orphans = rows.filter((r) => r.u.memberId === null);
  const list = [...Array.from(latest.values()), ...orphans];
  const reported = Array.from(latest.values()).filter((r) => team.some((m) => m.id === r.u.memberId)).length;
  // Someone on leave is not "waiting" — Home already treats an empty day for them as expected.
  const missing = team.filter((m) => !latest.has(m.id) && !isMemberOnLeave(m, date));
  const checkinState = (m: { id: number }) => {
    const c = cks.find((x) => x.memberId === m.id);
    return c?.remindedAt ? "Reminded" : c?.sentAt ? "Asked" : "Pending";
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Daily updates"
        description="Daily work reports from your team, with one tap to nudge whoever is missing."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <QuickActions compact />
            <a href="/api/updates/export" className={btn.secondary}>
              <Download /> Export CSV
            </a>
          </div>
        }
      />

      {/* Date switcher */}
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/updates?date=${addDays(date, -1)}`} className={cn(btn.secondary, "px-3")} aria-label="Previous day">
          <ChevronLeft />
        </Link>
        <div
          className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-800"
          title={date}
        >
          {date === today ? "Today" : formatDay(date)}
          {date !== today && <span className="font-normal text-slate-400"> · {date}</span>}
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
            Today
          </Link>
        )}
        <span className="ml-auto flex items-center gap-2 text-xs font-medium text-slate-500">
          <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
            <span
              className="block h-full rounded-full bg-brand-500"
              style={{ width: `${team.length ? Math.round((reported / team.length) * 100) : 0}%` }}
            />
          </span>
          {reported} of {team.length} reported
        </span>
      </div>

      {missing.length > 0 && date === today && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
              Waiting on {missing.length} {missing.length === 1 ? "person" : "people"}
            </p>
            <Link href="/messages?f=team" className="text-[11px] font-semibold text-amber-700 underline underline-offset-2">
              Open team chat
            </Link>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {missing.map((m) => (
              <span
                key={m.id}
                className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-white py-1 pl-1.5 pr-1.5 text-[11px] font-medium text-slate-700"
              >
                <Avatar name={m.name} size="sm" src={m.avatar} />
                {m.name.split(" ")[0]}
                <span className="text-slate-400">{checkinState(m)}</span>
                <AskUpdateButton memberId={m.id} name={m.name} compact />
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Updates list as clean cards */}
      {list.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="size-6" />}
          title="No updates yet for this day"
          description="Send a check-in from Home, or ping a teammate above."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map(({ u, name, avatar, role, department }) => (
            <Card key={u.id} className="space-y-3.5 p-5">
              <div className="flex items-start justify-between gap-3">
                {(() => {
                  const label = name ?? "Former teammate";
                  const head = (
                    <>
                      <Avatar name={label} src={avatar} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-slate-900 hover:text-brand-600">{label}</span>
                        </div>
                        <p className="truncate text-xs text-slate-400">
                          {department || role || "Team"} · {formatClock(u.createdAt, s.timezone)}
                        </p>
                      </div>
                    </>
                  );
                  // The teammate is gone: their update stays readable, but there is no profile to open.
                  return u.memberId === null ? (
                    <div className="flex min-w-0 items-center gap-3">{head}</div>
                  ) : (
                    <Link href={`/team/${u.memberId}`} className="flex min-w-0 items-center gap-3">{head}</Link>
                  );
                })()}
                <Pill className={UPDATE_STATUS_STYLES[u.status]}>{u.status}</Pill>
              </div>

              <div className="space-y-2 text-xs leading-relaxed">
                {u.completed !== "None" && (
                  <div className="rounded-xl bg-slate-50 px-3 py-2">
                    <span className="font-semibold text-slate-700">Completed: </span>
                    <span className="text-slate-600">{u.completed}</span>
                  </div>
                )}
                {u.inProgress !== "None" && (
                  <div className="rounded-xl bg-slate-50 px-3 py-2">
                    <span className="font-semibold text-slate-700">Working on: </span>
                    <span className="text-slate-600">{u.inProgress}</span>
                  </div>
                )}
                {u.blockers !== "None" && (
                  <div className="rounded-xl bg-rose-50 px-3 py-2 text-rose-700">
                    <span className="font-semibold">Blocked: </span>
                    <span>{u.blockers}</span>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
