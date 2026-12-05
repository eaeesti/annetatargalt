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

/**
 * Format a string with variables in it.
 * @example
 * format("Hello <%= name %>", { name: "World" }); // "Hello World"
 */
export function format(string: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    // Every occurrence, and the value inserted as is: replace() with a string
    // only replaced the first one, and would expand "$&" and the like inside
    // a donor's name.
    (previous, [key, value]) =>
      previous.split("<%= " + key + " %>").join(value),
    string,
  );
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
