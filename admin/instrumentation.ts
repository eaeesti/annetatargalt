import type { captureRequestError } from "@sentry/nextjs";
import { errorReportingOptions } from "./lib/error-reporting";

const dsn = process.env.SENTRY_DSN;

/**
 * The server's errors, reported if SENTRY_DSN is set (lib/error-reporting);
 * without it, the SDK isn't even loaded.
 */
export async function register() {
  if (!dsn) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init(errorReportingOptions(dsn));
}

/** Errors in rendering pages and in route handlers, as Next hands them over */
export async function onRequestError(
  ...args: Parameters<typeof captureRequestError>
) {
  if (!dsn) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(...args);
}
