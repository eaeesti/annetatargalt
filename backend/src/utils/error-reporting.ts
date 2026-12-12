import { Writable } from "node:stream";
import * as Sentry from "@sentry/node";
import type { Core } from "@strapi/strapi";
import { scrubBreadcrumb, scrubEvent } from "./error-scrubbing";
import { isRecord } from "./narrow";

/*
 * Errors go to Bugsink (or any Sentry-compatible service) when SENTRY_DSN is
 * set, and nowhere without it. What may be sent, and what never is, is in
 * error-scrubbing.ts.
 */

/** Errors logged that are someone else's doing: scanners probing for files */
const IGNORED = [/Malicious Path/];

/**
 * Starts reporting, if SENTRY_DSN is set: what Strapi logs as an error (an
 * unexpected error in a request, or our own code's failures), and what
 * crashes the process.
 */
export function startErrorReporting(strapi: Core.Strapi) {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    // Nothing about the request or the user is collected, cleaned or not.
    // Errors only: with no tracing option at all, nothing is traced.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    // A promise nobody catches still stops the process, as it does without
    // reporting, and it's started again from where nothing is half done.
    integrations: [Sentry.onUnhandledRejectionIntegration({ mode: "strict" })],
    ignoreErrors: IGNORED,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  });

  // A stream winston writes every entry to; it only needs a log() too
  const reporter = Object.assign(
    new Writable({
      objectMode: true,
      write(info: unknown, _encoding, done) {
        if (isRecord(info) && Reflect.get(info, LEVEL) === "error") {
          report(info);
        }
        done();
      },
    }),
    { log: (_info: unknown, next: () => void) => next() },
  );
  strapi.log.add(reporter);
}

/** An entry's level, as winston keeps it: the one shown is coloured */
const LEVEL = Symbol.for("level");

/**
 * A logged error, as an error with its stack. Strapi's logger writes one as
 * its message, then its stack ("TypeError: what happened", then the frames),
 * in one text; the message's first line says what failed.
 */
export function loggedError(text: string) {
  const lines = text.split("\n");
  const firstFrame = lines.findIndex((line) => /^\s+at /.test(line));
  if (firstFrame === -1) return null;
  const headerAt = lines
    .slice(0, firstFrame)
    .findIndex((line) => /^[\w$.]*(Error|Exception)(: |$)/.test(line));
  const header = headerAt === -1 ? "" : (lines[headerAt] ?? "");
  const name = /^[\w$.]*(?:Error|Exception)/.exec(header)?.[0] ?? "Error";
  // Logged as only its stack: the message is the header's
  const message =
    headerAt === 0
      ? header.slice(name.length).replace(/^: /, "")
      : (lines[0] ?? "");
  const error = new Error(message);
  error.name = name;
  error.stack = [`${name}: ${message}`, ...lines.slice(firstFrame)].join("\n");
  return error;
}

function report(info: Record<string, unknown>) {
  // Winston keeps an error logged without a message, or something thrown
  // that isn't an error, as the entry's message
  const logged = info.message;
  if (logged instanceof Error) {
    Sentry.captureException(logged);
    return;
  }
  const text =
    typeof logged === "string" && logged
      ? logged
      : typeof info.stack === "string"
        ? info.stack
        : "An error was logged without a message";
  if (IGNORED.some((pattern) => pattern.test(text))) return;
  const error = loggedError(text);
  if (error) Sentry.captureException(error);
  else Sentry.captureMessage(text, "error");
}

/** Sends what's still waiting, before the process stops */
export function flushErrorReports() {
  return Sentry.flush(2000);
}
