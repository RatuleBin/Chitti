"use client";

import { useEffect } from "react";

/**
 * One expired cookie should look like "sign in again", not like a dashboard where every button does
 * nothing. Every screen in Chitti talks to /api/*, and those answer 401 once the login no longer
 * matches (password changed, cookie cleared) — this sends the person to the login screen with the
 * page they were on, exactly once.
 */
export default function ApiGuard() {
  useEffect(() => {
    const original = window.fetch.bind(window);

    const guarded: typeof window.fetch = async (input, init) => {
      const res = await original(input, init);
      if (res.status !== 401) return res;
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      if (!url.includes("/api/") || url.includes("/api/auth/")) return res;
      if (typeof window === "undefined" || window.location.pathname.startsWith("/login")) return res;
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      // A full navigation on purpose: every cached component state is stale once the session is gone,
      // and `replace` keeps the broken page out of the back-button history.
      window.location.replace(`/login?next=${next}&expired=1`);
      return res;
    };

    window.fetch = guarded;
    return () => {
      window.fetch = original;
    };
  }, []);

  return null;
}
