/**
 * The emails a gift's recipient gets: the gift, on its wrapping paper, and
 * the reminder to choose where it goes. Laid out as every email is (see
 * email-layout), with the wrapped box at the top of the card.
 */
import { emailLayout, emailTextFooter } from "./email-layout";
import type { GiftWrapper } from "./gift-wrappers";
import type { Locale } from "./locale";
import { sanitize } from "./string";

const GREEN = "#047857";
const TEXT = "#334155";
const MUTED = "#64748b";
const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/**
 * The box's measures, in pixels: the ribbons' width, and a row of the
 * paper's pattern.
 */
const RIBBON = 24;
const ROW = 24;
/** Rows of plain paper above the bow and below it. */
const ROWS_ABOVE_BOW = 2;
const ROWS_BELOW_BOW = 2;
/**
 * The bow, in strips a row high, each only as wide as the bow is in that
 * row, so that the pattern runs up to it on either side: the third goes
 * along the ribbon across. Each strip is in three pieces, beside the ribbon
 * down, on it and beside it again, which have the bow alone: the paper and
 * the ribbons under it are the email's own, so that a mail app that
 * recolours the box, as for a dark mode, recolours all of it alike. The
 * site draws them (its /api/gift/bow), and measures them the same
 * (BOW_STRIPS and bowPieces in its utils/gift-bow): change one, change the
 * other.
 */
const BOW_STRIP_WIDTHS = [150, 158, 158, 166, 176, 138];
const RIBBON_STRIP = 2;
/**
 * Which drawing of the bow the pictures are, in their addresses: browsers
 * and mail proxies keep a picture for good, so a new drawing needs new
 * addresses. Raised with the site's (BOW_VERSION in its utils/gift-bow)
 * whenever the drawing changes.
 */
export const BOW_VERSION = 3;
/**
 * The pattern's grid: each character in a cell this wide, so that where it
 * falls is known to the pixel, whatever the font. Enough cells to fill the
 * widest piece of paper.
 */
const CELL = 14;
const CELLS = 26;
/** After a symbol that phones draw as an emoji, asks for the plain one. */
const TEXT_STYLE = "\uFE0E";

/** A blank of so many pixels, between the pattern's characters. */
const blank = (width: number) =>
  width > 0
    ? `<span style="display: inline-block; width: ${width}px;"></span>`
    : "";

/**
 * One row of the pattern in a piece of paper, `inset` pixels from the box's
 * middle. The whole pattern is one grid, centred on the middle: cell k of a
 * row is from k cells right of the middle (left of it when k is negative),
 * and has character k of the row, the row repeated. A piece on the right
 * fills it outwards from its inner edge; one on the left does the same
 * right to left (dir="rtl"), so that its inner edge, not its outer, is
 * where the row is placed. So the pattern goes on behind the ribbons and
 * the bow, as if it were one sheet.
 */
function patternRow(
  wrapper: GiftWrapper,
  row: string,
  side: "left" | "right",
  inset: number,
): string {
  const characters = Array.from(row);
  const at = (k: number) =>
    characters[
      ((k % characters.length) + characters.length) % characters.length
    ] ?? " ";
  // The first whole cell from the inner edge, and the gap to it
  const first =
    side === "right" ? Math.ceil(inset / CELL) : Math.floor(-inset / CELL) - 1;
  const gap =
    side === "right" ? first * CELL - inset : -inset - (first + 1) * CELL;
  let html = blank(gap);
  let blanks = 0;
  for (let i = 0; i < CELLS; i++) {
    const character = at(side === "right" ? first + i : first - i);
    if (character === " ") {
      blanks++;
      continue;
    }
    html += blank(blanks * CELL);
    blanks = 0;
    html += `<span style="display: inline-block; width: ${CELL}px; text-align: center; color: ${wrapper.inks[character] ?? wrapper.paper};">${sanitize(character)}${TEXT_STYLE}</span>`;
  }
  return html;
}

