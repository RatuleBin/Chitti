import { desc } from "drizzle-orm";
import { FileText } from "lucide-react";
import { db, ensureDb } from "@/db";
import { summaries } from "@/db/schema";
import { SummaryNowButton } from "@/components/QuickActions";
import { Card, EmptyState, PageHeader, Pill, WaText } from "@/components/ui";
import { getSettings } from "@/lib/settings";
import { formatClock, formatDay } from "@/lib/time";
import { DELIVERY_LABEL } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Summaries" };

export default async function SummariesPage() {
  await ensureDb();
  const s = await getSettings();
  const rows = await db.select().from(summaries).orderBy(desc(summaries.id)).limit(30);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Daily Summaries"
        description={`Clear daily reports compiled by ${s.assistantName} across your AI specialists and human team`}
        actions={<SummaryNowButton />}
      />

      {rows.length === 0 ? (
        <EmptyState
          icon={<FileText className="size-6" />}
          title="No summaries yet"
          description="Click 'Generate & send now' above to create your first daily summary."
        />
      ) : (
        <div className="space-y-4">
          {rows.map((r) => (
            <Card key={r.id} className="p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3.5">
                <h2 className="font-semibold text-slate-900">{formatDay(r.date)}</h2>
                <span className="text-xs text-slate-400">· {formatClock(r.createdAt, s.timezone)}</span>
                <div className="ml-auto flex flex-wrap gap-1.5">
                  <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">
                    {r.stats.submitted}/{r.stats.members} updates
                  </Pill>
                  {r.stats.blocked > 0 && <Pill className="bg-rose-50 text-rose-700 ring-rose-200">{r.stats.blocked} blocked</Pill>}
                  {r.stats.tasksOverdue > 0 && <Pill className="bg-amber-50 text-amber-700 ring-amber-200">{r.stats.tasksOverdue} overdue</Pill>}
                  <Pill>{DELIVERY_LABEL[r.delivery ?? "skipped"] ?? r.delivery}</Pill>
                </div>
              </div>
              <div className="whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
                <WaText text={r.content} />
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
