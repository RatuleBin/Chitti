import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import SelfHeal from "@/components/SelfHeal";
import ApiGuard from "@/components/ApiGuard";

export const metadata: Metadata = {
  applicationName: "Chitti",
  title: { default: "Chitti — Team Manager", template: "%s · Chitti" },
  description:
    "Your team workspace on WhatsApp: daily work updates, tasks, clients, invoices, follow-ups and screen recordings — all in one place.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#6a54e6" },
    { media: "(prefers-color-scheme: dark)", color: "#14151a" },
  ],
  width: "device-width",
  initialScale: 1,
};

/**
 * Runs before the rest of the body paints, so a dark-mode user never sees a
 * white flash and the toggle reads the right state on load.
 */
const THEME_BOOT = `(function(){try{var s=localStorage.getItem("chitti:theme");var system=window.matchMedia("(prefers-color-scheme: dark)").matches;if(s==="dark"||(!s&&system)){document.documentElement.classList.add("dark");}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="bg-slate-50 font-sans text-slate-900 antialiased">
        <script id="theme-boot" dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        <SelfHeal />
        <ApiGuard />
        {children}
      </body>
    </html>
  );
}
