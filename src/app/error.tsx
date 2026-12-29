"use client";

import { AlertTriangle } from "lucide-react";

export default function AppError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center p-6">
      <div className="max-w-sm w-full text-center">
        <div className="size-11 rounded-full bg-surface text-warn flex items-center justify-center mx-auto mb-5">
          <AlertTriangle
            aria-hidden="true"
            strokeWidth={1.75}
            className="size-5"
          />
        </div>
        <h1 className="text-xl font-semibold tracking-[-0.02em] text-ink text-balance mb-2">
          Couldn’t load this page
        </h1>
        <p className="text-sm text-ink-2 leading-relaxed text-pretty mb-6">
          Your session or permissions may have changed. Reload to pick up where
          you left off.
        </p>
        <button
          type="button"
          onClick={() => reset()}
          className="min-h-11 px-5 py-2 rounded-full bg-ink text-white text-sm font-medium hover:bg-ink-hover transition-[background-color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer"
        >
          Reload page
        </button>
      </div>
    </div>
  );
}
