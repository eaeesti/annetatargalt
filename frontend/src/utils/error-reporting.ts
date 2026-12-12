import { SCRUBBING_OPTIONS } from "@/utils/error-scrubbing";

/*
 * Errors go to Bugsink (or any Sentry-compatible service) when
 * NEXT_PUBLIC_SENTRY_DSN is set at build time, and nowhere without it: from
 * the server (instrumentation.ts) and from visitors' browsers
 * (browser-error-reporting.ts). What may be sent, and what never is, is in
 * error-scrubbing.ts.
 */

/**
 * The options both sides start with. Nothing about the request or the user
 * is collected, cleaned or not. Errors only: with no tracing option at all,
 * nothing is traced, and nothing is replayed.
 */
export function errorReportingOptions(dsn: string) {
  return {
    dsn,
    environment: process.env.NODE_ENV,
    ...SCRUBBING_OPTIONS,
    // Next treats a promise nobody awaited as harmless (a fetch started
    // early and never used), so its server doesn't report them as errors
    integrations: <I extends { name: string }>(defaults: I[]) =>
      defaults.filter(({ name }) => name !== "OnUnhandledRejection"),
    // A failed fetch's message stays as the browser wrote it: the site shows
    // and compares it, and the report keeps none of it anyway
    enhanceFetchErrorMessages: false as const,
    ignoreErrors: [
      // Bots posting made-up server actions
      /Server Reference ID did not match/,
      // A browser's own warning about layout, not an error in the code
      /^ResizeObserver loop/,
    ],
  };
}
