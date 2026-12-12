import * as Sentry from "@sentry/nextjs";
import { errorReportingOptions } from "./lib/error-reporting";

/** The server's errors, reported if SENTRY_DSN is set (lib/error-reporting) */
export function register() {
  const dsn = process.env.SENTRY_DSN;
  if (dsn) Sentry.init(errorReportingOptions(dsn));
}

/** Errors in rendering pages and in route handlers, as Next hands them over */
export const onRequestError = Sentry.captureRequestError;
