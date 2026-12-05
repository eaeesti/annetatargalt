/*
 * The bow on a gift's wrapped box: a drawing in the ribbon's colour, a
 * shade darker, with the crossing ribbons it sits on. The page shows it as
 * it is; emails, which don't show SVG, get it as PNG strips
 * (/api/gift/bow/<colour>/<strip>).
 *
 * Its measures are the backend's (utils/gift-email.ts), where the email
 * lays the box out around it: change one, change the other.
 */

/** The picture's size, in pixels */
export const BOW_WIDTH = 168;
export const BOW_HEIGHT = 144;
/** The ribbons' width, and where the one across runs, from the top */
export const RIBBON = 24;
export const RIBBON_ACROSS_TOP = 48;

/**
 * The strips an email shows the bow in, one row of the paper's pattern high
 * each, and only as wide as the bow is in that row: the pattern, which is
 * text, runs up to it on either side. Measured from the drawing; the top
 * row of the picture has only the ribbon in it, which the email draws.
 */
export const BOW_STRIPS = [
  { top: 24, width: 152 },
  { top: 48, width: 152 },
  { top: 72, width: 120 },
  { top: 96, width: 58 },
  { top: 120, width: 78 },
];
export const BOW_STRIP_HEIGHT = 24;

/** A colour mixed with another, `amount` of the way: "#rrggbb" both. */
function mix(colour: string, other: string, amount: number): string {
  const channels = (hex: string) =>
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [a, b] = [channels(colour), channels(other)];
  return `#${a
    .map((value, i) =>
      Math.round(value + ((b[i] ?? value) - value) * amount)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** One side's loop and tail, drawn on the left, mirrored for the right. */
function side(main: string, tail: string, shade: string, light: string) {
  return [
    `<path d="M80 66 C74 86 62 108 46 140 L56 134 L62 143 C76 114 86 90 92 68 Z" fill="${tail}"/>`,
    `<path d="M84 60 C64 20 14 12 10 46 C6 82 62 84 84 60 Z" fill="${main}"/>`,
    `<path d="M84 60 C70 42 38 32 26 44 C40 52 66 58 84 60 Z" fill="${shade}"/>`,
    `<path d="M22 38 C32 29 48 28 60 34" stroke="${light}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`,
  ].join("");
}

/**
 * The bow's picture as SVG, for a ribbon of this colour ("#rrggbb"): all of
 * it, or one of its strips (BOW_STRIPS).
 */
export function bowSvg(
  ribbon: string,
  strip?: { top: number; width: number },
): string {
  const main = mix(ribbon, "#000000", 0.12);
  const tail = mix(ribbon, "#000000", 0.2);
  const shade = mix(ribbon, "#000000", 0.38);
  const light = mix(ribbon, "#ffffff", 0.3);
  const loopAndTail = side(main, tail, shade, light);
  return [
    strip
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="${strip.width}" height="${BOW_STRIP_HEIGHT}" viewBox="${(BOW_WIDTH - strip.width) / 2} ${strip.top} ${strip.width} ${BOW_STRIP_HEIGHT}">`
      : `<svg xmlns="http://www.w3.org/2000/svg" width="${BOW_WIDTH}" height="${BOW_HEIGHT}" viewBox="0 0 ${BOW_WIDTH} ${BOW_HEIGHT}">`,
    // The ribbons it sits on, which go on into the box's own
    `<rect x="${(BOW_WIDTH - RIBBON) / 2}" y="0" width="${RIBBON}" height="${BOW_HEIGHT}" fill="${ribbon}"/>`,
    `<rect x="0" y="${RIBBON_ACROSS_TOP}" width="${BOW_WIDTH}" height="${RIBBON}" fill="${ribbon}"/>`,
    loopAndTail,
    `<g transform="translate(${BOW_WIDTH} 0) scale(-1 1)">${loopAndTail}</g>`,
    `<rect x="72" y="48" width="24" height="24" rx="8" fill="${main}" stroke="${shade}" stroke-width="2.5"/>`,
    "</svg>",
  ].join("");
}

/** The same, as an address an <img> can show. */
export function bowDataUrl(
  ribbon: string,
  strip?: { top: number; width: number },
): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(bowSvg(ribbon, strip))}`;
}
