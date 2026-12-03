import type { ReactNode } from "react";

/**
 * Re-mounts on every navigation inside the dashboard, so each page fades in
 * instead of swapping instantly. The layout itself persists (sidebar, top bar).
 */
export default function AdminTemplate({ children }: { children: ReactNode }) {
  return <div className="animate-fade-in">{children}</div>;
}
