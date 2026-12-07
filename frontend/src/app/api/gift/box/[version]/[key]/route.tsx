import { BOX_VERSION } from "@/utils/gift-box";
import { boxPicture } from "@/utils/gift-box-image";

interface Context {
  params: Promise<{ version: string; key: string }>;
}

// The wrapped box on a gift's email, in the paper with this key (see
// utils/gift-box-image). Only for this drawing's version: another's isn't
// drawn, rather than this one in its place.
export async function GET(_request: Request, { params }: Context) {
  const { version, key } = await params;
  if (version !== String(BOX_VERSION)) {
    return new Response(null, { status: 404 });
  }
  return boxPicture(key);
}
