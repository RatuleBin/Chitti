import { NextResponse, type NextRequest } from "next/server";
import { activeMembers } from "@/lib/data";
import { getEvolutionConfig } from "@/lib/evolution";
import { messageMembers, sendCheckins, sendDailySummary, sendReminders } from "@/lib/manager";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";
import { DELIVERY_LABEL } from "@/lib/utils";
import { introduceMembers, welcomeOwner } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const ok = (message: string, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: true, message, ...extra });
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/** Quick actions from the dashboard: check-ins, reminders, summary, broadcast. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await getSettings();
  const today = zonedNow(s.timezone).date;
  try {
    switch (body.action) {
      case "checkin": {
        const ids = Array.isArray(body.memberIds)
          ? body.memberIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0)
          : undefined;
        const n = await sendCheckins(s, { date: today, memberIds: ids, force: body.force === true || Boolean(ids?.length) });
        if (!n && !(await activeMembers()).length) return fail("Add team members first.");
        return ok(n ? `Check-in sent to ${n} member${n > 1 ? "s" : ""} ✅` : "Everyone has already been asked (or already replied) today.");
      }
      case "reminder": {
        const n = await sendReminders(s, today);
        return ok(n ? `Reminder sent to ${n} member${n > 1 ? "s" : ""} ⏰` : "No one to remind — everyone replied or hasn't been asked yet.");
      }
      case "summary": {
        const row = await sendDailySummary(s, today, true);
        return ok(
          row.delivery === "sent"
            ? "Today's summary was sent to your WhatsApp ✅"
            : "Summary generated — see Summaries. Add your WhatsApp number in Settings to receive it on WhatsApp.",
          { summaryId: row.id },
        );
      }
      case "broadcast": {
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!text) return fail("Write a message first.");
        const team = await activeMembers();
        if (!team.length) return fail("Add team members first.");
        await messageMembers(s, team, text, "broadcast");
        return ok(`Broadcast sent to ${team.length} member${team.length > 1 ? "s" : ""} 📣`);
      }
      case "introduce": {
        if (!getEvolutionConfig().configured) return fail("Link Chitti's WhatsApp number first (WhatsApp setup).");
        const ids = Array.isArray(body.memberIds)
          ? body.memberIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0)
          : undefined;
        const r = await introduceMembers(s, ids?.length ? ids : undefined, body.force === true);
        if (r.sent) {
          return ok(
            `${s.assistantName} introduced itself to ${r.sent} member${r.sent > 1 ? "s" : ""} 👋${r.failed.length ? ` (couldn't reach ${r.failed.join(", ")})` : ""}`,
          );
        }
        if (r.failed.length) return fail(`Couldn't deliver to ${r.failed.join(", ")} — is Chitti's WhatsApp linked?`, 502);
        if (r.demo && !r.total) return fail("Demo members use placeholder numbers — add your real team to introduce Chitti.");
        return ok("Everyone has already been introduced ✅");
      }
      case "welcome": {
        if (!s.ownerPhone) return fail("Add your personal WhatsApp number first.");
        const msg = await welcomeOwner(s);
        if (msg.delivery === "sent") return ok("Welcome message sent to your WhatsApp ✅");
        return fail(DELIVERY_LABEL[msg.delivery ?? "skipped"] ?? "Couldn't send the welcome message", 502);
      }
      default:
        return fail("Unknown action");
    }
  } catch (err) {
    console.error("[chitti] action failed:", err);
    return fail("Something went wrong — please try again.", 500);
  }
}
