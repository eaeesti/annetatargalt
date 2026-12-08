"use client";

import { useState } from "react";
import GiftForm from "../elements/gift/GiftForm";
import { loadGiftDraft } from "@/utils/gift-draft";
import type { Locale } from "@/utils/locale";
import { useInBrowser } from "@/utils/use-in-browser";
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

/**
 * A donation section with gift texts: the gift form. The browser's form is
 * the one that keeps a draft (see utils/gift-draft) and picks it up again:
 * HTML the server rendered can't have it, so with a draft, the form is made
 * anew once React has hydrated it.
 */
export default function GiftSection({
  section,
  texts,
  global,
  sections,
}: GiftSectionProps) {
  const inBrowser = useInBrowser();
  // Read once: the form's own changes to the draft don't make it anew
  const [hadDraft] = useState(() => loadGiftDraft() !== null);
  return (
    <section className="flex grow justify-center bg-white px-4 pt-6 pb-28 sm:px-8 sm:pt-10 lg:py-0">
      <GiftForm
        key={String(inBrowser && hadDraft)}
        keepsDraft={inBrowser}
        section={section}
        texts={texts}
        global={global}
        sections={sections}
      />
    </section>
  );
}
