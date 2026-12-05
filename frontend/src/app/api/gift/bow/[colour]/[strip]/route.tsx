import { ImageResponse } from "next/og";
import { BOW_STRIPS, BOW_STRIP_HEIGHT, bowDataUrl } from "@/utils/gift-bow";
import type { GiftOptions } from "@/utils/gift";
import { getStrapiURL, readStrapiJson } from "@/utils/strapi";

interface Context {
  params: Promise<{ colour: string; strip: string }>;
}

/** Drawn at twice its size, for sharp screens. */
const SCALE = 2;

/**
 * The ribbons' colours the papers have ("dc2626"): no other is drawn. Null
 * when the backend can't say, when any is.
 */
async function ribbons(): Promise<Set<string> | null> {
  try {
    const response = await fetch(getStrapiURL("/api/gift/options"), {
      next: { revalidate: 3600 },
    });
    if (!response.ok) return null;
    const { wrappers } = await readStrapiJson<GiftOptions>(response);
    return new Set(
      wrappers.map(({ ribbon }) => ribbon.replace("#", "").toLowerCase()),
    );
  } catch {
    return null;
  }
}

// A strip of the bow on a gift's email (see BOW_STRIPS), in its ribbon's
// colour ("dc2626"), as a PNG: emails don't show SVG. The same address always
// makes the same picture, so browsers and mail proxies may keep it for good.
export async function GET(_request: Request, { params }: Context) {
  const { colour, strip: index } = await params;
  const strip = /^\d$/.test(index) ? BOW_STRIPS[Number(index)] : undefined;
  if (!/^[0-9a-f]{6}$/i.test(colour) || !strip) {
    return new Response(null, { status: 404 });
  }
  const known = await ribbons();
  if (known && !known.has(colour.toLowerCase())) {
    return new Response(null, { status: 404 });
  }
  const width = strip.width * SCALE;
  const height = BOW_STRIP_HEIGHT * SCALE;
  return new ImageResponse(
    // oxlint-disable-next-line next/no-img-element -- drawn by Satori, not a page
    <img
      src={bowDataUrl(`#${colour.toLowerCase()}`, strip)}
      width={width}
      height={height}
      alt=""
    />,
    {
      width,
      height,
      headers: { "Cache-Control": "public, max-age=31536000, immutable" },
    },
  );
}
