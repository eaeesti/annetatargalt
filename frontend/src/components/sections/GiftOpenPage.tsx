"use client";

import { useEffect, useSyncExternalStore } from "react";
import GiftOpen from "../elements/gift/GiftOpen";
import GiftSkeleton from "../elements/gift/GiftSkeleton";
import { GIFT_TOKEN } from "@/utils/gift";
import {
  currentToken,
  keepToken,
  type TokenPlace,
} from "@/utils/email-settings-token";
import type {
  StrapiDonationSection,
  StrapiGiftForm,
  StrapiGlobal,
} from "@/types/generated/strapi";

interface GiftOpenPageProps {
  section: StrapiDonationSection;
  texts: StrapiGiftForm;
  global: StrapiGlobal;
}

const here = (): TokenPlace => ({
  location: window.location,
  history: window.history,
  storage: () => window.sessionStorage,
});

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/**
 * The gift whose token is in the link, after the #: only the browser has
 * it, so the page as served shows a present waiting to be filled in. The
 * tab keeps the token, out of the address once it's read.
 */
export default function GiftOpenPage({
  section,
  texts,
  global,
}: GiftOpenPageProps) {
  // Undefined until the browser runs the page; null without a token.
  const token = useSyncExternalStore(
    subscribeToHash,
    () => currentToken(here(), GIFT_TOKEN),
    () => undefined,
  );
  useEffect(() => {
    if (token) keepToken(here(), GIFT_TOKEN);
  }, [token]);

  return (
    <section className="flex grow justify-center bg-white px-4 py-10 sm:px-8 sm:py-16">
      <div className="w-full max-w-xl">
        {token === undefined ? (
          <GiftSkeleton texts={texts} />
        ) : token === null ? (
          <p className="text-center text-lg text-slate-700">
            {texts.invalidLinkText}
          </p>
        ) : (
          <GiftOpen
            token={token}
            section={section}
            texts={texts}
            global={global}
          />
        )}
      </div>
    </section>
  );
}
