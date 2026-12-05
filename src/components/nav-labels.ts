/** One source of truth for how a route is named in the top bar and the mobile header. */
export const SECTION_LABELS: Record<string, string> = {
  "": "Home",
  tasks: "Tasks",
  projects: "Projects",
  calendar: "Calendar",
  clients: "Clients",
  team: "Team",
  messages: "Messages",
  updates: "Updates",
  followups: "Follow-ups",
  reports: "Reports",
  call: "Video call",
  recordings: "Recordings",
  connect: "WhatsApp setup",
  deploy: "Deploy",
  settings: "Settings",
};

export function sectionLabel(pathname: string) {
  const first = pathname.split("/").filter(Boolean)[0] ?? "";
  return SECTION_LABELS[first] ?? (first ? first.replace(/-/g, " ") : SECTION_LABELS[""]);
}
