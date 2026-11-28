import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Chitti — AI Team Manager", template: "%s · Chitti" },
  description:
    "Your 24/7 AI manager on WhatsApp: collects daily work updates from your team, checks their work, coordinates people, handles your inbox and sends you a daily summary.",
};

export const viewport: Viewport = { themeColor: "#059669" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-slate-50 font-sans text-slate-900 antialiased">{children}</body>
    </html>
  );
}
