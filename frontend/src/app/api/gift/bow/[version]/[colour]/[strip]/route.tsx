import { BOW_STRIPS, BOW_WIDTH, WHOLE_STRIPS_VERSION } from "@/utils/gift-bow";
import { bowPicture } from "@/utils/gift-bow-image";

interface Context {
  params: Promise<{ version: string; colour: string; strip: string }>;
}

// A whole strip of the bow, the ribbons drawn in it (see BOW_STRIPS), in
// its ribbon's colour ("dc2626"): as emails sent before the strips were cut
// in three show it ([piece]/route.tsx). Only for their drawing's version:
// another drawing's strips aren't drawn, rather than this one's in their
// places.
export async function GET(_request: Request, { params }: Context) {
  const { version, colour, strip: index } = await params;
  const strip = /^\d$/.test(index) ? BOW_STRIPS[Number(index)] : undefined;
  if (version !== String(WHOLE_STRIPS_VERSION) || !strip) {
    return new Response(null, { status: 404 });
  }
  return bowPicture(
    colour,
    { left: (BOW_WIDTH - strip.width) / 2, ...strip },
    true,
    `${version}/${colour.toLowerCase()}/${index}`,
  );
}
