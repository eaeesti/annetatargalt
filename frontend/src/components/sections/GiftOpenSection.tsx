import { GiftOpenPage } from "../lazy";
import { findGiftFormSection } from "@/utils/cms";
import { DEFAULT_LOCALE, localeOf } from "@/utils/locale";
import type {
  StrapiGiftOpenSection,
  StrapiGlobal,
} from "@/types/generated/strapi";

interface GiftOpenSectionProps extends StrapiGiftOpenSection {
  global: StrapiGlobal;
}

/**
 * The gift's own page, where its link opens it. Its texts are the gift
 * form's, in the page's language (Estonian when that has no gift form), so
 * they're written once.
 */
export default async function GiftOpenSection({
  global,
}: GiftOpenSectionProps) {
  const locale = localeOf(global);
  const section =
    (await findGiftFormSection(locale)) ??
    (locale === DEFAULT_LOCALE
      ? null
      : await findGiftFormSection(DEFAULT_LOCALE));
  if (!section?.gift) return null;
  return (
    <GiftOpenPage section={section} texts={section.gift} global={global} />
  );
}
