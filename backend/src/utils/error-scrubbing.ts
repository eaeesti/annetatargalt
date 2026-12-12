/*
 * What may leave the apps in an error report (utils/error-reporting.ts in
 * each). The same file, byte for byte, in the backend
 * (src/utils/error-scrubbing.ts), the site (src/utils/error-scrubbing.ts) and
 * the admin panel (lib/error-scrubbing.ts): the backend's tests check that
 * they are, and test it.
 *
 * No text anyone wrote or logged: an error's message, or a logged line, can
 * hold whatever it was given, a donor's name included, and no pattern can
 * tell a name. So an error is sent as its type and its stack (the code's
 * files and lines, which say where), and a logged message as one fixed label
 * with the stack of the call that logged it. The SDK collects nothing about
 * the request or the user; addresses lose their query strings and
 * fragments; breadcrumbs keep only what kind they are and a request's
 * method, status and address. Every other field of an event is dropped,
 * whatever puts it there. Without its message, the error service would group
 * every error of a type together, so an event is grouped by its type and
 * where it happened.
 */

interface ScrubbableBreadcrumb {
  category?: string;
  message?: string;
  data?: { [key: string]: unknown };
}

interface ScrubbableFrame {
  filename?: string;
  abs_path?: string;
  module?: string;
  function?: string;
  in_app?: boolean;
}

interface ScrubbableEvent {
  message?: string;
  logentry?: { message?: string; params?: unknown[] };
  exception?: {
    values?: Array<{
      type?: string;
      value?: string;
      mechanism?: object;
      stacktrace?: { frames?: ScrubbableFrame[] };
    }>;
  };
  request?: { url?: string };
  transaction?: string;
  breadcrumbs?: ScrubbableBreadcrumb[];
  fingerprint?: string[];
}

/** What a logged message is sent as, whatever it said */
export const LOGGED_MESSAGE = "An error was logged";

