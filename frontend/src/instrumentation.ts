import * as Sentry from "@sentry/nextjs";
import { errorReportingOptions } from "./utils/error-reporting";

/** The server's errors, reported if the build has a DSN (utils/error-reporting) */
export function register() {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (dsn) Sentry.init(errorReportingOptions(dsn));
}

/** Errors in rendering pages and in route handlers, as Next hands them over */
export const onRequestError = Sentry.captureRequestError;
