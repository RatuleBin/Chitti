/**
 * Where teammates get the Chitti agent. Built by the repo's own GitHub Actions workflow, published
 * as a release asset, and pointed at the latest build — or overridden with AGENT_DOWNLOAD_URL when
 * the file is served from the VPS itself.
 */
export const AGENT_REPO = "RatuleBin/Chitti";

export function agentDownloadUrl(): string {
  const configured = (process.env.AGENT_DOWNLOAD_URL || "").trim();
  if (configured) return configured;
  return `https://github.com/${AGENT_REPO}/releases/latest/download/ChittiAgent.exe`;
}
