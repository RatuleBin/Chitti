/**
 * The one ceiling on a chat attachment, shared by the browser (before a file is picked)
 * and the server (before a upload is parsed). Keep both sides on this file.
 */
export const MAX_CHAT_FILE_BYTES = 50 * 1024 * 1024;
