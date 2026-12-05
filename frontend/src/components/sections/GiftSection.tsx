"use client";

import GiftForm from "../elements/gift/GiftForm";
import type { Locale } from "@/utils/locale";
import type {
  StrapiDonationSection,
  StrapiGiftForm,
  StrapiGlobal,
} from "@/types/generated/strapi";

interface GiftSectionProps {
  section: StrapiDonationSection;
  texts: StrapiGiftForm;
  global: StrapiGlobal;
  /** The gift form's section in each language it has, for the preview */
  sections: Partial<Record<Locale, StrapiDonationSection>>;
}

/** A donation section with gift texts: the gift form. */
export default function GiftSection({
  section,
  texts,
  global,
  sections,
}: GiftSectionProps) {
  return (
    <section className="flex grow justify-center bg-white px-4 pt-6 pb-28 sm:px-8 sm:pt-10 lg:py-0">
      <GiftForm
        section={section}
        texts={texts}
        global={global}
        sections={sections}
      />
    </section>
  );
}
