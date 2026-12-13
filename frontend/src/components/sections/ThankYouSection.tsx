"use client";

import { useEffect, useRef, useState } from "react";
import { track } from "@/utils/analytics";
import { fetcher } from "@/utils/react";
import Markdown from "../elements/Markdown";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { getStrapiURL } from "@/utils/strapi";
import { format } from "@/utils/string";
import { formatAmount } from "@/utils/money";
import { useRouter } from "next/navigation";
import LoadingSection from "./LoadingSection";
import DonationSummary from "../elements/DonationSummary";
import type {
  StrapiGlobal,
  StrapiThankYouSection,
} from "@/types/generated/strapi";
import { localeOf, pagePath } from "@/utils/locale";
import { clearDonationDraft } from "@/utils/donation-draft";
import { clearGiftDraft } from "@/utils/gift-draft";
import {
  markPaymentUnconfirmed,
  takePaymentPage,
} from "@/utils/payment-return";
import { keepInTab, readFromTab } from "@/utils/tab-storage";

interface DecodedDonation {
  id: number;
  donor: { firstName: string };
  amount: number;
  organizationDonations: Array<{
    organization: {
      title: string | null;
      slug: string | null;
      cause?: { slug: string | null } | null;
    };
    amount: number;
  }>;
  /**
   * A gift's: who chooses where it goes, the donor or its recipient, and
   * when it reaches them, as the donor's receipt says it
   */
  gift?: { chooser: string; delivery?: string } | null;
}

interface ThankYouSectionProps extends StrapiThankYouSection {
  global: StrapiGlobal;
}

const COUNTED_DONATION_KEY = "countedDonation";

/**
 * Whether this tab is yet to count the donation as paid, which it then has:
 * a refresh of the thank-you page isn't another donation.
 */
function notCountedYet(donationId: number) {
  // without the tab's storage, a refresh counts it again
  if (readFromTab(COUNTED_DONATION_KEY) === String(donationId)) return false;
  keepInTab(COUNTED_DONATION_KEY, String(donationId));
  return true;
}

/** What /api/decode answers: the donation, or why there's none */
interface Decoded {
  donation?: DecodedDonation;
  error?: { details?: { paymentStatus?: unknown } };
}

/** The bank's statuses for a payment that won't go through */
const NOT_GOING_THROUGH: unknown[] = ["ABANDONED", "VOIDED"];

/**
 * How many more times, and how far apart, the page asks about a payment
 * still on its way (PENDING): as a donor who left the bank without paying
 * comes back, or one whose payment the bank is still sending, which its
 * webhook may report paid in a moment, which is then seen at once. For 3
 * seconds only: most come back having cancelled, and wait for nothing, and
 * the form they go back to says not to pay twice.
 */
const PENDING_CHECKS = 6;
const PENDING_CHECK_MS = 500;

