import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { members, updates } from "@/db/schema";
import { getSettings } from "@/lib/settings";
import { formatClock } from "@/lib/time";

export const dynamic = "force-dynamic";

const HEADER = [
  "Date",
  "Time",
  "Name",
  "Phone/Sender",
  "Role",
  "Completed",
  "In Progress",
  "Blockers",
  "Status",
  "Quality (1-5)",
  "AI Assessment",
  "Raw Message",
];

function cell(value: unknown) {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // prevent spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
}

/** CSV with the original Chitti Google Sheet columns (+ AI review). */
export async function GET() {
  const s = await getSettings();
  const rows = await db
    .select({ u: updates, name: members.name, phone: members.phone, role: members.role })
    .from(updates)
    .innerJoin(members, eq(members.id, updates.memberId))
    .orderBy(desc(updates.date), desc(updates.id))
    .limit(20000);
  const lines = [HEADER.map(cell).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.u.date,
        formatClock(r.u.createdAt, s.timezone),
        r.name,
        r.phone,
        r.role,
        r.u.completed,
        r.u.inProgress,
        r.u.blockers,
        r.u.status,
        r.u.quality ?? "",
        r.u.assessment ?? "",
        r.u.rawMessage,
      ]
        .map(cell)
        .join(","),
    );
  }
  return new Response(`\uFEFF${lines.join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="chitti-work-updates-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
