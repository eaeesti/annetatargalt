import { createHash } from "node:crypto";

/**
 * The wrapping papers a gift's email can have, and the page where it's
 * unwrapped: colours, and a pattern of characters, which the site draws,
 * as shapes in the email's picture of the box. The site gets these from
 * the backend, so both draw the same paper.
 *
 * No character is one Unicode counts as an emoji, which Gmail draws as its
 * own picture: ♥ and ❄ are, ♡ and ❅ aren't.
 *
 * A gift keeps a copy of the paper it's made with (the gifts table's
 * wrapper), so one here can be changed or taken out without changing the
 * gifts made with it.
 */
export interface GiftWrapper {
  id: string;
  /** The paper's colour */
  paper: string;
  /**
   * The paper's pattern: rows of characters, taken in turn and repeated
   * across, all as long as each other so they keep in step. None for a
   * plain paper.
   */
  pattern: string[];
  /** Each character's colour */
  inks: Record<string, string>;
  ribbon: string;
}

export const GIFT_WRAPPERS: GiftWrapper[] = [
  {
    id: "red-dots",
    paper: "#dc2626",
    pattern: ["●     ", "   ●  "],
    inks: { "●": "#ffffff" },
    ribbon: "#14532d",
  },
  {
    id: "firs",
    paper: "#fdf6e3",
    pattern: ["▲     ", "   ▲  "],
    inks: { "▲": "#15803d" },
    ribbon: "#b91c1c",
  },
  {
    id: "frost",
    paper: "#e0f2fe",
    pattern: ["❅     ", "   ❅  "],
    inks: { "❅": "#7dd3fc" },
    ribbon: "#0369a1",
  },
  {
    id: "green",
    paper: "#065f46",
    pattern: [],
    inks: {},
    ribbon: "#81ceb0",
  },
  {
    id: "confetti",
    paper: "#fff7ed",
    pattern: ["●   ▲   ", "  ■   ◆ "],
    inks: { "●": "#ec4899", "▲": "#0ea5e9", "■": "#f59e0b", "◆": "#22c55e" },
    ribbon: "#ec4899",
  },
  {
    id: "kraft",
    paper: "#c8a27a",
    pattern: ["♡     ", "   ♡  "],
    inks: { "♡": "#9a3412" },
    ribbon: "#7c2d12",
  },
];

export const DEFAULT_WRAPPER = "red-dots";

/**
 * A paper's key, in its picture's address: the same for papers that look
 * the same, whatever their ids. The site works it out the same way (its
 * utils/gift-box-image) to know which paper to draw.
 */
export function wrapperKey({ paper, pattern, inks, ribbon }: GiftWrapper) {
  const sortedInks = Object.entries(inks).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return createHash("sha256")
    .update(JSON.stringify([paper, pattern, sortedInks, ribbon]))
    .digest("hex")
    .slice(0, 16);
}

export function giftWrapper(id: string | null | undefined): GiftWrapper {
  return (
    GIFT_WRAPPERS.find((wrapper) => wrapper.id === id) ??
    GIFT_WRAPPERS.find((wrapper) => wrapper.id === DEFAULT_WRAPPER) ??
    GIFT_WRAPPERS[0]
  );
}
