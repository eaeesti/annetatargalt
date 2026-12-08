import type { PaymentForm } from "./analytics";
import { isRecord } from "./object";
import { forgetInTab, keepInTab, readFromTab } from "./tab-storage";

/*
 * The bank comes back to the thank-you page whether the donation was paid or
 * not. One that wasn't goes back to the form it was made with, where its
 * draft is, instead of the front page.
 */

const PAYMENT_PAGE_KEY = "paymentPage";

const FORMS: PaymentForm[] = ["donation", "gift", "foreign-donation"];

/** A path of this site: not another site's, as "//host" would be. */
export const isOwnPath = (path: string) => /^\/(?![/\\])/.test(path);

/** Keeps the page the visitor is on as the one a payment was made from. */
export function rememberPaymentPage(form: PaymentForm): void {
  keepInTab(
    PAYMENT_PAGE_KEY,
    JSON.stringify({
      path: window.location.pathname + window.location.search,
      form,
    }),
  );
}

/**
 * The page the last payment was made from, and its form, which are then
 * forgotten.
 */
export function takePaymentPage(): { path: string; form: PaymentForm } | null {
  const json = readFromTab(PAYMENT_PAGE_KEY);
  forgetInTab(PAYMENT_PAGE_KEY);
  let kept: unknown;
  try {
    kept = JSON.parse(json ?? "null");
  } catch {
    return null;
  }
  if (!isRecord(kept) || typeof kept.path !== "string") return null;
  const form = FORMS.find((known) => known === kept.form);
  return form && isOwnPath(kept.path) ? { path: kept.path, form } : null;
}

/** Forgets the page, once its payment is made. */
export function forgetPaymentPage(): void {
  forgetInTab(PAYMENT_PAGE_KEY);
}