export default function ThankYouSection({
  title,
  text1,
  text2,
  text3,
  recipientChoosesText,
  global,
}: ThankYouSectionProps) {
  const router = useRouter();
  const locale = localeOf(global);

  const searchParams = useSearchParams();
  const orderToken = searchParams.get("order-token");

  const decodeURL = orderToken
    ? getStrapiURL(
        "/api/decode?" + new URLSearchParams({ "order-token": orderToken }),
      )
    : null;

  // A token that doesn't decode gets Strapi's error body, with no donation.
  const {
    data: decoded,
    isLoading,
    mutate,
  } = useSWR<Decoded>(decodeURL, fetcher);
  const status = decoded?.error?.details?.paymentStatus;

  // On its way: asked about again a few times, as the same answer again
  // wouldn't change what the page has
  const [checks, setChecks] = useState(0);
  const checking = !decoded?.donation && status === "PENDING";
  useEffect(() => {
    if (!checking || checks >= PENDING_CHECKS) return;
    const again = setTimeout(async () => {
      await mutate();
      setChecks((done) => done + 1);
    }, PENDING_CHECK_MS);
    return () => clearTimeout(again);
  }, [checking, checks, mutate]);

  // Not paid: back to the form it was made with, where its draft is, if it
  // won't go through, or may not have (then the form says not to pay twice);
  // else to the front page. Once: a second run (a retry, React's checks in
  // development) would find the form forgotten.
  const left = useRef(false);
  useEffect(() => {
    if (isLoading || decoded?.donation || left.current) return;
    if (checking && checks < PENDING_CHECKS) return;
    left.current = true;
    const from = takePaymentPage();
    const cancelled = NOT_GOING_THROUGH.includes(status);
    // Only the forms that can say so
    const unconfirmed = checking && from?.form !== "foreign-donation";
    if (from && (cancelled || unconfirmed)) {
      if (unconfirmed) markPaymentUnconfirmed(from.path);
      track("payment:not-paid", { form: from.form, pending: unconfirmed });
      router.replace(from.path);
    } else {
      router.replace(pagePath("/", locale));
    }
  }, [isLoading, decoded, checking, checks, status, router, locale]);

  // Only a paid donation decodes: its form's draft is done with, and the
  // donation is counted (one-off ones, from either donation form).
  useEffect(() => {
    if (!decoded?.donation) return;
    // The form it was paid from, as kept on the way to the bank
    const form =
      takePaymentPage()?.form ?? (decoded.donation.gift ? "gift" : "donation");
    if (form === "gift") clearGiftDraft();
    if (form === "donation") clearDonationDraft();
    if (notCountedYet(decoded.donation.id)) {
      track("donation:paid", {
        revenue: decoded.donation.amount / 100,
        currency: "EUR",
        gift: Boolean(decoded.donation.gift),
      });
    }
  }, [decoded]);

  if (isLoading || !decoded?.donation) return <LoadingSection />;

  const donationForTemplate = {
    ...decoded.donation.donor,
    amount: formatAmount(decoded.donation.amount / 100, locale),
  };
  // A gift whose recipient chooses where it goes: the split it has is only
  // where it goes if they don't, so the page says so instead of showing it.
  const recipientChooses =
    decoded.donation.gift?.chooser === "recipient" &&
    Boolean(recipientChoosesText);

  return (
    <section className="flex h-full grow bg-white px-4 py-24 sm:py-32 lg:px-8">
      <div className="container xl:max-w-5xl">
        <div className="mx-auto flex flex-col items-center gap-12 lg:mx-0">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 122.88 116.87"
            className="mb-8 h-24 w-24 text-primary-700"
            fill="currentColor"
          >
            <path
              fillRule="evenodd"
              d="M 42.449219 0 L 31.880859 17.869141 L 11.730469 22.320312 L 13.679688 42.990234 L 0 58.429688 L 13.730469 74.009766 L 11.730469 94.550781 L 32 99.080078 L 42.449219 116.86914 L 61.509766 108.61914 L 80.429688 116.86914 L 91 99 L 111.15039 94.550781 L 109.19922 73.869141 L 122.88086 58.429688 L 109.15039 42.849609 L 111.15039 22.320312 L 90.880859 17.789062 L 80.429688 0 L 61.369141 8.2402344 L 42.449219 0 z M 79.873047 37.443359 C 85.152109 37.698359 89.680156 44.455469 84.910156 49.480469 L 61.669922 77.199219 A 7.13 7.13 0 0 1 51.769531 77.640625 C 47.829531 73.890625 42.049922 68.5 37.919922 65 C 31.849922 58.47 41.169922 48.740391 47.919922 54.900391 C 50.299922 57.070391 53.760156 60.240625 56.160156 62.390625 L 74.660156 39.660156 C 76.270156 37.995156 78.113359 37.358359 79.873047 37.443359 z "
            />
          </svg>
          <h1 className="mb-4 text-4xl font-bold tracking-tight text-primary-700 sm:text-5xl">
            {format(title ?? "", donationForTemplate)}
          </h1>
          <div className="prose-md prose w-full max-w-3xl prose-primary [&>p>strong]:text-primary-700">
            <Markdown>
              {format(
                (recipientChooses ? recipientChoosesText : text1) ?? "",
                donationForTemplate,
              )}
            </Markdown>
            {decoded.donation.gift?.delivery && (
              <p>{decoded.donation.gift.delivery}</p>
            )}
          </div>
          {!recipientChooses && (
            <div className="w-full max-w-3xl rounded-xl bg-slate-50 px-8 py-6">
              <DonationSummary
                donation={decoded.donation}
                currency={global.currency}
                totalText={global.totalText}
                locale={locale}
              />
            </div>
          )}
          <Markdown className="prose-md prose w-full max-w-3xl prose-primary">
            {format(text2 ?? "", donationForTemplate)}
          </Markdown>
          <Markdown className="prose-md prose w-full max-w-3xl prose-primary">
            {format(text3 ?? "", donationForTemplate)}
          </Markdown>
        </div>
      </div>
    </section>
  );
}
