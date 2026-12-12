import * as Sentry from "@sentry/nextjs";
import { errorReportingOptions } from "@/utils/error-reporting";

let started = false;

/** Reports the browser's uncaught errors and rejected promises from now on */
export function startBrowserReporting(dsn: string) {
  if (started) return;
  started = true;
  Sentry.init(errorReportingOptions(dsn));
}

/**
 * Reports an error React caught, starting the reporting first if the page
 * hasn't finished loading yet, as with an error in its first render.
 */
export function reportBrowserError(dsn: string, error: unknown) {
  startBrowserReporting(dsn);
  Sentry.captureException(error);
}
