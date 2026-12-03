"use client";

import { Printer } from "lucide-react";
import { btn } from "./ui";

export default function PrintButton({ label = "Print / PDF" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={btn.secondary} title="Print or save as PDF">
      <Printer /> {label}
    </button>
  );
}
