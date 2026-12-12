/*
 * What may leave the apps in an error report (utils/error-reporting.ts in
 * each). The same file, byte for byte, in the backend
 * (src/utils/error-scrubbing.ts), the site (src/utils/error-scrubbing.ts) and
 * the admin panel (lib/error-scrubbing.ts): the backend's tests check that
 * they are, and test it.
 *
 * Only chosen fields keep any text, and of each only its first line, without
 * the values a failed query lists after "params:": an error's message holds
 * whatever it was given, a donor's name included, and no pattern can tell a
 * name. Addresses, ID codes, IBANs, tokens and query strings are taken out of
 * that line too. Request bodies, cookies, headers, the user, extra data and
 * logged lines (console breadcrumbs) aren't sent at all. Stack frames are
 * left as they are: they hold the code, not the data.
 */

interface ScrubbableBreadcrumb {
  category?: string;
  message?: string;
  data?: { [key: string]: unknown };
}

interface ScrubbableEvent {
  message?: string;
  logentry?: { message?: string; params?: unknown[] };
  exception?: { values?: Array<{ type?: string; value?: string }> };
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

/** What may name or identify a donor, and what it becomes */
const REDACTIONS: Array<[RegExp, string]> = [
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]"],
  [
    /[\p{L}\p{N}._%+-]+(?:@|%40)[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu,
    "[email]",
  ],
  [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/gi, "[iban]"],
  [/\b[1-6]\d{10}\b/g, "[id code]"],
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

/** A message as it may be sent: its first line, redacted */
export function safeText(text: string) {
  const firstLine = text.split("\n", 1)[0] ?? "";
  return redact(firstLine.split(/\bparams:/)[0] ?? "").trim();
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
 * It's grouped by what it says without its numbers, so that one failure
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
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = safeText(exception.value);
  }
  for (const breadcrumb of event.breadcrumbs ?? []) {
    if (breadcrumb.message) breadcrumb.message = safeText(breadcrumb.message);
    if (breadcrumb.data) breadcrumb.data = safeData(breadcrumb.data);
  }

  const values = event.exception?.values ?? [];
  const exception = values[values.length - 1];
  const said = exception
    ? `${exception.type ?? ""}: ${exception.value ?? ""}`
    : (event.message ?? event.logentry?.message ?? "");
  event.fingerprint ??= [said.replace(/\d+/g, "<n>")];
  return event;
}
