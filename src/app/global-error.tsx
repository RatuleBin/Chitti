"use client";

import { useEffect, useState } from "react";

/**
 * The last line of defence: this renders when the root layout itself fails, which is the one case
 * Next.js otherwise answers with its bare "This page couldn't load" screen. It must bring its own
 * <html> and <body>, and it must never depend on anything from the app shell.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    console.error("[chitti] unhandled error:", error);
  }, [error]);

  async function copy() {
    const lines = [
      `page: ${typeof window !== "undefined" ? window.location.pathname + window.location.search : "(unknown)"}`,
      `time: ${new Date().toISOString()}`,
      `error: ${error.name || "Error"}${error.message ? `: ${error.message}` : ""}`,
      error.digest ? `reference: ${error.digest}` : "",
      typeof navigator !== "undefined" ? `browser: ${navigator.userAgent}` : "",
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked — the message is on screen
    }
  }

  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "Inter, system-ui, -apple-system, Segoe UI, sans-serif", background: "#f8fafc", color: "#0f172a" }}>
        <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: "24px" }}>
          <div style={{ width: "100%", maxWidth: "420px", textAlign: "center" }}>
            <div
              style={{
                width: 44,
                height: 44,
                margin: "0 auto",
                borderRadius: 12,
                background: "#fee2e2",
                color: "#be123c",
                display: "grid",
                placeItems: "center",
                fontSize: 20,
              }}
            >
              !
            </div>
            <h1 style={{ marginTop: 16, fontSize: 18, fontWeight: 600 }}>Chitti hit a snag</h1>
            <p style={{ marginTop: 6, fontSize: 14, color: "#64748b", lineHeight: 1.5 }}>
              The page failed before it could draw. Nothing you typed was lost — reload and you will be where you were.
            </p>
            {error.message ? (
              <p
                style={{
                  marginTop: 12,
                  padding: "8px 10px",
                  borderRadius: 10,
                  border: "1px solid #e2e8f0",
                  background: "white",
                  fontSize: 11,
                  lineHeight: 1.5,
                  color: "#b91c1c",
                  wordBreak: "break-word",
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                }}
              >
                {error.message}
              </p>
            ) : null}
            {error.digest ? (
              <p style={{ marginTop: 8, fontSize: 11, color: "#94a3b8" }}>Reference: {error.digest}</p>
            ) : null}
            <button
              type="button"
              onClick={() => void copy()}
              style={{
                marginTop: 12,
                border: "1px solid #e2e8f0",
                borderRadius: 8,
                background: "white",
                color: "#475569",
                padding: "6px 10px",
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              {copied ? "Copied" : "Copy details"}
            </button>
            <div style={{ marginTop: 20, display: "flex", gap: 8, justifyContent: "center" }}>
              <button
                type="button"
                onClick={() => {
                  reset();
                  window.location.reload();
                }}
                style={{
                  border: 0,
                  borderRadius: 10,
                  background: "#6a54e6",
                  color: "white",
                  padding: "10px 16px",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Reload Chitti
              </button>
              {/* A plain anchor on purpose: when the root layout failed, the router may be broken too. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/"
                style={{
                  borderRadius: 10,
                  border: "1px solid #e2e8f0",
                  background: "white",
                  color: "#334155",
                  padding: "10px 16px",
                  fontSize: 14,
                  fontWeight: 500,
                  textDecoration: "none",
                }}
              >
                Go home
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
