import type { GiftWrapper } from "./gift";
import { RIBBON, RIBBON_ACROSS_TOP } from "./gift-bow";

/*
 * A wrapping paper's pattern, as shapes: what the site's box draws, and the
 * email's picture of it (utils/gift-box-image), alike. A paper names its
 * shapes by characters (see the backend's utils/gift-wrappers), but they're
 * never drawn as text, which each device would draw its own way.
 */

/** A row of the pattern, and a cell of it, in pixels */
export const ROW = 24;
const CELL = 14;
/** The box's rows: above the ribbon across, and in all */
export const ROWS_ABOVE_RIBBON = 4;
export const ROWS = 10;
/** Where the bow's picture starts: the ribbon across is its own way down. */
export const BOW_TOP = ROWS_ABOVE_RIBBON * ROW - RIBBON_ACROSS_TOP;

/** A shape of the pattern: its outline, filled or drawn as a line. */
export interface PatternShape {
  d: string;
  ink: string;
  line: boolean;
}

/** A colour as the backend gives it, or none: "#rrggbb" and the like only. */
export const colour = (value: string | undefined) =>
  value && /^#[0-9a-f]{3,8}$/i.test(value) ? value : null;

/** A point, (dx, dy) from (x, y), as a path has it */
const at = (x: number, y: number) => (dx: number, dy: number) =>
  `${x + dx},${y + dy}`;

/**
 * A character's shape, centred on (x, y), about as big as the character is
 * at the box's size: one this doesn't know is a dot.
 */
function outline(
  character: string,
  x: number,
  y: number,
): { d: string; line: boolean } {
  const p = at(x, y);
  switch (character) {
    case "■":
      return { d: `M${p(-4, -4)}H${x + 4}V${y + 4}H${x - 4}Z`, line: false };
    case "◆":
      return {
        d: `M${p(0, -5.5)}L${p(5.5, 0)}L${p(0, 5.5)}L${p(-5.5, 0)}Z`,
        line: false,
      };
    case "▲":
      return { d: `M${p(0, -5.5)}L${p(5.5, 4)}L${p(-5.5, 4)}Z`, line: false };
    case "🌲":
      // Three tiers of branches on a trunk
      return {
        d: [
          `M${p(0, -7)}L${p(3.5, -2.5)}L${p(-3.5, -2.5)}Z`,
          `M${p(0, -4.5)}L${p(5, 1)}L${p(-5, 1)}Z`,
          `M${p(0, -1.5)}L${p(6.5, 4.5)}L${p(-6.5, 4.5)}Z`,
          `M${p(-1.3, 4.5)}H${x + 1.3}V${y + 7}H${x - 1.3}Z`,
        ].join(""),
        line: false,
      };
    case "♡":
    case "♥":
      return {
        d: `M${p(0, 4.5)}C${p(-6.5, 0)} ${p(-6, -5)} ${p(-3, -5)}C${p(-1.4, -5)} ${p(0, -4)} ${p(0, -2.6)}C${p(0, -4)} ${p(1.4, -5)} ${p(3, -5)}C${p(6, -5)} ${p(6.5, 0)} ${p(0, 4.5)}Z`,
        line: character === "♡",
      };
    case "❅":
    case "❄": {
      // Three strokes across, each end with a small fork
      const point = (length: number, angle: number) =>
        `${x + length * Math.cos(angle)},${y + length * Math.sin(angle)}`;
      const arms = [0, 60, 120, 180, 240, 300].map((degrees) => {
        const angle = (degrees * Math.PI) / 180;
        return `M${x},${y}L${point(7, angle)}M${point(6.2, angle + 0.3)}L${point(4.2, angle)}L${point(6.2, angle - 0.3)}`;
      });
      return { d: arms.join(""), line: true };
    }
    default:
      return {
        d: `M${p(-4.5, 0)}A4.5,4.5 0 1,0 ${p(4.5, 0)}A4.5,4.5 0 1,0 ${p(-4.5, 0)}Z`,
        line: false,
      };
  }
}

/**
 * The pattern's shapes on a piece of paper `width` × `height` pixels: a
 * grid centred on its middle, as the box is laid out, cell k of a row from
 * k cells right of the middle having character k of the row, the row
 * repeated. None the ribbon down covers but for a sliver.
 */
export function patternShapes(
  wrapper: GiftWrapper,
  width: number,
  height: number,
): PatternShape[] {
  const middle = width / 2;
  const cells = Math.ceil(middle / CELL);
  if (!wrapper.pattern.length) return [];
  return Array.from({ length: Math.ceil(height / ROW) }, (_, r) => {
    const characters = Array.from(
      wrapper.pattern[r % wrapper.pattern.length] ?? "",
    );
    const n = characters.length;
    return Array.from({ length: n ? cells * 2 : 0 }, (_, i) => {
      const k = i - cells;
      const character = characters[((k % n) + n) % n] ?? " ";
      const x = middle + k * CELL + CELL / 2;
      const ink = colour(wrapper.inks[character]);
      if (
        character === " " ||
        !ink ||
        Math.abs(x - middle) < (RIBBON + CELL) / 2
      ) {
        return [];
      }
      return [{ ...outline(character, x, r * ROW + ROW / 2), ink }];
    }).flat();
  }).flat();
}

/** How a shape is painted: filled, or drawn as a line, as React has it. */
export function shapePaint({ ink, line }: PatternShape) {
  return line
    ? ({
        fill: "none",
        stroke: ink,
        strokeWidth: 1.4,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      } as const)
    : { fill: ink };
}

/** A shape as SVG markup, for a picture drawn from a string. */
export function shapeSvg(shape: PatternShape): string {
  const paint = Object.entries(shapePaint(shape))
    .map(
      ([name, value]) =>
        `${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${value}"`,
    )
    .join(" ");
  return `<path d="${shape.d}" ${paint}/>`;
}
