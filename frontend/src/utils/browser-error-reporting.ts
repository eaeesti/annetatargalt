import * as Sentry from "@sentry/nextjs";
import { errorReportingOptions } from "./error-reporting";

/** Reports the browser's uncaught errors and rejected promises from now on */
export function startBrowserReporting(dsn: string) {
  Sentry.init(errorReportingOptions(dsn));
}
