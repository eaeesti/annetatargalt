import type { CSSProperties } from "react";

/*
 * The bow on a gift's wrapped box, drawn in HTML: plain boxes with rounded
 * corners, borders and turns, all in one colour, a shade darker than the
 * ribbon. Two teardrop loops, open so the ribbon and the paper show
 * through, a knot, and two curving tails with notched ends. The page shows
 * it as it is (Bow.tsx), and emails in their picture of the whole box
 * (utils/gift-box-image). Emails sent before that got it as PNG strips of
 * the same drawing, each in three pieces (bowPieces), of the bow alone
 * (/api/gift/bow/<version>/<colour>/<strip>/<piece>; utils/gift-bow-image),
 * which are still drawn for them.
 *
 * Its measures are the backend's (utils/gift-email.ts), where the email
 * lays the box out around it: change one, change the other.
 */

/**
 * Which drawing of the bow this is, in its pictures' addresses: browsers
 * and mail proxies keep a picture for good, so a new drawing needs new
 * addresses. Raise it, and the backend's (BOW_VERSION in its
 * utils/gift-email), whenever the drawing changes.
 */
export const BOW_VERSION = 3;

/**
 * The drawing emails sent before the strips were cut in three show: whole
 * strips, the ribbons drawn in them. Still drawn for those emails.
 */
export const WHOLE_STRIPS_VERSION = 2;

/** The picture's size, in pixels */
export const BOW_WIDTH = 168;
export const BOW_HEIGHT = 168;
/** The ribbons' width, and where the one across runs, from the top */
export const RIBBON = 24;
export const RIBBON_ACROSS_TOP = 72;

/**
 * The strips an email shows the bow in, one row of the paper's pattern high
 * each, and only as wide as the bow is in that row: the pattern, which is
 * text, runs up to it on either side. Measured from the drawing: a tail's
 * end may reach past the picture's sides, so a strip can be wider than it.
 * The top row of the picture has only the ribbon in it, which the email
 * draws.
 */
export const BOW_STRIPS = [
  { top: 24, width: 150 },
  { top: 48, width: 158 },
  { top: 72, width: 158 },
  { top: 96, width: 166 },
  { top: 120, width: 176 },
  { top: 144, width: 138 },
];
export const BOW_STRIP_HEIGHT = 24;

/** A piece of the bow's picture: where it is in the bow's box, and how wide. */
export interface BowPiece {
  left: number;
  top: number;
  width: number;
}

/**
 * A strip's three pieces, left to right: beside the ribbon down, on it, and
 * beside it again. Each has only the bow, over the paper and the ribbon the
 * email draws itself, so that a mail app that recolours the box, as for a
 * dark mode, recolours all of it alike; only the bow keeps its colour.
 */
export function bowPieces(strip: { top: number; width: number }): BowPiece[] {
  const side = (strip.width - RIBBON) / 2;
  return [
    { left: (BOW_WIDTH - strip.width) / 2, top: strip.top, width: side },
    { left: (BOW_WIDTH - RIBBON) / 2, top: strip.top, width: RIBBON },
    { left: (BOW_WIDTH + RIBBON) / 2, top: strip.top, width: side },
  ];
}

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

/**
 * How much darker than the ribbon the bow is, so it doesn't blend in: this
 * much of the way to black.
 */
const SHADE = 0.15;

/** The bow's colour: the ribbon's, a shade darker */
export function bowColour(ribbon: string): string {
  return mix(ribbon, "#000000", SHADE);
}

/** How thick the loops are, in pixels */
const LOOP = 11;
/** How wide the tails are at the knot and at their ends: they widen evenly */
const TAIL_AT_KNOT = 11;
const TAIL_AT_END = RIBBON;
/** The knot's height; it's 2 pixels wider than that */
const KNOT = 20;

/**
 * The loops, from the knot (84, 84): which way each points, in degrees
 * from pointing right, how long it is, and the side of the square box it's
 * drawn from.
 */
const LOOPS = [
  { angle: 190, length: 80, size: 44.4 },
  { angle: -28, length: 84, size: 40.4 },
];

/**
 * The tails: where each leaves the knot, which way it heads, in degrees
 * from pointing right, and its bends, each turning it so many degrees
 * (clockwise when more than 0) round a curve of this radius.
 */
const TAILS = [
  {
    from: [79, 88],
    heading: 104,
    bends: [
      { turn: 22, radius: 128 },
      { turn: 30, radius: 60 },
    ],
  },
  {
    from: [89, 88],
    heading: 40,
    bends: [
      { turn: -36, radius: 60 },
      { turn: 56, radius: 36 },
    ],
  },
];

/** How far past the bow's box a tail may reach, in pixels */
const ROOM = 24;
/** A tail's notched end: how long, and how deep the V, of its length */
const END_LENGTH = 15;
const NOTCH = 0.42;

/**
 * A shape of the bow: a box's style.
 *
 * The emails' pictures are drawn by a tool that cuts a box's fill but not
 * its edge, turns things only from their top left corner, and can't both
 * turn and cut the same box: the shapes keep to what it can do.
 */
export interface BowShape {
  style: CSSProperties;
}

