/** Text as Markdown that shows it as it is: "mari_liis@x.ee" stays so. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!|~<>]/g, "\\$&");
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
 * Markdown as plain text, for a line that shows only the start of it: links
 * keep their words, images and formatting marks go, and lines run together.
 */
export function plainText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Validate a price string.
 * Approves of "1", "1.23", "1,23", "1.2", "123" etc.
 * Disapproves of "1.", "1,", "1.234", "0.23", "0", "01", "", "hehe" etc.
 */
export function validatePrice(string: string): boolean {
  const priceRegex = new RegExp(/^[1-9](\d+)?([.,]\d{1,2})?$/);
  return priceRegex.test(string);
}

/**
 * Validate an email string.
 */
export function validateEmail(string: string): boolean {
  const emailRegex = new RegExp(
    /^(([^<>()\[\]\\.,;:\s@"]+(.[^<>()\[\]\\.,;:\s@"]+)*)|(".+"))@(([[0-9]{1,3}.[0-9]{1,3}.[0-9]{1,3}.[0-9]{1,3}])|(([a-zA-Z-0-9]+.)+[a-zA-Z]{2,}))$/,
  );
  return emailRegex.test(string);
}

/** A label without the note in brackets at its end, as "(optional)". */
export function withoutNote(label: string | null) {
  return label?.replace(/\s*\([^)]*\)\s*$/, "") ?? null;
}

/**
 * A field's label as a list of what's still missing names it: without its
 * note, and without the question mark of one that asks ("Kellelt?").
 */
export function listedLabel(label: string) {
  return (withoutNote(label) ?? label).replace(/\s*\?$/, "");
}
