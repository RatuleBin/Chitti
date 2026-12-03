"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

function apply(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  try {
    window.localStorage.setItem("chitti:theme", dark ? "dark" : "light");
  } catch {
    // storage can be blocked — the class still applies for this session
  }
  // Every toggle on the page (top bar, sidebar, mobile header) reads the same state.
  window.dispatchEvent(new Event("chitti:theme"));
}

export default function ThemeToggle({
  className,
  compact,
  showLabel,
}: {
  className?: string;
  compact?: boolean;
  /** Renders a full-width sidebar row with the mode name instead of a square icon button. */
  showLabel?: boolean;
}) {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const sync = () => setDark(document.documentElement.classList.contains("dark"));
    void Promise.resolve().then(sync);
    window.addEventListener("chitti:theme", sync);
    return () => window.removeEventListener("chitti:theme", sync);
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    apply(next);
  }

  const label = dark ? "Light mode" : "Dark mode";

  if (showLabel) {
    return (
      <button
        type="button"
        onClick={toggle}
        title={`Switch to ${label.toLowerCase()}`}
        aria-label={`Switch to ${label.toLowerCase()}`}
        className={cn(
          "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900",
          className,
        )}
      >
        {dark ? <Sun className="size-3.5 shrink-0" /> : <Moon className="size-3.5 shrink-0" />}
        <span className="truncate">{label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={`Switch to ${label.toLowerCase()}`}
      aria-label={`Switch to ${label.toLowerCase()}`}
      className={cn(
        "grid place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900",
        compact ? "size-8" : "size-8",
        className,
      )}
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}
