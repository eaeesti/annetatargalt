import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { giftPath } from "@/utils/cms";
import { DEFAULT_LOCALE, isLocale } from "@/utils/locale";

/**
 * Where the links in a gift's emails go: on to the page that opens a gift,
 * in the gift's language, wherever the CMS has it now. The gift's token is
 * in the link's fragment, which the browser keeps through the redirect, and
 * never sends.
 */
export async function GET(request: NextRequest) {
  const locale = request.nextUrl.searchParams.get("locale");
  redirect(await giftPath(isLocale(locale) ? locale : DEFAULT_LOCALE));
}
