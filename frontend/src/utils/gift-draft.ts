import { isRecord } from "./object";
import {
  keptShares,
  restoreDonorFields,
  restoreShares,
} from "./donation-draft";
import { LOCALES, type Locale } from "./locale";
import type Proportions from "./proportions";
import { forgetInTab, keepInTab, readFromTab } from "./tab-storage";
import type { GiftChooser, GiftDelivery } from "./gift";

/** What a visitor has entered about the gift. */
export interface GiftState {
  recipientName: string;
  senderName: string;
  delivery: GiftDelivery;
  recipientEmail: string;
  recipientPhone: string;
  message: string;
  /** The language the recipient gets it in */
  locale: Locale;
  sendNow: boolean;
  /** "2026-12-24", in Estonian time */
  sendDate: string;
  sendHour: number;
  wrapper: string;
  chooser: GiftChooser;
}

/** What a visitor has entered about the donation the gift is. */
export interface GiftDonationState {
  amount: number;
  proportions: Proportions;
  firstName: string;
  lastName: string;
  email: string;
  idCode: string;
  companyDonation: boolean;
  companyName: string;
  companyCode: string;
  paymentMethod: string;
  newsletter: boolean;
  acceptTerms: boolean;
}

/**
 * The gift form as the visitor left it, kept in the browser tab as the
 * donation form's is (see utils/donation-draft), and for the same reasons.
 * `ownFallback` is whether the donor's own split is where a gift the
 * recipient chooses for goes if they don't.
 */
export interface GiftDraft {
  stage: number;
  gift: GiftState;
  donation: GiftDonationState;
  ownFallback: boolean;
}

const DRAFT_KEY = "giftDraft";

/** The kept gift, or null if anything of it is missing or off. */
function restoreGift(kept: unknown): GiftState | null {
  if (!isRecord(kept)) return null;
  const {
    recipientName,
    senderName,
    delivery,
    recipientEmail,
    recipientPhone,
    message,
    locale,
    sendNow,
    sendDate,
    sendHour,
    wrapper,
    chooser,
  } = kept;
  const language = LOCALES.find((known) => known === locale);
  if (
    typeof recipientName !== "string" ||
    typeof senderName !== "string" ||
    (delivery !== "email" && delivery !== "call") ||
    typeof recipientEmail !== "string" ||
    typeof recipientPhone !== "string" ||
    typeof message !== "string" ||
    !language ||
    typeof sendNow !== "boolean" ||
    typeof sendDate !== "string" ||
    !Number.isInteger(sendHour) ||
    typeof sendHour !== "number" ||
    sendHour < 0 ||
    sendHour > 23 ||
    typeof wrapper !== "string" ||
    (chooser !== "donor" && chooser !== "recipient")
  ) {
    return null;
  }
  return {
    recipientName,
    senderName,
    delivery,
    recipientEmail,
    recipientPhone,
    message,
    locale: language,
    sendNow,
    sendDate,
    sendHour,
    wrapper,
    chooser,
  };
}

/** The draft as it's kept. */
export function giftDraftJson({
  stage,
  gift,
  donation,
  ownFallback,
}: GiftDraft) {
  return JSON.stringify({
    stage,
    gift,
    donation: {
      ...donation,
      proportions: keptShares(donation.proportions),
      // agreeing to the terms is for each donation anew
      acceptTerms: undefined,
    },
    ownFallback,
  });
}

/**
 * The kept draft, checked against what the site offers now, or null if
 * there's none or it doesn't fit. `proportions` is the form's split before
 * any choices.
 */
export function parseGiftDraft(json: string | null, proportions: Proportions) {
  let draft: unknown;
  try {
    draft = JSON.parse(json ?? "null");
  } catch {
    return null;
  }
  if (!isRecord(draft) || !isRecord(draft.donation)) return null;

  const { stage, ownFallback } = draft;
  const gift = restoreGift(draft.gift);
  const fields = restoreDonorFields(draft.donation);
  if (
    !Number.isInteger(stage) ||
    typeof stage !== "number" ||
    stage < 0 ||
    stage > 2 ||
    typeof ownFallback !== "boolean" ||
    !gift ||
    !fields
  ) {
    return null;
  }

  const restored = restoreShares(draft.donation.proportions, proportions);
  return {
    // with other organizations on the site, back to where they're chosen
    stage: restored ? stage : Math.min(stage, 1),
    gift,
    donation: {
      ...fields,
      proportions: restored ?? proportions,
      acceptTerms: false,
    },
    ownFallback: restored ? ownFallback : false,
  };
}

export function loadGiftDraft() {
  return readFromTab(DRAFT_KEY);
}

export function saveGiftDraft(json: string) {
  keepInTab(DRAFT_KEY, json);
}

/** Forgets the draft, once its gift is paid. */
export function clearGiftDraft() {
  forgetInTab(DRAFT_KEY);
}
