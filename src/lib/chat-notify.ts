import { activeMembers, isDelivered, sendToMember } from "./data";
import { sanitizeHumanText } from "./humanize";
import { linkLines, paragraphs, quotedBlock } from "./message-layout";
import { memberPortalLink } from "./manager";
import type { Settings } from "@/db/schema";

/**
 * The team chat reaches people where they already are: when the owner posts, every active
 * teammate gets the line on WhatsApp with a link that opens their portal straight on the
 * chat tab, so answering is one tap. Chitti only relays here; it never writes in the chat.
 */

export type ChatNotifyReport = { sent: number; delivered: number; reason?: string };

/** What the owner's post becomes on WhatsApp. Exported so the wording can be checked in one place. */
export function chatNotifyText(
  s: Settings,
  memberName: string,
  post: { text: string; hasImage: boolean; hasFile?: boolean },
  link: string | null,
): string {
  const owner = s.ownerName.trim() || "The owner";
  const first = memberName.trim().split(/\s+/)[0] || "there";
  // Who posted, then their words on their own lines as they wrote them, then the way in.
  const piece = post.hasImage ? "a photo" : post.hasFile ? "a file" : null;
  let what: string;
  if (post.text && piece) what = `${owner} posted in the team chat with ${piece}.`;
  else if (post.text) what = `${owner} posted in the team chat.`;
  else what = `${owner} shared ${piece ?? "something"} in the team chat.`;
  const where = linkLines("Read it and reply here", link, "Open your portal to read it and reply.").join("\n");
  return sanitizeHumanText(paragraphs([`Hi ${first}, ${what}`, quotedBlock(post.text), where]));
}

export async function notifyTeamOfChatPost(
  s: Settings,
  post: { text: string; hasImage: boolean; hasFile?: boolean },
  opts: { baseUrl?: string | null } = {},
): Promise<ChatNotifyReport> {
  const team = await activeMembers();
  if (!team.length) return { sent: 0, delivered: 0, reason: "No teammates yet." };
  let delivered = 0;
  let reason: string | undefined;
  // One message per person, in parallel: a ten person team should not wait ten round trips.
  const results = await Promise.allSettled(
    team.map(async (m) => {
      const portal = await memberPortalLink(m.id, opts.baseUrl ?? null);
      const link = portal ? `${portal}?tab=chat` : null;
      const msg = await sendToMember(m, chatNotifyText(s, m.name, post, link), "chat", { chatPost: true });
      if (!isDelivered(msg.delivery)) throw new Error(msg.meta?.deliveryError || "WhatsApp is not connected.");
      return true;
    }),
  );
  for (const r of results) {
    if (r.status === "fulfilled") delivered += 1;
    else reason = r.reason instanceof Error ? r.reason.message : "WhatsApp is not connected.";
  }
  return { sent: team.length, delivered, reason: delivered < team.length ? reason : undefined };
}
