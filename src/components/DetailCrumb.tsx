"use client";

import { useEffect } from "react";
import { setDetailLabel } from "./nav-labels";

/** Renders nothing: it hands the page's title to the top bar breadcrumb, and takes it back on unmount. */
export default function DetailCrumb({ label }: { label: string }) {
  useEffect(() => {
    setDetailLabel(label.trim() || null);
    return () => setDetailLabel(null);
  }, [label]);
  return null;
}