/** An address without its query string or fragment */
export const withoutQuery = (url: string) => url.split(/[?#]/, 1)[0] ?? "";

/**
 * A breadcrumb as it may be sent, as a new one (the SDK hands the logged
 * values themselves to the console afterwards, so they're left alone): what
 * kind it is, and a request's method, status and address. None for a logged
 * line.
 */
export function scrubBreadcrumb<B extends ScrubbableBreadcrumb>(breadcrumb: B) {
  if (breadcrumb.category === "console") return null;
  const data = breadcrumb.data;
  return {
    ...breadcrumb,
    message: undefined,
    data: data && {
      ...(typeof data.method === "string" && { method: data.method }),
      ...(typeof data.status_code === "number" && {
        status_code: data.status_code,
      }),
      ...(typeof data.url === "string" && { url: withoutQuery(data.url) }),
      ...(typeof data.from === "string" && { from: withoutQuery(data.from) }),
      ...(typeof data.to === "string" && { to: withoutQuery(data.to) }),
    },
  };
}

/** Keeps only the named fields of what it's given, and drops the rest */
function keepOnly(node: unknown, keys: readonly string[]) {
  if (typeof node !== "object" || node === null) return;
  for (const key of Object.keys(node)) {
    if (!keys.includes(key)) Reflect.deleteProperty(node, key);
  }
}

/**
 * The fields an event keeps: what identifies it, the error's type and stack,
 * the page or route, the breadcrumbs, and what the error service needs to
 * read the stack with the source maps (debug_meta). Anything else, from the
 * SDK, a library or a later version of either, isn't sent.
 */
const EVENT_FIELDS = [
  "type",
  "event_id",
  "timestamp",
  "platform",
  "level",
  "environment",
  "release",
  "dist",
  "sdk",
  "message",
  "logentry",
  "exception",
  "request",
  "transaction",
  "breadcrumbs",
  "fingerprint",
  "debug_meta",
];
const EXCEPTION_FIELDS = ["type", "stacktrace", "mechanism"];
const MECHANISM_FIELDS = ["type", "handled", "synthetic"];
/** A frame's place, and the lines of code around it: code, not data */
const FRAME_FIELDS = [
  "filename",
  "abs_path",
  "module",
  "function",
  "lineno",
  "colno",
  "in_app",
  "platform",
  "context_line",
  "pre_context",
  "post_context",
];
const BREADCRUMB_FIELDS = ["type", "category", "level", "timestamp", "data"];

/**
 * Numbers and ids, which differ for the same failure: long hex ids, and long
 * runs of letters and digits, as Strapi's document ids are
 */
const withoutIds = (text: string) =>
  text.replace(/[a-z0-9]{20,}|[0-9a-f]{8,}|\d+/gi, "<n>");

/**
 * Where an event happened, to group it by: the innermost frame of our own
 * source, past the reporting's own (error-reporting.ts, which logged
 * messages go through), by its path below src/ and its function; or else,
 * where the frames are a build's (a browser's or a Next server's, whose
 * files are renamed and functions minified with every build), the route or
 * page it happened on. Not by line, which every edit above it moves.
 */
function whereFrom(event: ScrubbableEvent) {
  const values = event.exception?.values ?? [];
  const frames = values[values.length - 1]?.stacktrace?.frames ?? [];
  const ours = [...frames].reverse().find((frame) => {
    const file = (frame.filename ?? frame.module ?? "").replace(/\\/g, "/");
    return (
      frame.in_app !== false &&
      file.includes("/src/") &&
      !/error-reporting/.test(file)
    );
  });
  if (ours) {
    const file = (ours.filename ?? ours.module ?? "")
      .replace(/\\/g, "/")
      .replace(/^.*\/src\//, "");
    return `${file}:${ours.function ?? "?"}`;
  }
  if (event.transaction) return withoutIds(event.transaction);
  if (event.request?.url) {
    return withoutIds(event.request.url.replace(/^\w+:\/\/[^/]*/, ""));
  }
  return "outside a request, in a build's code";
}

/** An event made fit to send, where it is: the SDK made it for this */
function scrub(event: ScrubbableEvent) {
  keepOnly(event, EVENT_FIELDS);
  keepOnly(event.request, ["url"]);
  if (event.request?.url) event.request.url = withoutQuery(event.request.url);
  if (event.transaction) event.transaction = withoutQuery(event.transaction);
  if (event.message !== undefined) event.message = LOGGED_MESSAGE;
  if (event.logentry) event.logentry = { message: LOGGED_MESSAGE };
  for (const exception of event.exception?.values ?? []) {
    keepOnly(exception, EXCEPTION_FIELDS);
    keepOnly(exception.mechanism, MECHANISM_FIELDS);
    keepOnly(exception.stacktrace, ["frames"]);
    for (const frame of exception.stacktrace?.frames ?? []) {
      keepOnly(frame, FRAME_FIELDS);
      if (frame.filename) frame.filename = withoutQuery(frame.filename);
      if (frame.abs_path) frame.abs_path = withoutQuery(frame.abs_path);
    }
  }
  const values = event.exception?.values ?? [];
  event.fingerprint = [
    values[values.length - 1]?.type ?? LOGGED_MESSAGE,
    whereFrom(event),
  ];
  // Breadcrumbs added past beforeBreadcrumb too, logged lines included
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.flatMap((breadcrumb) => {
      const kept = scrubBreadcrumb(breadcrumb);
      keepOnly(kept, BREADCRUMB_FIELDS);
      return kept ?? [];
    });
  }
}

/** An event as it may be sent */
export function scrubEvent<E extends ScrubbableEvent>(event: E) {
  scrub(event);
  return event;
}

/**
 * The SDK's options for what it collects: none of what it otherwise would
 * (users, cookies, headers, bodies, query strings).
 */
const NOTHING_COLLECTED = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
};

/**
 * What each app's SDK starts with, besides its DSN: nothing collected, every
 * event made fit to send as above, a stack on logged messages too (it's all
 * they say), and no tracing headers on the requests the apps make (to the
 * payment provider, Google, the backend).
 */
export const SCRUBBING_OPTIONS = {
  dataCollection: NOTHING_COLLECTED,
  attachStacktrace: true,
  tracePropagationTargets: [],
  beforeSend: scrubEvent,
  beforeBreadcrumb: scrubBreadcrumb,
};
