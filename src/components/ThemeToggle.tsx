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
}

export default function ThemeToggle({ className, compact }: { className?: string; compact?: boolean }) {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    void Promise.resolve().then(() => setDark(document.documentElement.classList.contains("dark")));
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    apply(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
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
