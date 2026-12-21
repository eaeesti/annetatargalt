/**
 * Construct a URL with query parameters.
 * Spaces are converted to %20.
 */
export function urlWithParams(
  url: string,
  params: Record<string, string | number>,
): string {
  const paramsString = Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");
  return `${url}?${paramsString}`;
}

/** A <%= name %> field, with or without the spaces. */
const FIELD = /<%=\s*(\w+)\s*%>/g;

/**
 * A text with its <%= name %> fields filled in from `values`, each value as
 * it is, nothing for null or undefined, and a field `values` doesn't have
 * left as written. Nothing else in the text does anything. The texts come
 * from the CMS, and lodash's template (Strapi's sendTemplatedEmail) would
 * also run <% %> and <%- %> in them as JavaScript, on the server, for
 * whoever can edit them.
 * @example
 * format("Hello <%= name %>", { name: "World" }); // "Hello World"
 */
export function format(
  string: string,
  values: Record<string, unknown>,
): string {
  // A map, so "<%= toString %>" isn't taken for a value.
  const known = new Map(Object.entries(values));
  // One pass, so a value is never filled in itself, and a function rather
  // than a string to insert, which would expand "$&" and the like inside a
  // donor's name.
  return string.replace(FIELD, (field, name: string) => {
    if (!known.has(name)) return field;
    const value = known.get(name);
    return value === null || value === undefined ? "" : String(value);
  });
}

/**
 * Convert plain text into HTML paragraphs.
 */
export function textIntoParagraphs(text: string | null | undefined): string {
  if (!text) return "";
  const lines = text.split("\n");
  return lines.map((line) => `<p>${line}</p>`).join("\n");
}

/**
 * Sanitize HTML string to prevent XSS attacks.
 */
export function sanitize(string: string): string {
  return string
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * A text without the email addresses in it, as a mail server's answer that
 * repeats the one it refused: kept, or logged, no longer than its address.
 */
export function withoutEmailAddresses(text: string): string {
  return text.replace(/[^\s<>()[\]"',;:]+@[^\s<>()[\]"',;:]+/g, "<address>");
}
