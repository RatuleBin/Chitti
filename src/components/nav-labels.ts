/** One source of truth for how a route is named in the top bar and the mobile header. */
export const SECTION_LABELS: Record<string, string> = {
  "": "Home",
  tasks: "Tasks",
  projects: "Projects",
  clients: "Clients",
  team: "Team",
  messages: "WhatsApp",
  chat: "Team chat",
  support: "Remote support",
  updates: "Updates",
  payments: "Payments",
  reports: "Reports",
  call: "Video call",
  recordings: "Recordings",
  connect: "WhatsApp setup",
  settings: "Settings",
  owner: "Owner notes",
  memory: "Memory",
};

export function sectionLabel(pathname: string) {
  const first = pathname.split("/").filter(Boolean)[0] ?? "";
  return SECTION_LABELS[first] ?? (first ? first.replace(/-/g, " ") : SECTION_LABELS[""]);
}

/**
 * The record a detail page is showing ("Website redesign" on /projects/1). The top bar only knows
 * the pathname, so the page publishes its title here and the breadcrumb reads it back.
 */
let detailLabel: string | null = null;
const detailListeners = new Set<() => void>();

export function setDetailLabel(next: string | null) {
  if (detailLabel === next) return;
  detailLabel = next;
  for (const notify of detailListeners) notify();
}

export function subscribeDetailLabel(notify: () => void) {
  detailListeners.add(notify);
  return () => {
    detailListeners.delete(notify);
  };
}

export function getDetailLabel() {
  return detailLabel;
}
