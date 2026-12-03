"use client";

import { useEffect, useRef } from "react";

/**
 * Shared behaviour for overlays: Escape closes, the page behind stops scrolling,
 * and focus returns to whatever opened the overlay.
 */
export function useDialogDismiss(active: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current();
      }
    };
    const body = document.body;
    const overflow = body.style.overflow;
    body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [active]);
}
