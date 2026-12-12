"use client";

import { useEffect } from "react";

/**
 * Shown when a page fails to render — most often because the frontend can't
 * talk to Strapi (bad API token after a prod-DB restore, backend not running).
 * The message thrown from utils/strapi.ts is already actionable, so surface it.
 */
export default function ErrorScreen({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
}) {
  // An error in the browser's rendering, which React catches before the
  // browser would report it. One from the server's has a digest instead of
  // its message, and the server has reported it (instrumentation.ts).
  // Without a DSN in the build, the reporting code isn't in it at all.
  useEffect(() => {
    const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
    if (!dsn || error.digest) return;
    // Its code can be gone after a deploy, on a page opened before it:
    // then there's nothing to report with
    import("@/utils/browser-error-reporting")
      .then(({ reportBrowserError }) => reportBrowserError(dsn, error))
      .catch(() => {});
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col justify-center gap-4 p-6">
      <h1 className="text-xl font-semibold">This page couldn&apos;t load</h1>
      <p className="text-sm leading-relaxed whitespace-pre-wrap text-neutral-600">
        {error?.message || "An unexpected error occurred."}
      </p>
      {reset && (
        <button
          onClick={reset}
          className="self-start rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
        >
          Try again
        </button>
      )}
    </div>
  );
}
