import { SCRUBBING_OPTIONS } from "./error-scrubbing";
import { isRecord } from "./narrow";

/*
 * Errors go to Bugsink (or any Sentry-compatible service) when SENTRY_DSN is
 * set, and nowhere without it: then the SDK isn't even loaded. What may be
 * sent, and what never is, is in error-scrubbing.ts.
 */

type Sdk = typeof import("@sentry/node");

/** What of Strapi the reporting takes over: its logger's errors and its stop */
interface ReportingStrapi {
  log: { error: (...args: never[]) => unknown };
  stop: (exitCode?: number) => unknown;
  server?: { httpServer?: { listening: boolean; close: () => unknown } };
}

/** The SDK, once reporting has started */
let sentry: Sdk | null = null;

/** Errors logged that are someone else's doing: scanners probing for files */
const IGNORED = [/Malicious Path/];

/**
 * Starts reporting, if SENTRY_DSN is set: what's logged as an error, through
 * Strapi's logger (an unexpected error in a request, our own code's failures)
 * or console.error, and what stops the process. A failed start is sent
 * before Strapi exits. Started when Strapi loads src/index.ts, before the
 * plugins register, so their failures are reported too.
 */
export async function startErrorReporting(strapi: ReportingStrapi) {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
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

  // A promise nobody catches stops the process, as it does without
  // reporting, once it's been sent; Docker starts Strapi again.
  process.on("unhandledRejection", (reason) => {
    process.stderr.write(`Unhandled rejection: ${describe(reason)}\n`);
    Sentry.captureException(reason);
    void Sentry.flush(2000).finally(() => process.exit(1));
  });

  // Strapi's logger, with what was logged as it was, before winston turns it
  // into text: an error keeps its stack and its cause.
  const logError = strapi.log.error.bind(strapi.log);
  Reflect.set(strapi.log, "error", (...args: unknown[]) => {
    report(Sentry, args);
    return Reflect.apply(logError, undefined, args);
  });

  // A failed start: Strapi logs it, then exits at once. It serves nothing
  // more while what's waiting is sent (Strapi goes on as if it had stopped).
  const stop = strapi.stop.bind(strapi);
  Reflect.set(strapi, "stop", (exitCode?: number) => {
    const httpServer = strapi.server?.httpServer;
    if (httpServer?.listening) httpServer.close();
    void Sentry.flush(2000).finally(() => stop(exitCode));
  });
}

/** A rejection's reason as text, whatever it is */
function describe(reason: unknown) {
  if (reason instanceof Error) return reason.stack ?? reason.message;
  try {
    return String(reason);
  } catch {
    return Object.prototype.toString.call(reason);
  }
}

/** What was logged: an error, with what was said about it, or a message */
function report(Sentry: Sdk, args: unknown[]) {
  const error = args.find((arg) => arg instanceof Error);
  const text = args
    .filter((arg) => !(arg instanceof Error))
    .map((arg) =>
      typeof arg === "string"
        ? arg
        : isRecord(arg) && typeof arg.message === "string"
          ? arg.message
          : "",
    )
    .filter(Boolean)
    .join(" ");
  const said = [text, error instanceof Error ? error.message : ""];
  if (IGNORED.some((pattern) => said.some((line) => pattern.test(line)))) {
    return;
  }
  if (error) {
    Sentry.withScope((scope) => {
      if (text) scope.addBreadcrumb({ category: "log", message: text });
      Sentry.captureException(error);
    });
  } else {
    Sentry.captureMessage(
      text || "An error was logged without a message",
      "error",
    );
  }
}

/** Sends what's still waiting, before the process stops */
export async function flushErrorReports() {
  await sentry?.flush(2000);
}
