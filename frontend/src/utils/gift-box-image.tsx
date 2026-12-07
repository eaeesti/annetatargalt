import { ImageResponse } from "next/og";
import Bow from "@/components/elements/gift/Bow";
import type { GiftOptions, GiftWrapper } from "./gift";
import { BOW_HEIGHT, BOW_WIDTH, RIBBON, RIBBON_ACROSS_TOP } from "./gift-bow";
import { wrapperKey } from "./gift-box";
import { patternShapes, shapeSvg } from "./gift-paper";
import { getStrapiURL, readStrapiJson } from "./strapi";

/*
 * The wrapped box on a gift's email, as one PNG: the paper, its pattern,
 * the ribbons and the bow, which every mail app shows alike, in a dark mode
 * too, the pattern in shapes as the site's box has it (utils/gift-paper).
 * The address names the paper by its
 * key, so the same address always makes the same picture, and browsers and
 * mail proxies may keep it for good: a new drawing has a new version, and
 * with it new addresses.
 */

/** The picture's size, in pixels: the backend's, as wide as the email's card */
const BOX_WIDTH = 600;
const BOX_HEIGHT = 240;
/** Where the ribbon across runs, from the top, under the bow */
const BOW_TOP = 24;
const ACROSS_TOP = BOW_TOP + RIBBON_ACROSS_TOP;

/** Drawn at twice its size, for sharp screens. */
const SCALE = 2;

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
