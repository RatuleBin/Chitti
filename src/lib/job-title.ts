/**
 * What to call someone's job: their role, else their department, else "Team". Kept free of
 * database imports so the portal (a client component) can use it too.
 */
export const jobTitleOf = (m: { role: string | null; department: string | null }) => (m.role || m.department || "Team").trim() || "Team";
