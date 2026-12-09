import { NextResponse, type NextRequest } from "next/server";
import { activeMembers } from "@/lib/data";
import { getEvolutionConfig } from "@/lib/evolution";
import { polishHumanMessage } from "@/lib/humanize";
import { messageMembers, runOwnerCommand, sendCheckins, sendReminders } from "@/lib/manager";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";
import { DELIVERY_LABEL } from "@/lib/utils";
import { introduceMembers, welcomeOwner } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const ok = (message: string, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: true, message, ...extra });
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/** Quick actions from the dashboard: check-ins, reminders, broadcast, grammar polish, introductions. */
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
      const res = await sendCheckins(s, {
        date: today,
        memberIds: ids,
        force: body.force === true || Boolean(ids?.length),
      });
      if (res.sent === 0) {
        if (!(await activeMembers()).length) return fail("Add team members first.");
        return ok("Everyone active has already been asked today.");
      }
      if (res.delivered === 0) {
        return fail(`Saved the check-in, but it was not delivered. ${res.reason ?? "WhatsApp is not connected."}`);
      }
      if (res.delivered < res.sent) {
        return ok(`Check-in delivered to ${res.delivered} of ${res.sent} — the rest failed to send.`);
      }
      return ok(`Check-in sent to ${res.delivered} member${res.delivered > 1 ? "s" : ""}.`);
    }
      case "reminder": {
        const res = await sendReminders(s, today);
        if (res.sent === 0) return ok("No one to remind right now.");
        if (res.delivered === 0) {
          return fail(`Could not deliver the reminder: ${res.reason ?? "WhatsApp is not connected."}`);
        }
        if (res.delivered < res.sent) {
          return ok(`Reminder delivered to ${res.delivered} of ${res.sent} — the rest failed to send.`);
        }
        return ok(`Reminder sent to ${res.delivered} member${res.delivered > 1 ? "s" : ""}.`);
      }
      case "broadcast": {
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!text) return fail("Write a message first.");
        const team = await activeMembers();
        if (!team.length) return fail("Add team members first.");
        const res = await messageMembers(s, team, text, "broadcast");
        if (res.delivered === 0) {
          return fail(`Polished the message, but it was not delivered. ${res.reason ?? "WhatsApp is not connected."}`);
        }
        if (res.delivered < res.sent) {
          return ok(`Broadcast delivered to ${res.delivered} of ${res.sent} — the rest failed to send.`);
        }
        return ok(`Polished and sent broadcast to ${res.delivered} member${res.delivered > 1 ? "s" : ""}.`);
      }
      case "polish": {
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!text) return fail("Enter a draft to polish first.");
        const recipientName = typeof body.recipientName === "string" ? body.recipientName.trim() : undefined;
        const recipientRole =
          body.recipientRole === "member" || body.recipientRole === "contact" || body.recipientRole === "team"
            ? body.recipientRole
            : "general";
        const res = await polishHumanMessage(s, text, { recipientName, recipientRole });
        return ok("Polished your draft.", { text: res.text, usedAI: res.usedAI, changed: res.changed });
      }
      // The same reading a WhatsApp message from the owner gets ("who has not updated yet",
      // "tell Piash to call me", "assign Piash to fix the login bug by Friday"), from the dashboard.
      case "owner-command": {
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!text) return fail("Type a message first.");
        return ok(await runOwnerCommand(s, text, today));
      }
      case "introduce": {
        if (!getEvolutionConfig().configured) return fail("Link Chitti's WhatsApp number first in WhatsApp setup.");
        const ids = Array.isArray(body.memberIds)
          ? body.memberIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0)
          : undefined;
        const r = await introduceMembers(s, ids?.length ? ids : undefined, body.force === true);
        if (r.sent) {
          return ok(
            `${s.assistantName} introduced itself to ${r.sent} member${r.sent > 1 ? "s" : ""}${r.failed.length ? ` (could not reach ${r.failed.join(", ")})` : ""}.`,
          );
        }
        if (r.failed.length) return fail(`Could not deliver to ${r.failed.join(", ")}. Is Chitti's WhatsApp linked?`, 502);
        if (r.demo && !r.total) return fail("Demo members use placeholder numbers. Add your real team to introduce Chitti.");
        return ok("Everyone has already been introduced.");
      }
      case "welcome": {
        if (!s.ownerPhone) return fail("Add your personal WhatsApp number first.");
        const msg = await welcomeOwner(s);
        if (msg.delivery === "sent") return ok("Welcome message sent to your WhatsApp.");
        return fail(DELIVERY_LABEL[msg.delivery ?? "skipped"] ?? "Could not send the welcome message", 502);
      }
      default:
        return fail("Unknown action");
    }
  } catch (err) {
    console.error("[chitti] action failed:", err);
    return fail("Something went wrong. Please try again.", 500);
  }
}
