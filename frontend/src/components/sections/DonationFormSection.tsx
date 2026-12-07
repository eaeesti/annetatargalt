import { DonationSection } from "../lazy";
import { findGiftFormPath } from "@/utils/cms";
import { localeOf } from "@/utils/locale";
import type {
  StrapiDonationSection,
  StrapiGlobal,
  StrapiPage,
} from "@/types/generated/strapi";

interface DonationFormSectionProps {
  section: StrapiDonationSection;
  global: StrapiGlobal;
  page: StrapiPage;
}

/**
 * The donation form, with a link to the gift form in the page's language
 * when the section has a text for it and the language has a gift form.
 */
export default async function DonationFormSection({
  section,
  global,
  page,
}: DonationFormSectionProps) {
  const giftFormPath = section.giftLinkText
    ? await findGiftFormPath(localeOf(global))
    : null;
  return (
    <DonationSection
      {...section}
      global={global}
      page={page}
      giftFormPath={giftFormPath}
    />
  );
}
