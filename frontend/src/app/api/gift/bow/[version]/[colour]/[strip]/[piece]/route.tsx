import { BOW_STRIPS, BOW_VERSION, bowPieces } from "@/utils/gift-bow";
import { bowPicture } from "@/utils/gift-bow-image";

interface Context {
  params: Promise<{
    version: string;
    colour: string;
    strip: string;
    piece: string;
  }>;
}

// A piece of a strip of the bow on a gift's email sent before the box was
// one picture (utils/gift-box-image), the bow alone (see bowPieces), in its ribbon's colour ("dc2626"). Only for this drawing's
// version: another's pieces aren't drawn, rather than this one's in their
// places.
export async function GET(_request: Request, { params }: Context) {
  const { version, colour, strip: index, piece: part } = await params;
  const strip = /^\d$/.test(index) ? BOW_STRIPS[Number(index)] : undefined;
  const piece =
    strip && /^[0-2]$/.test(part) ? bowPieces(strip)[Number(part)] : undefined;
  if (version !== String(BOW_VERSION) || !piece) {
    return new Response(null, { status: 404 });
  }
  return bowPicture(
    colour,
    piece,
    false,
    `${version}/${colour.toLowerCase()}/${index}/${part}`,
  );
}
