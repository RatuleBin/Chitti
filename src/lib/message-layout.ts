/**
 * How Chitti's messages are laid out on WhatsApp, whatever they are about.
 *
 * One idea per line. A blank line between groups. A label with a colon is followed by its
 * value on the same line; a heading without a colon is followed by a block underneath. A
 * link always stands on its own line so it is easy to tap and never splits a sentence.
 * WhatsApp formatting (*bold*, bullets, emoji) survives the voice rules in humanize.ts.
 */

/** A lead-in for a link, with the address on the next line. Without an address, one plain sentence instead. */
export function linkLines(label: string, url: string | null, fallback: string): string[] {
  return url ? [`${label}:`, url] : [fallback];
}

/** Items that each deserve their own paragraph, like the lines of the evening read. */
export function paragraphs(items: Array<string | null | undefined>): string {
  return items.filter((item): item is string => Boolean(item && item.trim())).join("\n\n");
}

/** Names the way a person says them: "Mehedi", "Mehedi and Rakib", "Mehedi, Rakib and Sumaiya". */
export function andList(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** A quoted message, kept on its own line with the writer's line breaks, so it reads as their words and not as part of Chitti's sentence. */
export function quotedBlock(text: string, max = 300): string {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  if (!lines) return "";
  const kept = lines.length > max ? `${lines.slice(0, max).trimEnd()}...` : lines;
  return `"${kept}"`;
}
