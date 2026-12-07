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
 * The wrapped box's picture, in pixels: as wide as the card, and ten rows
 * of the paper's pattern high. The site draws it (its /api/gift/box) to
 * the same measures (BOX_WIDTH and BOX_HEIGHT in its utils/gift-box-image).
 */
const BOX_WIDTH = 600;
const BOX_HEIGHT = 240;
/**
 * Which drawing of the box the pictures are, in their addresses: browsers
 * and mail proxies keep a picture for good, so a new drawing needs new
 * addresses. Raised with the site's (BOX_VERSION in its
 * utils/gift-box-image) whenever the drawing changes.
 */
export const BOX_VERSION = 1;

/**
 * The wrapped box, seen from above: the paper, the ribbons and the bow,
 * all in one picture the site draws, which every mail app shows alike, in
 * a dark mode too. Without pictures, the paper's colour shows where it is.
 */
export function giftBox(wrapper: GiftWrapper, boxUrl: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${wrapper.paper}" style="background: ${wrapper.paper}; border-radius: 12px 12px 0 0; padding: 0; line-height: 0;"><img src="${sanitize(boxUrl)}" width="${BOX_WIDTH}" height="${BOX_HEIGHT}" alt="" style="display: block; border: 0; width: 100%; max-width: ${BOX_WIDTH}px; height: auto; border-radius: 12px 12px 0 0;"></td></tr></table>`;
}

/** Plain text as HTML: escaped, its lines kept. */
function textHtml(text: string): string {
  return sanitize(text).split("\n").join("<br>");
}

export interface GiftEmailContent {
  locale: Locale;
  wrapper: GiftWrapper;
  /** Where the wrapped box's picture is (see giftBox) */
  boxUrl: string;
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
    cardTop: giftBox(content.wrapper, content.boxUrl),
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
