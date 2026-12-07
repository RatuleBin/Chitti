"use client";

import { useEffect } from "react";

const KEY = "chitti:self-heal-at";

function looksLikeStaleChunk(message: string): boolean {
  // Deliberately chunk-specific: a flaky network ("Failed to fetch") must never reload the page,
  // because that would drop a call in progress.
  return /Loading chunk|ChunkLoadError|dynamically imported module|Importing a module script failed/i.test(
    message,
  );
}

/**
 * After a deploy the browser can be holding page chunks that no longer exist on the server, and
 * Next.js answers that with "This page couldn't load". One automatic reload picks up the new build;
 * the timestamp guard stops a genuine server fault from turning into a reload loop.
 */
export default function SelfHeal() {
  useEffect(() => {
    const heal = (message: string) => {
      if (!looksLikeStaleChunk(message)) return;
      try {
        const last = Number(window.sessionStorage.getItem(KEY) ?? 0);
        if (Date.now() - last < 20_000) return;
        window.sessionStorage.setItem(KEY, String(Date.now()));
      } catch {
        return;
      }
      window.location.reload();
    };

    const onError = (event: ErrorEvent) => heal(`${event.message} ${event.error instanceof Error ? event.error.name : ""}`);
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason as { name?: string; message?: string } | undefined;
      heal(`${reason?.name ?? ""} ${reason?.message ?? String(event.reason ?? "")}`);
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
