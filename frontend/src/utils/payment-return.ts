import { forgetInTab, keepInTab, readFromTab } from "./tab-storage";

/*
 * The bank comes back to the thank-you page whether the donation was paid or
 * not. One that wasn't goes back to the form it was made with, where its
 * draft is, instead of the front page.
 */

const PAYMENT_PAGE_KEY = "paymentPage";

/** A path of this site: not another site's, as "//host" would be. */
export const isOwnPath = (path: string) => /^\/(?![/\\])/.test(path);

/** Keeps the page the visitor is on as the one a payment was made from. */
export function rememberPaymentPage(): void {
  keepInTab(
    PAYMENT_PAGE_KEY,
    window.location.pathname + window.location.search,
  );
}

/** The page the last payment was made from, which is then forgotten. */
export function takePaymentPage(): string | null {
  const path = readFromTab(PAYMENT_PAGE_KEY);
  forgetInTab(PAYMENT_PAGE_KEY);
  return path && isOwnPath(path) ? path : null;
}

/** Forgets the page, once its payment is made. */
export function forgetPaymentPage(): void {
  forgetInTab(PAYMENT_PAGE_KEY);
}
