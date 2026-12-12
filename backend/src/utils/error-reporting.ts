import { describeError } from "./describe-error";
import { LOGGED_MESSAGE, SCRUBBING_OPTIONS } from "./error-scrubbing";
import { isRecord } from "./narrow";

/*
 * Errors go to Bugsink (or any Sentry-compatible service) when SENTRY_DSN is
 * set, and nowhere without it: then the SDK isn't even loaded. What may be
 * sent, and what never is, is in error-scrubbing.ts: no text anyone wrote or
 * logged.
 *
 * A failed start isn't reported here: Strapi exits at once, and counts on
 * nothing running after it says to stop. The deploy says so instead.
 */

type Sdk = typeof import("@sentry/node");

/** What of Strapi the reporting uses: its logger's errors and its server */
interface ReportingStrapi {
  log: {
    error: (...args: never[]) => unknown;
    warn: (message: string) => unknown;
  };
  server?: { httpServer?: { listening: boolean; close: () => unknown } };
}

/** The SDK, once reporting has started */
let sentry: Sdk | null = null;

/** Errors logged that are someone else's doing: scanners probing for files */
const IGNORED = [/Malicious Path/];

/**
 * Starts reporting, if SENTRY_DSN is set: what's logged as an error, through
 * Strapi's logger (an unexpected error in a request, our own code's failures)
 * or console.error, and what stops the process. Started when Strapi loads
 * src/index.ts, before the plugins register, so their failures are reported
 * too. If it can't start, Strapi starts without it.
 */
export async function startErrorReporting(strapi: ReportingStrapi) {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  try {
    const Sentry = await import("@sentry/node");
    Sentry.init({
      dsn,
      environment: process.env.NODE_ENV,
      // Errors only: with no tracing option at all, nothing is traced
      ...SCRUBBING_OPTIONS,
      integrations: (defaults) => [
        // Rejections are handled below, so that every one stops the process
        ...defaults.filter(({ name }) => name !== "OnUnhandledRejection"),
        Sentry.captureConsoleIntegration({ levels: ["error"] }),
      ],
      ignoreErrors: IGNORED,
    });
    sentry = Sentry;
    stopOnRejection(Sentry, strapi);
    reportLoggedErrors(Sentry, strapi);
  } catch (error) {
    strapi.log.warn(
      `Errors aren't reported: the reporting didn't start: ${describeError(error)}`,
    );
  }
}

/**
 * A promise nobody catches stops the process, as it does without reporting:
 * it takes no new requests, sends what's waiting while the ones under way
 * finish, then exits, and Docker starts Strapi again.
 */
function stopOnRejection(Sentry: Sdk, strapi: ReportingStrapi) {
  process.on("unhandledRejection", (reason) => {
    // What it was, without a query's values (describeError)
    process.stderr.write(`Unhandled rejection: ${describeError(reason)}\n`);
    const httpServer = strapi.server?.httpServer;
    if (httpServer?.listening) httpServer.close();
    Sentry.captureException(reason);
    void Sentry.flush(2000).finally(() => process.exit(1));
  });
}

/**
 * Strapi's logger, with what was logged as it was, before winston turns it
 * into text: an error goes as itself, with its stack and its cause. It's
 * logged first, as it would be without reporting, whatever the reporting
 * does.
 */
function reportLoggedErrors(Sentry: Sdk, strapi: ReportingStrapi) {
  const logError = strapi.log.error.bind(strapi.log);
  Reflect.set(strapi.log, "error", (...args: unknown[]) => {
    const logged = Reflect.apply(logError, undefined, args);
    try {
      report(Sentry, args);
    } catch {
      // Not reported, but logged
    }
    return logged;
  });
}

/** What was logged: the error in it, or that something was */
function report(Sentry: Sdk, args: unknown[]) {
  const said = args.map((arg) =>
    typeof arg === "string"
      ? arg
      : arg instanceof Error || isRecord(arg)
        ? String(arg.message)
        : "",
  );
  if (IGNORED.some((pattern) => said.some((text) => pattern.test(text)))) {
    return;
  }
  const error = args.find((arg) => arg instanceof Error);
  if (error) Sentry.captureException(error);
  else Sentry.captureMessage(LOGGED_MESSAGE, "error");
}

/** Sends what's still waiting, before the process stops */
export async function flushErrorReports() {
  await sentry?.flush(2000);
}
