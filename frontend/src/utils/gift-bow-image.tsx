import { ImageResponse } from "next/og";
import Bow from "@/components/elements/gift/Bow";
import type { GiftOptions } from "./gift";
import {
  BOW_HEIGHT,
  BOW_STRIP_HEIGHT,
  BOW_WIDTH,
  RIBBON,
  RIBBON_ACROSS_TOP,
  type BowPiece,
} from "./gift-bow";
import { getStrapiURL, readStrapiJson } from "./strapi";

/*
 * The bow's pictures on gifts' emails sent before the box was one picture
 * (utils/gift-box-image), as PNGs: emails don't show SVG, nor the bow's
 * HTML (utils/gift-bow). The same address always makes the same
 * picture, so browsers and mail proxies may keep it for good: a new drawing
 * has a new version, and with it new addresses.
 */

/** Drawn at twice its size, for sharp screens. */
const SCALE = 2;

/**
 * The pictures drawn already, by address: each is the same for good, and
 * drawing one takes a tenth of a second, which the gift form asks of every
 * visitor for every paper's. Only of the papers' colours, so there are a
 * few hundred at most.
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
 * The colours bows are drawn in ("dc2626"): the papers' ribbons, and those
 * of papers only gifts already made still have, whose emails show them. No
 * other is drawn. Null when the backend can't say, when any is.
 */
async function ribbons(): Promise<Set<string> | null> {
  try {
    const response = await fetch(getStrapiURL("/api/gift/options"), {
      next: { revalidate: 3600 },
    });
    if (!response.ok) return null;
    const { ribbons } = await readStrapiJson<GiftOptions>(response);
    return new Set(
      ribbons.map((ribbon) => ribbon.replace("#", "").toLowerCase()),
    );
  } catch {
    return null;
  }
}

/**
 * The ribbons a whole strip has drawn in, under the bow, in the size it's
 * drawn: as elements, for the drawing tool takes no false or null among
 * them.
 */
function ribbonsUnder(ribbon: string) {
  return [
    <div
      key="down"
      style={{
        position: "absolute",
        left: ((BOW_WIDTH - RIBBON) / 2) * SCALE,
        top: 0,
        width: RIBBON * SCALE,
        height: BOW_HEIGHT * SCALE,
        background: ribbon,
      }}
    />,
    <div
      key="across"
      style={{
        position: "absolute",
        left: 0,
        top: RIBBON_ACROSS_TOP * SCALE,
        width: BOW_WIDTH * SCALE,
        height: RIBBON * SCALE,
        background: ribbon,
      }}
    />,
  ];
}

/**
 * A piece of the bow in a ribbon's colour ("dc2626"), a strip high: with
 * the ribbons it sits on drawn in, as emails had it before its strips were
 * cut in three, or the bow alone. `address` is its own, to keep it by.
 */
export async function bowPicture(
  colour: string,
  piece: BowPiece,
  withRibbons: boolean,
  address: string,
): Promise<Response> {
  if (!/^[0-9a-f]{6}$/i.test(colour)) {
    return new Response(null, { status: 404 });
  }
  const known = await ribbons();
  if (known && !known.has(colour.toLowerCase())) {
    return new Response(null, { status: 404 });
  }
  const kept = drawn.get(address);
  if (kept) return png(kept);
  const width = piece.width * SCALE;
  const height = BOW_STRIP_HEIGHT * SCALE;
  const ribbon = `#${colour.toLowerCase()}`;
  // The bow, drawn bigger, and moved so that only this piece of it is in
  // the picture. (Not with overflow: hidden, which the drawing tool then
  // cuts the bow's shapes wrongly with: the picture's edges crop it
  // anyway.)
  const picture = await new ImageResponse(
    <div style={{ display: "flex", width, height }}>
      <div
        style={{
          display: "flex",
          position: "absolute",
          left: -piece.left * SCALE,
          top: -piece.top * SCALE,
          width: BOW_WIDTH * SCALE,
          height: BOW_HEIGHT * SCALE,
        }}
      >
        {withRibbons ? ribbonsUnder(ribbon) : []}
        <Bow
          ribbon={ribbon}
          scale={SCALE}
          style={{ position: "absolute", left: 0, top: 0 }}
        />
      </div>
    </div>,
    { width, height },
  ).arrayBuffer();
  if (known) drawn.set(address, picture);
  return png(picture);
}
