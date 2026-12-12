import { Writable } from "node:stream";
import * as Sentry from "@sentry/node";
import type { Core } from "@strapi/strapi";
import { isRecord } from "./narrow";

/*
 * Errors go to Bugsink (or any Sentry-compatible service) when SENTRY_DSN is
 * set, and nowhere without it. What's sent is scrubbed first: no request
 * bodies, cookies or headers, no query strings (the thank-you page's order
 * token names the donor and their IBAN), and no addresses, ID codes, IBANs
 * or tokens in any text. The site's and the admin panel's copies of this
 * scrubbing (utils/error-reporting.ts in each) do the same.
 */

/** What may name or identify a donor, and what it becomes */
const REDACTIONS: Array<[RegExp, string]> = [
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]"],
  [/[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]"],
  [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g, "[iban]"],
  [/\b[1-6]\d{10}\b/g, "[id code]"],
  // A query string or fragment, wherever an address is written out
  [/[?#][\w.~%-]+=[^\s"'<>]*/g, ""],
];

export function redact(text: string) {
  return REDACTIONS.reduce(
    (scrubbed, [pattern, replacement]) =>
      scrubbed.replace(pattern, replacement),
    text,
  );
}

/** Every string in it, at any depth, redacted where it is */
function redactAll(node: unknown, seen = new WeakSet<object>()) {
  if (typeof node !== "object" || node === null || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    node.forEach((value, i) => {
      if (typeof value === "string") node[i] = redact(value);
      else redactAll(value, seen);
    });
  } else if (isRecord(node)) {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === "string") node[key] = redact(value);
      else redactAll(value, seen);
    }
  }
}

/** An event as it may leave the server */
export function scrubEvent<E extends Sentry.ErrorEvent>(event: E) {
  if (event.request) {
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.data;
    delete event.request.query_string;
  }
  delete event.user;
  redactAll(event);
  return event;
}

export function scrubBreadcrumb(breadcrumb: Sentry.Breadcrumb) {
  redactAll(breadcrumb);
  return breadcrumb;
}

/** What the SDK would otherwise collect, all of which may name a donor */
export const NO_DATA_COLLECTED = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
} satisfies Sentry.NodeOptions["dataCollection"];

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
    // Nothing about the request or the user is collected, scrubbed or not
    dataCollection: NO_DATA_COLLECTED,
    // Errors only: no timings of requests
    tracesSampleRate: 0,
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
          report(typeof info.message === "string" ? info.message : "");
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
 * A logged error, as an error with its stack: Strapi's logger writes one as
 * its message, then its stack, in one text.
 */
export function loggedError(text: string) {
  const stackAt = text.search(/\n\s+at /);
  if (stackAt === -1) return null;
  const head = text.slice(0, stackAt);
  // The stack's own first line, "TypeError: what happened"
  const header = head.slice(head.lastIndexOf("\n") + 1);
  const named = /^(\w*Error): (.*)$/.exec(header);
  const error = new Error(named?.[2] ?? header);
  error.name = named?.[1] ?? "Error";
  error.stack = header + text.slice(stackAt);
  return error;
}

function report(text: string) {
  if (IGNORED.some((pattern) => pattern.test(text))) return;
  const error = loggedError(text);
  if (error) Sentry.captureException(error);
  else Sentry.captureMessage(text, "error");
}

/** Sends what's still waiting, before the process stops */
export function flushErrorReports() {
  return Sentry.flush(2000);
}