/**
 * A piece of the paper, `rows` rows high from row `first` of the box,
 * `inset` pixels from its middle: see patternRow. The rows are counted
 * through the ribbon across, which has one under it.
 */
function paper(
  wrapper: GiftWrapper,
  side: "left" | "right",
  first: number,
  rows: number,
  inset: number,
): string {
  const height = rows * ROW;
  const lines = wrapper.pattern.length
    ? Array.from({ length: rows }, (_, i) => {
        const row = wrapper.pattern[(first + i) % wrapper.pattern.length] ?? "";
        return `<div dir="${side === "left" ? "rtl" : "ltr"}" style="height: ${ROW}px; line-height: ${ROW}px; white-space: nowrap; overflow: hidden;">${patternRow(wrapper, row, side, inset)}</div>`;
      }).join("")
    : "";
  return `<td bgcolor="${wrapper.paper}" style="background: ${wrapper.paper}; padding: 0; vertical-align: top;"><div style="height: ${height}px; overflow: hidden; font-family: Arial, Helvetica, sans-serif; font-size: 15px;">${lines}</div></td>`;
}

const cell = (color: string, width: number | null, height: number) =>
  `<td${width ? ` width="${width}"` : ""} bgcolor="${color}" style="background: ${color};${width ? ` width: ${width}px;` : ""} height: ${height}px; font-size: 0; line-height: 0;">&nbsp;</td>`;

