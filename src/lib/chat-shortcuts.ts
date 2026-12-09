/**
 * One-tap suggestions for the team chat, kept free of server imports so the chat component
 * can show them before anything loads. Each phrase is one Chitti already understands.
 */
export const CHITTI_SHORTCUTS: Record<"member" | "owner", string[]> = {
  member: ["Team status", "My tasks", "Who has not updated", "Help"],
  owner: ["How is the team doing", "Who has not updated yet", "What should I watch", "Help"],
};

const FOR_CHITTI =
  /^\s*@?chitti\b|^(team status|status|my tasks|who has (not|n't) updated|my checks|help|what can you do)\b|^(review|check|done for|definition of done for|what is|tell me about)\s|^(assign|remind me|tell everyone|tell |polish:|polish |send 8|check in with the team|remind the team|what should i watch|how is the team doing)/i;

/** Whether Chitti will answer this line, so the chat can show it writing while the reply comes. */
export const likelyForChitti = (text: string) => FOR_CHITTI.test(text.trim());

/** Where the chat remembers the last line read, for the unread badge on the sidebar and the portal tab. */
export const CHAT_SEEN_KEY = "chitti:chat-seen";
