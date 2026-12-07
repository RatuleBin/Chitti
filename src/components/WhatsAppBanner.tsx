"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MessageCircleOff, X } from "lucide-react";
import { readSession, writeSession } from "@/lib/storage";

const KEY = "chitti:wa-banner-hidden";

/**
 * One clear sentence instead of a red toast on every screen. When WhatsApp is not connected, every
 * send button (check-in, reminder, receipt, invite, support code) fails — which reads as "everything
 * is broken". This says the cause once, offers the fix, and stays out of the way.
 */
export default function WhatsAppBanner({ label }: { label: string }) {
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setHidden(readSession(KEY) === "1"), 0);
    return () => clearTimeout(t);
  }, []);

  if (hidden) return null;

  return (
    <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12px] leading-relaxed text-amber-900">
      <MessageCircleOff className="mt-0.5 size-4 shrink-0 text-amber-600" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          WhatsApp is {label.toLowerCase()}, so nothing can be sent to your team or clients yet.
        </p>
        <p className="mt-0.5 text-amber-800">
          Everything you type is saved — check-ins, reminders, receipts, call invites and support codes
          will all fail until it is linked.{" "}
          <Link href="/connect" className="font-semibold underline underline-offset-2 hover:text-amber-950">
            Connect WhatsApp
          </Link>
          .
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          writeSession(KEY, "1");
          setHidden(true);
        }}
        aria-label="Hide this notice"
        className="rounded-md p-1 text-amber-700 transition hover:bg-amber-100 hover:text-amber-900"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