const table = (rows: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout: fixed;">${rows}</table>`;

/**
 * The wrapped box, seen from above: the paper, a ribbon down it and one
 * across, and the bow where they cross, in strips of pictures with the
 * pattern up to them (BOW_STRIP_WIDTHS). The pattern is one grid through
 * all of it (patternRow); the ribbon across is a strip of its own. Without
 * pictures, the paper and the ribbons show where the bow is.
 */
export function giftBox(wrapper: GiftWrapper, bowUrl: string): string {
  const { ribbon } = wrapper;
  const edge = (first: number, rows: number) =>
    table(
      `<tr>${paper(wrapper, "left", first, rows, RIBBON / 2)}${cell(ribbon, RIBBON, rows * ROW)}${paper(wrapper, "right", first, rows, RIBBON / 2)}</tr>`,
    );
  const strips = BOW_STRIP_WIDTHS.map((width, i) => {
    const row = ROWS_ABOVE_BOW + i;
    const side = (s: "left" | "right") =>
      i === RIBBON_STRIP
        ? cell(ribbon, null, RIBBON)
        : paper(wrapper, s, row, 1, width / 2);
    // The pieces, over the paper beside the ribbon down, or the ribbon
    // across, and the ribbon down
    const under = i === RIBBON_STRIP ? ribbon : wrapper.paper;
    const piece = (part: number, pieceWidth: number, colour: string) =>
      `<td width="${pieceWidth}" bgcolor="${colour}" style="background: ${colour}; width: ${pieceWidth}px; padding: 0; line-height: 0;"><img src="${sanitize(`${bowUrl}/${i}/${part}`)}" width="${pieceWidth}" height="${ROW}" alt="" style="display: block; border: 0; width: ${pieceWidth}px; height: ${ROW}px;"></td>`;
    const beside = (width - RIBBON) / 2;
    return table(
      `<tr>${side("left")}${piece(0, beside, under)}${piece(1, RIBBON, ribbon)}${piece(2, beside, under)}${side("right")}</tr>`,
    );
  });
  return [
    edge(0, ROWS_ABOVE_BOW),
    ...strips,
    edge(ROWS_ABOVE_BOW + BOW_STRIP_WIDTHS.length, ROWS_BELOW_BOW),
  ].join("\n");
}

/** Plain text as HTML: escaped, its lines kept. */
function textHtml(text: string): string {
  return sanitize(text).split("\n").join("<br>");
}

export interface GiftEmailContent {
  locale: Locale;
  wrapper: GiftWrapper;
  /** Where the bow's pictures are, in the wrapper's ribbon colour: each
   * strip of it at <bowUrl>/<strip> */
  bowUrl: string;
  logo: { url: string; alt: string } | null;
  footer: string | null;
  heading: string;
  /** Paragraphs of plain text */
  paragraphs: string[];
  /** The donor's message, and who it's from */
  message: { text: string; from: string } | null;
  /** Where the donation goes, under its title */
  summary: { title: string; lines: { name: string; amount: string }[] } | null;
  button: { text: string; url: string } | null;
  /** A line about the platform, last */
  about: string | null;
}

/** A gift's email, as HTML and as plain text. */
export function giftEmail(content: GiftEmailContent): {
  html: string;
  text: string;
} {
  const { heading, paragraphs, message, summary, button, about } = content;
  const body = [
    `<h1 style="margin: 0 0 16px; font-size: 26px; line-height: 1.25; color: ${GREEN};">${sanitize(heading)}</h1>`,
    ...paragraphs.map(
      (paragraph) => `<p style="margin: 0 0 16px;">${textHtml(paragraph)}</p>`,
    ),
    message
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 8px 0 24px;"><tr><td style="padding: 16px 28px 24px; background: #f8fafc; border-radius: 16px; font-size: 18px; line-height: 1.6; color: ${TEXT};"><div style="font-family: Georgia, 'Times New Roman', serif; font-size: 56px; line-height: 56px; height: 40px; color: #cbd5e1;">&ldquo;</div>${textHtml(message.text)}<div style="margin-top: 12px; font-size: 15px; color: ${MUTED};">${sanitize(message.from)}</div></td></tr></table>`
      : "",
    summary && summary.lines.length > 0
      ? `<p style="margin: 0 0 8px; font-weight: 600; color: ${TEXT};">${sanitize(summary.title)}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 24px;">${summary.lines
          .map(({ name, amount }, i, lines) => {
            // A line between rows, none under the last
            const border =
              i < lines.length - 1 ? " border-bottom: 1px solid #e2e8f0;" : "";
            return `<tr><td style="padding: 8px 0;${border}">${sanitize(name)}</td><td align="right" style="padding: 8px 0 8px 16px;${border} white-space: nowrap; font-weight: 600; color: ${GREEN};">${sanitize(amount)}</td></tr>`;
          })
          .join("")}</table>`
      : "",
    button
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin: 8px auto 24px;"><tr><td bgcolor="${GREEN}" style="background: ${GREEN}; border-radius: 8px;"><a href="${sanitize(button.url)}" style="display: inline-block; padding: 14px 32px; font-family: ${FONT}; font-size: 17px; font-weight: 600; color: #ffffff; text-decoration: none; border-radius: 8px;">${sanitize(button.text)}</a></td></tr></table>`
      : "",
    about
      ? `<p style="margin: 16px 0 0; font-size: 14px; color: ${MUTED};">${textHtml(about)}</p>`
      : "",
  ].join("\n");

  const html = emailLayout({
    body,
    locale: content.locale,
    logo: content.logo,
    footer: content.footer,
    preferences: null,
    cardTop: giftBox(content.wrapper, content.bowUrl),
    // The heading and the first paragraph, not the paper's pattern
    preview: [heading, ...paragraphs.slice(0, 1)].join(" "),
  });

  const text = [
    heading,
    ...paragraphs,
    ...(message ? [`"${message.text}"\n${message.from}`] : []),
    ...(summary && summary.lines.length > 0
      ? [
          `${summary.title}\n${summary.lines.map(({ name, amount }) => `${name}: ${amount}`).join("\n")}`,
        ]
      : []),
    ...(button ? [`${button.text}: ${button.url}`] : []),
    ...(about ? [about] : []),
  ].join("\n\n");

  return {
    html,
    text: text + emailTextFooter({ footer: content.footer, preferences: null }),
  };
}
