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
 * method, status and address. Without its message, the error service would
 * group every error of a type together, so an event is grouped by its type
 * and where in our code it happened.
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
      stacktrace?: { frames?: ScrubbableFrame[] };
    }>;
  };
  request?: {
    url?: string;
    cookies?: unknown;
    headers?: unknown;
    data?: unknown;
    query_string?: unknown;
    env?: unknown;
  };
  transaction?: string;
  user?: unknown;
  extra?: unknown;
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

/**
 * Where in our code an event happened: the innermost frame that's ours, past
 * the reporting's own (error-reporting.ts, which logged messages go through),
 * by its file without the build's hash in its name, and its function. Not
 * its line, which every edit above it moves.
 */
function whereFrom(frames: ScrubbableFrame[]) {
  const ours = [...frames]
    .reverse()
    .find(
      (frame) =>
        frame.in_app !== false &&
        !/error-reporting/.test(frame.filename ?? frame.module ?? ""),
    );
  if (!ours) return "outside our code";
  // "page-3xk8ehac.js" and "page-9q2zw1ab.js" are the same file
  const file = (ours.filename ?? ours.module ?? "")
    .replace(/^.*[/\\]/, "")
    .split(/[-_.~]/)
    .filter((part) => !(part.length >= 4 && /\d/.test(part)))
    .join(".");
  return `${file}:${ours.function ?? "?"}`;
}

/** An event made fit to send, where it is: the SDK made it for this */
function scrub(event: ScrubbableEvent) {
  delete event.user;
  delete event.extra;
  const request = event.request;
  if (request) {
    delete request.cookies;
    delete request.headers;
    delete request.data;
    delete request.query_string;
    delete request.env;
    if (request.url) request.url = withoutQuery(request.url);
  }
  if (event.transaction) event.transaction = withoutQuery(event.transaction);
  if (event.message !== undefined) event.message = LOGGED_MESSAGE;
  if (event.logentry) event.logentry = { message: LOGGED_MESSAGE };
  for (const exception of event.exception?.values ?? []) {
    delete exception.value;
    for (const frame of exception.stacktrace?.frames ?? []) {
      if (frame.filename) frame.filename = withoutQuery(frame.filename);
      if (frame.abs_path) frame.abs_path = withoutQuery(frame.abs_path);
    }
  }
  const values = event.exception?.values ?? [];
  const last = values[values.length - 1];
  event.fingerprint = [
    last?.type ?? LOGGED_MESSAGE,
    whereFrom(last?.stacktrace?.frames ?? []),
  ];
  // Breadcrumbs added past beforeBreadcrumb too, logged lines included
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.flatMap(
      (breadcrumb) => scrubBreadcrumb(breadcrumb) ?? [],
    );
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
