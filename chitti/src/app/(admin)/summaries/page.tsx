import { desc } from "drizzle-orm";
import { FileText } from "lucide-react";
import { db } from "@/db";
import { summaries } from "@/db/schema";
import { SummaryNowButton } from "@/components/QuickActions";
import { Card, PageHeader, Pill, WaText } from "@/components/ui";
import { getSettings } from "@/lib/settings";
import { formatClock, formatDay } from "@/lib/time";
import { DELIVERY_LABEL } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Daily summaries" };

export default async function SummariesPage() {
  const s = await getSettings();
  const rows = await db.select().from(summaries).orderBy(desc(summaries.id)).limit(30);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Daily summaries"
        description={
          s.summaryEnabled
            ? `${s.assistantName} sends you a full work report every ${s.summaryEveryday ? "day" : "workday"} at ${s.summaryTime} (${s.timezone}).`
            : "Automatic summaries are turned off in Settings — you can still generate one anytime."
        }
        actions={<SummaryNowButton />}
      />

      {rows.length === 0 ? (
        <Card className="p-12 text-center">
          <FileText className="mx-auto size-10 text-slate-300" />
          <p className="mt-3 font-medium text-slate-700">No summaries yet</p>
          <p className="mt-1 text-sm text-slate-400">The first one arrives at {s.summaryTime}, or generate one now.</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {rows.map((r) => (
            <Card key={r.id} className="p-5">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="font-semibold text-slate-900">{formatDay(r.date)}</h2>
                <span className="text-xs text-slate-400">generated {formatClock(r.createdAt, s.timezone)}</span>
                <div className="ml-auto flex flex-wrap gap-1.5">
                  <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">
                    {r.stats.submitted}/{r.stats.members} updates
                  </Pill>
                  {r.stats.blocked > 0 && <Pill className="bg-rose-50 text-rose-700 ring-rose-200">{r.stats.blocked} blocked</Pill>}
                  {r.stats.tasksOverdue > 0 && <Pill className="bg-amber-50 text-amber-700 ring-amber-200">{r.stats.tasksOverdue} overdue</Pill>}
                  <Pill>{DELIVERY_LABEL[r.delivery ?? "skipped"] ?? r.delivery}</Pill>
                </div>
              </div>
              <div className="whitespace-pre-wrap rounded-xl bg-[#efeae2] p-4 text-sm leading-relaxed text-slate-800">
                <div className="rounded-lg bg-white p-4 shadow-sm">
                  <WaText text={r.content} />
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
