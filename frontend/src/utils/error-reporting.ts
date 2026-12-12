import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";
import { isRecord } from "./object";

/*
 * Errors go to Bugsink (or any Sentry-compatible service) when
 * NEXT_PUBLIC_SENTRY_DSN is set at build time, and nowhere without it: from
 * the server (instrumentation.ts) and from visitors' browsers
 * (instrumentation-client.ts). What's sent is scrubbed first: no request
 * bodies, cookies or headers, no query strings (the thank-you page's order
 * token names the donor and their IBAN), and no addresses, ID codes, IBANs
 * or tokens in any text. The backend's copy of this scrubbing
 * (src/utils/error-reporting.ts there) does the same.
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

/** An event as it may leave the server or the browser */
export function scrubEvent<E extends ErrorEvent>(event: E) {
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

export function scrubBreadcrumb(breadcrumb: Breadcrumb) {
  redactAll(breadcrumb);
  return breadcrumb;
}

/**
 * The options both sides start with. Nothing about the request or the user
 * is collected, scrubbed or not; errors only, with no timings or replays.
 */
export function errorReportingOptions(dsn: string) {
  return {
    dsn,
    environment: process.env.NODE_ENV,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    tracesSampleRate: 0,
    ignoreErrors: [
      // Bots posting made-up server actions
      /Server Reference ID did not match/,
      // Browser extensions, and pages left before a request finished
      /^ResizeObserver loop/,
      /Load failed|Failed to fetch|NetworkError when attempting to fetch/,
    ],
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}