/** Where every shape's style starts */
const BOX: CSSProperties = {
  position: "absolute",
  display: "flex",
  boxSizing: "border-box",
  transformOrigin: "top left",
};

/** Points as CSS's polygon(): [x, y, x, y, ...], in pixels */
function polygon(points: number[]): string {
  const round = (value: number) => Math.round(value * 10) / 10;
  const pairs = [];
  for (let i = 0; i < points.length; i += 2) {
    pairs.push(`${round(points[i] ?? 0)}px ${round(points[i + 1] ?? 0)}px`);
  }
  return `polygon(${pairs.join(", ")})`;
}

/** A step of `length` heading `angle` degrees: [x, y] */
const toward = (angle: number, length: number) => [
  length * Math.cos((angle * Math.PI) / 180),
  length * Math.sin((angle * Math.PI) / 180),
];

/** How far apart the points down a tail's middle are, about, in pixels */
const STEP = 2;

/**
 * Points down a tail's middle, from the knot, each with which way the tail
 * heads there and how far along it is.
 */
function tailMiddle(
  from: number[],
  heading: number,
  bends: { turn: number; radius: number }[],
) {
  let [x = 0, y = 0] = from;
  let angle = heading;
  let along = 0;
  const points = [{ x, y, angle, along }];
  for (const { turn, radius } of bends) {
    // The bend's middle is to the tail's side
    const side = turn > 0 ? 90 : -90;
    const [dx = 0, dy = 0] = toward(angle + side, radius);
    const [cx, cy] = [x + dx, y + dy];
    const length = (Math.abs(turn) * Math.PI * radius) / 180;
    const count = Math.max(1, Math.round(length / STEP));
    const start = angle;
    for (let i = 1; i <= count; i++) {
      angle = start + (turn * i) / count;
      const [ex = 0, ey = 0] = toward(angle - side, radius);
      [x, y] = [cx + ex, cy + ey];
      points.push({ x, y, angle, along: along + (length * i) / count });
    }
    along += length;
  }
  return points;
}

/**
 * The bow's shapes for this ribbon ("#rrggbb"), in a box BOW_WIDTH ×
 * BOW_HEIGHT, the last on top; drawn `scale` times as big, for sharp
 * pictures.
 */
export function bowShapes(ribbon: string, scale = 1): BowShape[] {
  const colour = bowColour(ribbon);
  const px = (value: number) => value * scale;
  const shapes: BowShape[] = [];

  // The tails, each one box cut to its outline: down its middle, along
  // its bends, it widens evenly from the knot to its end, which goes on a
  // little further, still widening, with a V cut in it
  for (const { from, heading, bends } of TAILS) {
    const middle = tailMiddle(from, heading, bends);
    const last = middle[middle.length - 1];
    if (!last) continue;
    const total = last.along;
    const widen = (TAIL_AT_END - TAIL_AT_KNOT) / total;
    const width = (along: number) => TAIL_AT_KNOT + widen * along;
    // Each side of the middle, at a point, heading `angle`
    const edge = (x: number, y: number, angle: number, half: number) => {
      const [sx = 0, sy = 0] = toward(angle + 90, half);
      return { left: [x + sx, y + sy], right: [x - sx, y - sy] };
    };
    const sides = middle.map(({ x, y, angle, along }) =>
      edge(x, y, angle, width(along) / 2),
    );
    const [fx = 0, fy = 0] = toward(last.angle, END_LENGTH);
    const tip = edge(
      last.x + fx,
      last.y + fy,
      last.angle,
      width(total + END_LENGTH) / 2,
    );
    const [nx = 0, ny = 0] = toward(last.angle, END_LENGTH * (1 - NOTCH));
    const outline = [
      ...sides.flatMap(({ left }) => left),
      ...tip.left,
      last.x + nx,
      last.y + ny,
      ...tip.right,
      ...[...sides].reverse().flatMap(({ right }) => right),
    ];
    // In a box a little bigger than the bow's, so a tail's end isn't cut
    // off at its edge
    shapes.push({
      style: {
        ...BOX,
        left: px(-ROOM),
        top: px(-ROOM),
        width: px(BOW_WIDTH + 2 * ROOM),
        height: px(BOW_HEIGHT + 2 * ROOM),
        background: colour,
        clipPath: polygon(outline.map((value) => px(value + ROOM))),
      },
    });
  }

  // The loops: teardrop rings, their points at the knot, stretched along
  // their length
  for (const { angle, length, size } of LOOPS) {
    // A teardrop from a square box is this many times its side long
    const stretch = length / (size * (0.5 + Math.SQRT1_2));
    shapes.push({
      style: {
        ...BOX,
        left: px(84),
        top: px(84),
        width: px(size),
        height: px(size),
        border: `${px(LOOP)}px solid ${colour}`,
        borderRadius: "0 50% 50% 50%",
        transform: `rotate(${angle}deg) scale(${stretch}, 1) rotate(-45deg)`,
      },
    });
  }

  // The knot, over where they all meet
  shapes.push({
    style: {
      ...BOX,
      left: px(84 - (KNOT + 2) / 2),
      top: px(84 - KNOT / 2),
      width: px(KNOT + 2),
      height: px(KNOT),
      background: colour,
      borderRadius: "45%",
    },
  });
  return shapes;
}
