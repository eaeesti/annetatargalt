import { GiftOpenPage } from "../lazy";
import { findGiftFormSection } from "@/utils/cms";
import { DEFAULT_LOCALE, localeOf } from "@/utils/locale";
import type {
  StrapiDonationSection,
  StrapiGiftOpenSection,
  StrapiGlobal,
} from "@/types/generated/strapi";

interface GiftOpenSectionProps extends StrapiGiftOpenSection {
  global: StrapiGlobal;
}

/**
 * The gift's own page, where its link opens it. Its texts are the gift
 * form's, in the page's language (Estonian when that has no gift form), so
 * they're written once: as on the site, or, with the form taken off it, as
 * last saved, for the gifts it sent still link here.
 */
export default async function GiftOpenSection({
  global,
}: GiftOpenSectionProps) {
  const locale = localeOf(global);
  const locales =
    locale === DEFAULT_LOCALE ? [locale] : [locale, DEFAULT_LOCALE];
  let section: StrapiDonationSection | null = null;
  for (const status of ["published", "draft"] as const) {
    for (const each of locales) {
      section ??= await findGiftFormSection(each, status);
    }
  }
  if (!section?.gift) return null;
  return (
    <GiftOpenPage section={section} texts={section.gift} global={global} />
  );
}
