import { SCRUBBING_OPTIONS } from "./error-scrubbing";

/*
 * The admin panel's server errors go to Bugsink (or any Sentry-compatible
 * service) when SENTRY_DSN is set, and nowhere without it
 * (instrumentation.ts). What may be sent, and what never is, is in
 * error-scrubbing.ts: the panel shows donors' details, so this matters here
 * most.
 */

/**
 * The options it starts with. Nothing about the request or the user is
 * collected, cleaned or not. Errors only: with no tracing option at all,
 * nothing is traced.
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
    ignoreErrors: [
      // Bots posting made-up server actions
      /Server Reference ID did not match/,
    ],
  };
}
