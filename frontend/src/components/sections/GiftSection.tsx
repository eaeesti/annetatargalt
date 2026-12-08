"use client";

import { useSyncExternalStore } from "react";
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

const neverChanges = () => () => {};

/**
 * A donation section with gift texts: the gift form. The browser's form is
 * the one that keeps a draft (see utils/gift-draft) and picks it up again:
 * HTML the server rendered can't have it, so the form is made anew once
 * React has hydrated it.
 */
export default function GiftSection({
  section,
  texts,
  global,
  sections,
}: GiftSectionProps) {
  const inBrowser = useSyncExternalStore(
    neverChanges,
    () => true,
    () => false,
  );
  return (
    <section className="flex grow justify-center bg-white px-4 pt-6 pb-28 sm:px-8 sm:pt-10 lg:py-0">
      <GiftForm
        key={String(inBrowser)}
        keepsDraft={inBrowser}
        section={section}
        texts={texts}
        global={global}
        sections={sections}
      />
    </section>
  );
}
