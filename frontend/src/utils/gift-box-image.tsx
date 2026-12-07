import { createHash } from "node:crypto";
import { ImageResponse } from "next/og";
import Bow from "@/components/elements/gift/Bow";
import type { GiftOptions, GiftWrapper } from "./gift";
import { BOW_HEIGHT, BOW_WIDTH, RIBBON, RIBBON_ACROSS_TOP } from "./gift-bow";
import { getStrapiURL, readStrapiJson } from "./strapi";

/*
 * The wrapped box on a gift's email, as one PNG: the paper, its pattern,
 * the ribbons and the bow, which every mail app shows alike, in a dark mode
 * too. The pattern's characters are drawn as shapes, not as text, which
 * each device would draw its own way. The address names the paper by its
 * key, so the same address always makes the same picture, and browsers and
 * mail proxies may keep it for good: a new drawing has a new version, and
 * with it new addresses.
 */

/**
 * Which drawing of the box this is, in its pictures' addresses. Raise it,
 * and the backend's (BOX_VERSION in its utils/gift-email), whenever the
 * drawing changes.
 */
export const BOX_VERSION = 1;

/** The picture's size, in pixels: the backend's, as wide as the email's card */
const BOX_WIDTH = 600;
const BOX_HEIGHT = 240;
/** A row of the pattern, and a cell of it, as the site's box has them */
const ROW = 24;
const CELL = 14;
/** Where the ribbon across runs, from the top, under the bow */
const BOW_TOP = 24;
const ACROSS_TOP = BOW_TOP + RIBBON_ACROSS_TOP;

/** Drawn at twice its size, for sharp screens. */
const SCALE = 2;

/**
 * A paper's key, in its picture's address: the same for papers that look
 * the same, whatever their ids, as the backend works it out (wrapperKey in
 * its utils/gift-wrappers).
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

/**
 * A character of the pattern as a shape, centred on (x, y), about as big as
 * the character is at the box's size: one this doesn't know is a dot.
 */
function shape(character: string, x: number, y: number, ink: string) {
  const line = `fill="none" stroke="${ink}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"`;
  switch (character) {
    case "■":
      return `<rect x="${x - 4}" y="${y - 4}" width="8" height="8" fill="${ink}"/>`;
    case "◆":
      return `<path d="M${x} ${y - 5.5}L${x + 5.5} ${y}L${x} ${y + 5.5}L${x - 5.5} ${y}Z" fill="${ink}"/>`;
    case "▲":
      return `<path d="M${x} ${y - 5.5}L${x + 5.5} ${y + 4}L${x - 5.5} ${y + 4}Z" fill="${ink}"/>`;
    case "♡": {
      const at = (dx: number, dy: number) => `${x + dx},${y + dy}`;
      return `<path d="M${at(0, 4.5)}C${at(-6.5, 0)} ${at(-6, -5)} ${at(-3, -5)}C${at(-1.4, -5)} ${at(0, -4)} ${at(0, -2.6)}C${at(0, -4)} ${at(1.4, -5)} ${at(3, -5)}C${at(6, -5)} ${at(6.5, 0)} ${at(0, 4.5)}Z" ${line}/>`;
    }
    case "❅": {
      // Three strokes across, each end with a small fork
      const point = (length: number, angle: number) =>
        `${x + length * Math.cos(angle)},${y + length * Math.sin(angle)}`;
      const arms = [0, 60, 120, 180, 240, 300].map((degrees) => {
        const angle = (degrees * Math.PI) / 180;
        return `M${x},${y}L${point(7, angle)}M${point(6.2, angle + 0.3)}L${point(4.2, angle)}L${point(6.2, angle - 0.3)}`;
      });
      return `<path d="${arms.join("")}" ${line}/>`;
    }
    default:
      return `<circle cx="${x}" cy="${y}" r="4.5" fill="${ink}"/>`;
  }
}

/**
 * The paper, its pattern and the ribbons, as an SVG: the pattern a grid
 * centred on the box's middle, as the email and the site's box lay it out,
 * cell k of a row from k cells right of the middle having character k of
 * the row, the row repeated.
 */
