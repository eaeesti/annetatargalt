import type { captureRequestError } from "@sentry/nextjs";
import { errorReportingOptions } from "@/utils/error-reporting";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

/**
 * The server's errors, reported if the build has a DSN
 * (utils/error-reporting); without one, the SDK isn't even loaded.
 */
export async function register() {
  if (!dsn) return;
  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.init(errorReportingOptions(dsn));
  } catch (error) {
    // The server starts without reporting, rather than not at all
    console.warn("Errors aren't reported: the reporting didn't start", error);
  }
}

/** Errors in rendering pages and in route handlers, as Next hands them over */
export async function onRequestError(
  ...args: Parameters<typeof captureRequestError>
) {
  if (!dsn) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(...args);
}
