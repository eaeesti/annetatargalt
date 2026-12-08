import { isRecord } from "./object";
import { isOwnPath } from "./own-path";
import { forgetInTab, keepInTab, readFromTab } from "./tab-storage";

/*
 * The bank comes back to the thank-you page whether the donation was paid or
 * not. One that won't be goes back to the form it was made with, instead of
 * the front page: the donation and gift forms have their drafts there.
 */

const PAYMENT_PAGE_KEY = "paymentPage";

/** The forms that go on to the bank */
const PAYMENT_FORMS = ["donation", "gift", "foreign-donation"] as const;
export type PaymentForm = (typeof PAYMENT_FORMS)[number];

/** Keeps the page the visitor is on as the one a payment was made from. */
export function rememberPaymentPage(form: PaymentForm) {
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
export function takePaymentPage() {
  const json = readFromTab(PAYMENT_PAGE_KEY);
  forgetInTab(PAYMENT_PAGE_KEY);
  let kept: unknown;
  try {
    kept = JSON.parse(json ?? "null");
  } catch {
    return null;
  }
  if (!isRecord(kept) || typeof kept.path !== "string") return null;
  const form = PAYMENT_FORMS.find((known) => known === kept.form);
  return form && isOwnPath(kept.path) ? { path: kept.path, form } : null;
}

const UNCONFIRMED_KEY = "paymentUnconfirmed";

/**
 * Marks the form at path as one whose payment came back still on its way
 * (PENDING): it may yet go through, which the form then says.
 */
export function markPaymentUnconfirmed(path: string) {
  keepInTab(UNCONFIRMED_KEY, path);
}

/**
 * Whether the form at pathname is one whose payment came back unconfirmed:
 * by the page's path, as the router has it, since the address bar only
 * changes once the page it went to has been drawn.
 */
export function paymentUnconfirmedAt(pathname: string) {
  return readFromTab(UNCONFIRMED_KEY)?.split("?")[0] === pathname;
}

/** Forgets it, once the form has said so */
export function forgetUnconfirmedPayment() {
  forgetInTab(UNCONFIRMED_KEY);
}
