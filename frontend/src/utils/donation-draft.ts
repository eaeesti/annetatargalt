import { isRecord } from "./object";
import Proportions from "./proportions";
import { forgetInTab, keepInTab, readFromTab } from "./tab-storage";
import type { ProportionEntry, ProportionKey } from "./proportions";

export type DonationType = "onetime" | "recurring";

/** What a visitor has entered in the donation form. */
export interface DonationState {
  amount: number;
  type: DonationType;
  firstName: string;
  lastName: string;
  email: string;
  idCode: string;
  bank: string;
  companyDonation: boolean;
  companyName: string;
  companyCode: string;
  dedicateDonation: boolean;
  dedicationName: string;
  dedicationEmail: string;
  dedicationMessage: string;
  /** The split between the causes and support for the platform. */
  proportions: Proportions;
  paymentMethod: string;
  newsletter: boolean;
  acceptTerms: boolean;
}

/**
 * The donation form as the visitor left it, kept in the browser tab so that a
 * refresh, a look at another page or a payment cancelled at the bank doesn't
 * lose it. It's the tab's storage, not the browser's: closing the tab forgets
 * the name, email and ID code instead of leaving them on a shared computer.
 */
export interface DonationDraft {
  stage: number;
  donation: DonationState;
}

const DRAFT_KEY = "donationDraft";

/** How a cause's or organization's share of the split is kept. */
interface KeptShare {
  proportion: number;
  proportions?: Record<string, KeptShare>;
}

export function keptShares(
  proportions: Proportions,
): Record<string, KeptShare> {
  return Object.fromEntries(
    proportions
      .entries()
      .map(([key, { proportion, proportions: subs }]) => [
        key,
        { proportion, proportions: subs && keptShares(subs) },
      ]),
  );
}

/**
 * The kept split laid over the causes and organizations on the site now, or
 * null if they have changed since: then the kept split doesn't fit them. (A
 * draft from the form with sliders also kept their locks and whether the
 * experts decide, which are passed over.)
 */
export function restoreShares(
  kept: unknown,
  current: Proportions,
): Proportions | null {
  if (!isRecord(kept) || Object.keys(kept).length !== current.keys().length) {
    return null;
  }

  const entries: Array<[ProportionKey, ProportionEntry]> = [];
  for (const [key, entry] of current.entries()) {
    const share = kept[String(key)];
    if (!isRecord(share) || typeof share.proportion !== "number") {
      return null;
    }

    let proportions = entry.proportions;
    if (proportions) {
      const restored = restoreShares(share.proportions, proportions);
      if (!restored) return null;
      proportions = restored;
    }

    entries.push([
      key,
      {
        ...entry,
        proportion: share.proportion,
        proportions,
      },
    ]);
  }
  return new Proportions(entries);
}

/**
 * A draft names causes by their document id, the same in every language, so
 * switching language keeps the split: a cause's own id differs between
 * languages. (Organizations are named by their internal id, which doesn't.)
 */
export function keptCauseKeys(
  causes: Array<{ id: ProportionKey; documentId: ProportionKey }>,
) {
  const documentIdOf = new Map(
    causes.map((cause) => [cause.id, cause.documentId]),
  );
  const idOf = new Map(causes.map((cause) => [cause.documentId, cause.id]));
  return {
    toKept: (proportions: Proportions) =>
      proportions.renameKeys((key) => documentIdOf.get(key) ?? key),
    fromKept: (proportions: Proportions) =>
      proportions.renameKeys((key) => idOf.get(key) ?? key),
  };
}

/**
 * The kept amount and donor's details, as both donation forms have them, or
 * null if any is missing or off. A draft kept before the newsletter was
 * asked about leaves it unticked.
 */
export function restoreDonorFields(kept: Record<string, unknown>) {
  const {
    amount,
    firstName,
    lastName,
    email,
    idCode,
    companyDonation,
    companyName,
    companyCode,
    paymentMethod,
    newsletter,
  } = kept;

  if (
    typeof amount !== "number" ||
    !(amount > 0) ||
    typeof firstName !== "string" ||
    typeof lastName !== "string" ||
    typeof email !== "string" ||
    typeof idCode !== "string" ||
    typeof companyDonation !== "boolean" ||
    typeof companyName !== "string" ||
    typeof companyCode !== "string" ||
    (paymentMethod !== "paymentInitiation" && paymentMethod !== "cardPayments")
  ) {
    return null;
  }

  return {
    amount,
    firstName,
    lastName,
    email,
    idCode,
    companyDonation,
    companyName,
    companyCode,
    paymentMethod,
    newsletter: typeof newsletter === "boolean" ? newsletter : false,
  };
}

/** The kept fields other than the split, or null if any is missing or off. */
function restoreFields(
  kept: Record<string, unknown>,
): Omit<DonationState, "proportions" | "acceptTerms"> | null {
  const donor = restoreDonorFields(kept);
  const {
    type,
    bank,
    dedicateDonation,
    dedicationName,
    dedicationEmail,
    dedicationMessage,
  } = kept;

  if (
    !donor ||
    (type !== "recurring" && type !== "onetime") ||
    typeof bank !== "string" ||
    typeof dedicateDonation !== "boolean" ||
    typeof dedicationName !== "string" ||
    typeof dedicationEmail !== "string" ||
    typeof dedicationMessage !== "string"
  ) {
    return null;
  }

  return {
    ...donor,
    type,
    bank,
    dedicateDonation,
    dedicationName,
    dedicationEmail,
    dedicationMessage,
  };
}

/** One of the form's four steps. */
function isStage(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) < 4;
}

/**
 * The draft as it's kept. `link` is the choices of the link the form was
 * opened with: a link with other choices starts afresh.
 */
export function donationDraftJson(
  link: string,
  stage: number,
  donation: DonationState,
): string {
  return JSON.stringify({
    link,
    stage,
    donation: {
      ...donation,
      proportions: keptShares(donation.proportions),
      // agreeing to the terms is for each donation anew
      acceptTerms: undefined,
    },
  });
}

/**
 * The draft kept for the form of this link, checked against what the site
 * offers now, or null if there's none or it doesn't fit. `current` is the
 * form's split before any choices, and the banks it lists.
 */
export function parseDonationDraft(
  json: string | null,
  link: string,
  current: { proportions: Proportions; banks: Array<string | null> },
): DonationDraft | null {
  let draft: unknown;
  try {
    draft = JSON.parse(json ?? "null");
  } catch {
    return null;
  }
  if (!isRecord(draft) || draft.link !== link || !isRecord(draft.donation)) {
    return null;
  }

  const { stage } = draft;
  const fields = restoreFields(draft.donation);
  if (!isStage(stage) || !fields) return null;

  const proportions = restoreShares(
    draft.donation.proportions,
    current.proportions,
  );
  const bankListed =
    fields.bank === "other" || current.banks.includes(fields.bank);

  return {
    // with other organizations on the site, back to where they're chosen
    stage: proportions ? stage : 0,
    donation: {
      ...fields,
      bank: bankListed ? fields.bank : "",
      proportions: proportions ?? current.proportions,
      acceptTerms: false,
    },
  };
}

export function loadDonationDraft(): string | null {
  return readFromTab(DRAFT_KEY);
}

export function saveDonationDraft(json: string): void {
  keepInTab(DRAFT_KEY, json);
}

/** Forgets the draft, once its donation is made. */
export function clearDonationDraft(): void {
  forgetInTab(DRAFT_KEY);
}
