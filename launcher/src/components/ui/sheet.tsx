"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * Minimal right-side drawer. Hand-rolled rather than pulling in Radix for the
 * single use we have (the credits panel).
 *
 * Rendered through a portal on purpose: the trigger lives in a header that
 * uses `backdrop-blur`, and a backdrop-filter establishes a containing block
 * for `position: fixed` descendants — without the portal the overlay would be
 * clipped to the header instead of covering the viewport.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  // `open` is always false during SSR, so the portal only ever runs on the
  // client and needs no mounted guard.
  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Fermer le panneau"
        onClick={onClose}
        className="animate-fade absolute inset-0 h-full w-full cursor-default bg-ink/30 backdrop-blur-sm"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="animate-slide-in absolute inset-y-0 right-0 flex w-full max-w-sm flex-col border-l border-line bg-surface pb-[env(safe-area-inset-bottom,0px)] shadow-[0_16px_48px_rgba(16,24,40,0.16)]"
      >
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="grid size-8 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-surface-hover hover:text-ink"
            aria-label="Fermer"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto overscroll-contain p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
