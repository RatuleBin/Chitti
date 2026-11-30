import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { ChevronLeft, ChevronRight, ClipboardList, Download, Sparkles, UserRound } from "lucide-react";
import { db, ensureDb } from "@/db";
import { checkins, members, updates } from "@/db/schema";
import { AskUpdateButton, SyncAiUpdatesButton } from "@/components/QuickActions";
import { Avatar, Card, EmptyState, PageHeader, Pill, btn } from "@/components/ui";
import { activeMembers } from "@/lib/data";
import { getSettings } from "@/lib/settings";
import { addDays, formatClock, formatDay, zonedNow } from "@/lib/time";
import { UPDATE_STATUS_STYLES, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Daily Updates" };

export default async function UpdatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ensureDb();
  const sp = await searchParams;
  const s = await getSettings();
  const today = zonedNow(s.timezone).date;
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;

  const [rows, team, cks] = await Promise.all([
    db
      .select({ u: updates, name: members.name, role: members.role, department: members.department, isAi: members.isAi })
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
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Daily Updates"
        description="Daily work reports from your AI specialists and human team members"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SyncAiUpdatesButton />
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
            Today
          </Link>
        )}
        <span className="ml-auto text-xs font-medium text-slate-500">
          {list.length} of {team.length} reported
        </span>
      </div>

      {/* Updates list as clean cards */}
      {list.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="size-6" />}
          title="No updates yet for this day"
          description="Click 'Ask team for updates' on Home or Ping any member below."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map(({ u, name, role, department, isAi }) => (
            <Card key={u.id} className="space-y-3.5 p-5">
              <div className="flex items-start justify-between gap-3">
                <Link href={`/team/${u.memberId}`} className="flex min-w-0 items-center gap-3">
                  <Avatar name={name} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-slate-900 hover:text-emerald-600">{name}</span>
                      {isAi ? (
                        <Pill className="bg-violet-50 text-violet-700 ring-violet-200">
                          <Sparkles className="size-2.5" /> AI
                        </Pill>
                      ) : (
                        <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">
                          <UserRound className="size-2.5" /> Human
                        </Pill>
                      )}
                    </div>
                    <p className="truncate text-xs text-slate-400">
                      {department || role || "Team"} · {formatClock(u.createdAt, s.timezone)}
                    </p>
                  </div>
                </Link>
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

      {/* Pending members with 1-click Ping */}
      {missing.length > 0 && date === today && (
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-900">Waiting for update ({missing.length})</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {missing.map((m) => {
              const c = cks.find((x) => x.memberId === m.id);
              return (
                <div key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 px-3 py-2">
                  <Link href={`/team/${m.id}`} className="flex min-w-0 items-center gap-2">
                    <Avatar name={m.name} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-800">{m.name}</p>
                      <p className="text-[11px] text-slate-400">
                        {c?.remindedAt ? "Reminded" : c?.sentAt ? "Asked" : "Pending"}
                      </p>
                    </div>
                  </Link>
                  <AskUpdateButton memberId={m.id} name={m.name} />
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
