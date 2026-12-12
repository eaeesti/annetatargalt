import { scrubBreadcrumb, scrubEvent } from "./error-scrubbing";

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
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    ignoreErrors: [
      // Bots posting made-up server actions
      /Server Reference ID did not match/,
      // Browser extensions, and pages left before a request finished
      /^ResizeObserver loop/,
      /Load failed|Failed to fetch|NetworkError when attempting to fetch/,
    ],
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}