function paperSvg(wrapper: GiftWrapper): string {
  const middle = BOX_WIDTH / 2;
  const cells = Math.ceil(middle / CELL);
  const shapes = wrapper.pattern.length
    ? Array.from({ length: BOX_HEIGHT / ROW }, (_, r) => {
        const characters = Array.from(
          wrapper.pattern[r % wrapper.pattern.length] ?? "",
        );
        const n = characters.length;
        if (n === 0) return "";
        return Array.from({ length: cells * 2 }, (_, i) => {
          const k = i - cells;
          const character = characters[((k % n) + n) % n] ?? " ";
          const x = middle + k * CELL + CELL / 2;
          // None the ribbon down covers but for a sliver
          if (character === " " || Math.abs(x - middle) < (RIBBON + CELL) / 2) {
            return "";
          }
          return shape(
            character,
            x,
            r * ROW + ROW / 2,
            wrapper.inks[character] ?? wrapper.paper,
          );
        }).join("");
      }).join("")
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${BOX_WIDTH * SCALE}" height="${BOX_HEIGHT * SCALE}" viewBox="0 0 ${BOX_WIDTH} ${BOX_HEIGHT}"><rect width="${BOX_WIDTH}" height="${BOX_HEIGHT}" fill="${wrapper.paper}"/>${shapes}<rect x="${middle - RIBBON / 2}" width="${RIBBON}" height="${BOX_HEIGHT}" fill="${wrapper.ribbon}"/><rect y="${ACROSS_TOP}" width="${BOX_WIDTH}" height="${RIBBON}" fill="${wrapper.ribbon}"/></svg>`;
}

/**
 * The papers there are pictures of, by key: those offered, and those gifts
 * already made have. Asked for again, past the hour it's kept, when `fresh`.
 */
async function knownPapers(fresh: boolean): Promise<Map<string, GiftWrapper>> {
  try {
    const response = await fetch(
      getStrapiURL("/api/gift/options"),
      fresh ? { cache: "no-store" } : { next: { revalidate: 3600 } },
    );
    if (!response.ok) return new Map();
    const { wrappers, keptWrappers } =
      await readStrapiJson<GiftOptions>(response);
    return new Map(
      [...wrappers, ...(keptWrappers ?? [])].map((wrapper) => [
        wrapperKey(wrapper),
        wrapper,
      ]),
    );
  } catch {
    return new Map();
  }
}

/**
 * The pictures drawn already, by key: each is the same for good, and only
 * of the papers there are, so there are a few dozen at most.
 */
const drawn = new Map<string, ArrayBuffer>();

/** A picture as a PNG, for browsers and mail proxies to keep for good. */
const png = (picture: ArrayBuffer) =>
  new Response(picture, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });

/**
 * The picture of the box in the paper with this key: none for a key no
 * paper has. A paper offered since the papers were last asked for, as
 * after a deploy, is found by asking again.
 */
export async function boxPicture(key: string): Promise<Response> {
  if (!/^[0-9a-f]{16}$/.test(key)) return new Response(null, { status: 404 });
  const kept = drawn.get(key);
  if (kept) return png(kept);
  const wrapper =
    (await knownPapers(false)).get(key) ?? (await knownPapers(true)).get(key);
  if (!wrapper) return new Response(null, { status: 404 });
  const width = BOX_WIDTH * SCALE;
  const height = BOX_HEIGHT * SCALE;
  const picture = await new ImageResponse(
    <div style={{ display: "flex", width, height }}>
      {/* oxlint-disable-next-line next/no-img-element -- drawn by Satori, not a page */}
      <img
        src={`data:image/svg+xml;utf8,${encodeURIComponent(paperSvg(wrapper))}`}
        width={width}
        height={height}
        alt=""
        style={{ position: "absolute", left: 0, top: 0 }}
      />
      <Bow
        ribbon={wrapper.ribbon}
        scale={SCALE}
        style={{
          position: "absolute",
          left: (BOX_WIDTH / 2 - BOW_WIDTH / 2) * SCALE,
          top: BOW_TOP * SCALE,
          height: BOW_HEIGHT * SCALE,
        }}
      />
    </div>,
    { width, height },
  ).arrayBuffer();
  drawn.set(key, picture);
  return png(picture);
}
