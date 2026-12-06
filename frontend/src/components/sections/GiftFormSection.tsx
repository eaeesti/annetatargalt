import { GiftSection } from "../lazy";
import { findGiftFormSection } from "@/utils/cms";
import { giftSettings } from "@/utils/gift";
import { LOCALES, localeOf, type Locale } from "@/utils/locale";
import type {
  StrapiDonationSection,
  StrapiGlobal,
} from "@/types/generated/strapi";

interface GiftFormSectionProps {
  section: StrapiDonationSection;
  global: StrapiGlobal;
}

/**
 * The gift form, with its texts in every language: the preview shows the
 * email, the page and the call in the language the recipient gets them in,
 * which may not be the page's.
 */
export default async function GiftFormSection({
  section,
  global,
}: GiftFormSectionProps) {
  const own = localeOf(global);
  const sections: Partial<Record<Locale, StrapiDonationSection>> = {
    [own]: section,
  };
  if (!section.gift) return null;
  // Not a form whose every gift would be refused at its last step
  if (!giftSettings(global)) {
    console.error(
      "The gift form isn't shown: the site's settings don't have all a gift needs",
    );
    return null;
  }
  for (const locale of LOCALES) {
    if (locale === own) continue;
    const other = await findGiftFormSection(locale);
    if (other) sections[locale] = other;
  }
  return (
    <GiftSection
      section={section}
      texts={section.gift}
      global={global}
      sections={sections}
    />
  );
}
