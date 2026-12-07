import { ImageResponse } from "next/og";
import {
  BOW_STRIPS,
  BOW_HEIGHT,
  BOW_STRIP_HEIGHT,
  BOW_VERSION,
  BOW_WIDTH,
  RIBBON,
  RIBBON_ACROSS_TOP,
} from "@/utils/gift-bow";
import Bow from "@/components/elements/gift/Bow";
import type { GiftOptions } from "@/utils/gift";
import { getStrapiURL, readStrapiJson } from "@/utils/strapi";

interface Context {
  params: Promise<{ version: string; colour: string; strip: string }>;
}

/** Drawn at twice its size, for sharp screens. */
const SCALE = 2;

/**
 * The strips drawn already, by colour and strip ("dc2626/0"): each is the
 * same picture for good, and drawing one takes a tenth of a second, which
 * the gift form asks of every visitor for every paper's. Only of the
 * papers' colours, so there are a few dozen at most.
 */
const drawn = new Map<string, ArrayBuffer>();

/** A strip as a PNG, for browsers and mail proxies to keep for good. */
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

// A strip of the bow on a gift's email (see BOW_STRIPS), in its ribbon's
// colour ("dc2626"), as a PNG: emails don't show SVG. The same address always
// makes the same picture, so browsers and mail proxies may keep it for good:
// a new drawing has a new version, and with it new addresses. An earlier
// drawing's strips aren't drawn, rather than this one's in its places.
export async function GET(_request: Request, { params }: Context) {
  const { version, colour, strip: index } = await params;
  const strip = /^\d$/.test(index) ? BOW_STRIPS[Number(index)] : undefined;
  if (
    version !== String(BOW_VERSION) ||
    !/^[0-9a-f]{6}$/i.test(colour) ||
    !strip
  ) {
    return new Response(null, { status: 404 });
  }
  const known = await ribbons();
  if (known && !known.has(colour.toLowerCase())) {
    return new Response(null, { status: 404 });
  }
  const key = `${colour.toLowerCase()}/${index}`;
  const kept = drawn.get(key);
  if (kept) return png(kept);
  const width = strip.width * SCALE;
  const height = BOW_STRIP_HEIGHT * SCALE;
  const ribbon = `#${colour.toLowerCase()}`;
  // The bow with the ribbons it sits on, drawn bigger, and moved so that
  // only this strip of it is in the picture. (Not with overflow: hidden,
  // which the drawing tool then cuts the bow's shapes wrongly with: the
  // picture's edges crop it anyway.)
  const across = (BOW_WIDTH - strip.width) / 2;
  const picture = await new ImageResponse(
    <div style={{ display: "flex", width, height }}>
      <div
        style={{
          display: "flex",
          position: "absolute",
          left: -across * SCALE,
          top: -strip.top * SCALE,
          width: BOW_WIDTH * SCALE,
          height: BOW_HEIGHT * SCALE,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: ((BOW_WIDTH - RIBBON) / 2) * SCALE,
            top: 0,
            width: RIBBON * SCALE,
            height: BOW_HEIGHT * SCALE,
            background: ribbon,
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 0,
            top: RIBBON_ACROSS_TOP * SCALE,
            width: BOW_WIDTH * SCALE,
            height: RIBBON * SCALE,
            background: ribbon,
          }}
        />
        <Bow
          ribbon={ribbon}
          scale={SCALE}
          style={{ position: "absolute", left: 0, top: 0 }}
        />
      </div>
    </div>,
    { width, height },
  ).arrayBuffer();
  if (known) drawn.set(key, picture);
  return png(picture);
}
