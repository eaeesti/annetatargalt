import { ImageResponse } from "next/og";
import Bow from "@/components/elements/gift/Bow";
import { fetchGiftOptions, type GiftWrapper } from "./gift";
import { BOW_HEIGHT, BOW_WIDTH, RIBBON, RIBBON_ACROSS_TOP } from "./gift-bow";
import { BOX_HEIGHT, BOX_WIDTH } from "./gift-box";
import { BOW_TOP, colour, patternShapes, shapeSvg } from "./gift-paper";
import { SCALE, notFound, png, unavailable } from "./gift-picture";

/*
 * The wrapped box on a gift's email, as one PNG: the paper, its pattern,
 * the ribbons and the bow, which every mail app shows alike, in a dark mode
 * too, the pattern in shapes as the site's box has it (utils/gift-paper).
 * The address names the paper by its key, so the same address always makes
 * the same picture, and browsers and mail proxies may keep it for good: a
 * new drawing has a new version, and with it new addresses.
 */

/** Where the ribbon across runs, from the top, under the bow */
const ACROSS_TOP = BOW_TOP + RIBBON_ACROSS_TOP;

/**
 * The paper, its pattern and the ribbons, as an SVG: the pattern as the
 * site's box draws it (utils/gift-paper).
 */
function paperSvg(wrapper: GiftWrapper): string {
  const middle = BOX_WIDTH / 2;
  const shapes = patternShapes(wrapper, BOX_WIDTH, BOX_HEIGHT)
    .map(shapeSvg)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${BOX_WIDTH * SCALE}" height="${BOX_HEIGHT * SCALE}" viewBox="0 0 ${BOX_WIDTH} ${BOX_HEIGHT}"><rect width="${BOX_WIDTH}" height="${BOX_HEIGHT}" fill="${wrapper.paper}"/>${shapes}<rect x="${middle - RIBBON / 2}" width="${RIBBON}" height="${BOX_HEIGHT}" fill="${wrapper.ribbon}"/><rect y="${ACROSS_TOP}" width="${BOX_WIDTH}" height="${RIBBON}" fill="${wrapper.ribbon}"/></svg>`;
}

/**
 * The papers there are pictures of, by key (see the backend's options),
 * as learnt so far: a key is how its paper looks, so its paper is the
 * same for good.
 */
const papers = new Map<string, GiftWrapper>();
/** When the backend was last asked, and how often it may be at most */
let askedAt = 0;
const ASK_EVERY_MS = 10_000;

/**
 * The paper with a key, asking the backend when it isn't known yet, as
 * after a deploy, but not more than every few seconds, so that made-up
 * keys can't make every request reach it. Null when there's none, and
 * "unreachable" when the backend couldn't say.
 */
async function paperOf(
  key: string,
): Promise<GiftWrapper | null | "unreachable"> {
  const known = papers.get(key);
  if (known) return known;
  const now = Date.now();
  if (now - askedAt < ASK_EVERY_MS) return null;
  askedAt = now;
  const options = await fetchGiftOptions(true);
  if (!options) return "unreachable";
  // None from a backend from before the box was one picture
  for (const { key: each, wrapper } of options.boxes ?? []) {
    papers.set(each, wrapper);
  }
  return papers.get(key) ?? null;
}

/** The pictures drawn already, by key: each is the same for good. */
const drawn = new Map<string, ArrayBuffer>();

/**
 * The picture of the box in the paper with this key: none for a key no
 * paper has, and none for now when the backend can't say which it is.
 */
export async function boxPicture(key: string): Promise<Response> {
  if (!/^[0-9a-f]{16}$/.test(key)) return notFound();
  const kept = drawn.get(key);
  if (kept) return png(kept);
  const wrapper = await paperOf(key);
  if (wrapper === "unreachable") return unavailable();
  if (!wrapper || !colour(wrapper.paper) || !colour(wrapper.ribbon)) {
    return notFound();
  }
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
