/**
 * Where teammates get the Chitti agent. The Windows build is produced by this repo's own workflow
 * (`agent.yml`) and published as a release asset.
 *
 * The tag is pinned rather than "latest": a stray non-agent release would otherwise silently move
 * that URL to a file that does not exist, which is exactly the kind of quiet breakage that leaves
 * a teammate staring at a 404. Bump AGENT_TAG when a new agent is released.
 */
export const AGENT_REPO = "RatuleBin/Chitti";
export const AGENT_TAG = "agent-v1.0.1";

export function agentAssetUrl(tag: string = AGENT_TAG, file = "ChittiAgent.exe"): string {
  return `https://github.com/${AGENT_REPO}/releases/download/${tag}/${file}`;
}

export function agentDownloadUrl(): string {
  const configured = (process.env.AGENT_DOWNLOAD_URL || "").trim();
  if (configured) return configured;
  return agentAssetUrl();
}
