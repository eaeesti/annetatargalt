/*
 * What may leave the apps in an error report (utils/error-reporting.ts in
 * each). The same file, byte for byte, in the backend
 * (src/utils/error-scrubbing.ts), the site (src/utils/error-scrubbing.ts) and
 * the admin panel (lib/error-scrubbing.ts): the backend's tests check that
 * they are, and test it.
 *
 * The SDK collects nothing about the request or the user (NOTHING_COLLECTED).
 * Of what it does send, only chosen fields keep any text, and of each only
 * its first line, without the values a failed query lists after "params:":
 * an error's message holds whatever it was given, a donor's name included,
 * and no pattern can tell a name. Addresses, ID codes, IBANs, tokens and
 * query strings are taken out of that line too. Request bodies, cookies,
 * headers, the user, extra data and logged lines (console breadcrumbs) aren't
 * sent at all. Stack frames keep their code, but not the query string of the
 * page they ran on (a browser names inline scripts by the page's address).
 */

interface ScrubbableBreadcrumb {
  category?: string;
  message?: string;
  data?: { [key: string]: unknown };
}

interface ScrubbableFrame {
  filename?: string;
  abs_path?: string;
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

/**
 * The SDK's options for what it collects: none of what it otherwise would
 * (users, cookies, headers, bodies, query strings), cleaned or not.
 */
const NOTHING_COLLECTED = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
};

/** What may name or identify a donor, and what it becomes */
const REDACTIONS: Array<[RegExp, string]> = [
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]"],
  [
    /[\p{L}\p{N}._%+'!#$&*^`{|}~-]+(?:@|%40)[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu,
    "[email]",
  ],
  // As banks write them, in groups of four, or run together in any case
  [/\b[A-Z]{2}\d{2}(?: [A-Z0-9]{4}){2,7}(?: [A-Z0-9]{1,4})?\b/g, "[iban]"],
  [/\b[a-z]{2}\d{2}(?=[a-z0-9]*\d{6})[a-z0-9]{11,30}\b/gi, "[iban]"],
  [/(?<!\d)[1-6]\d{10}(?!\d)/g, "[id code]"],
  // A query string with a value, and all that follows it: a value can have
  // spaces in it
  [/[?#][^\s=?#"'<>]*=.*/g, ""],
  // An address's query string or fragment
  [/((?:https?:\/\/|\/)[^\s?#"'<>]*)[?#][^\s"'<>]*/g, "$1"],
];

export function redact(text: string) {
  return REDACTIONS.reduce(
    (scrubbed, [pattern, replacement]) =>
      scrubbed.replace(pattern, replacement),
    text,
  );
}

/**
 * A message as it may be sent: its first line with anything on it, without
 * the values a query lists after "params:" or writes in quotes (SQL's
 * literals), redacted.
 */
export function safeText(text: string) {
  const firstLine = text.split("\n").find((line) => line.trim()) ?? "";
  // A literal follows "(", "," or "=", as in "values ('…', '…')"; an
  // apostrophe in a word doesn't
  const withoutValues = (firstLine.split(/\bparams:/)[0] ?? "").replace(
    /(?<=[(,=]\s*)'(?:[^']|'')*'/g,
    "'…'",
  );
  return redact(withoutValues).trim();
}

/** An address without its query string or fragment */
const withoutQuery = (url: string) => url.split(/[?#]/, 1)[0] ?? "";

/** A breadcrumb's data as it may be sent: a request's method, status and address */
function safeData(data: { [key: string]: unknown }) {
  return {
    ...(typeof data.method === "string" && { method: data.method }),
    ...(typeof data.status_code === "number" && {
      status_code: data.status_code,
    }),
    ...(typeof data.url === "string" && { url: withoutQuery(data.url) }),
    ...(typeof data.from === "string" && { from: withoutQuery(data.from) }),
    ...(typeof data.to === "string" && { to: withoutQuery(data.to) }),
  };
}

/**
 * A breadcrumb as it may be sent, as a new one: the SDK hands the logged
 * values themselves to the console afterwards, so they're left alone. None
 * for a logged line.
 */
export function scrubBreadcrumb<B extends ScrubbableBreadcrumb>(breadcrumb: B) {
  if (breadcrumb.category === "console") return null;
  return {
    ...breadcrumb,
    message: breadcrumb.message && safeText(breadcrumb.message),
    data: breadcrumb.data && safeData(breadcrumb.data),
  };
}

/**
 * An event as it may be sent, changed where it is: the SDK made it for this.
 * One with a stack is grouped by the SDK's own rules; a message, which has
 * none, by what it says without its numbers and ids, so that one failure
 * repeated for many donations is one issue, not one each.
 */
export function scrubEvent<E extends ScrubbableEvent>(event: E) {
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
  if (event.message) event.message = safeText(event.message);
  if (event.logentry) {
    delete event.logentry.params;
    if (event.logentry.message) {
      event.logentry.message = safeText(event.logentry.message);
    }
  }
  const exceptions = event.exception?.values ?? [];
  for (const exception of exceptions) {
    if (exception.value) exception.value = safeText(exception.value);
    for (const frame of exception.stacktrace?.frames ?? []) {
      if (frame.filename) frame.filename = withoutQuery(frame.filename);
      if (frame.abs_path) frame.abs_path = withoutQuery(frame.abs_path);
    }
  }
  // Breadcrumbs added past beforeBreadcrumb too, logged lines included
  const breadcrumbs = event.breadcrumbs ?? [];
  for (let i = breadcrumbs.length - 1; i >= 0; i--) {
    const breadcrumb = breadcrumbs[i];
    if (!breadcrumb || breadcrumb.category === "console") {
      breadcrumbs.splice(i, 1);
      continue;
    }
    if (breadcrumb.message) breadcrumb.message = safeText(breadcrumb.message);
    if (breadcrumb.data) breadcrumb.data = safeData(breadcrumb.data);
  }

  if (exceptions.length === 0) {
    const said = event.message ?? event.logentry?.message ?? "";
    event.fingerprint ??= [
      said.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{12,}|\d+/gi, "<id>"),
    ];
  }
  return event;
}

/**
 * What each app's SDK starts with, besides its DSN: nothing collected,
 * everything sent cleaned as above, and no tracing headers on the requests
 * the apps make (to the payment provider, Google, the backend).
 */
export const SCRUBBING_OPTIONS = {
  dataCollection: NOTHING_COLLECTED,
  tracePropagationTargets: [],
  beforeSend: scrubEvent,
  beforeBreadcrumb: scrubBreadcrumb,
};
