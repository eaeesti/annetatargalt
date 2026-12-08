import { describe, it, expect } from "vitest";
import { giftDraftJson, parseGiftDraft } from "../gift-draft";
import type { GiftDraft } from "../gift-draft";
import { isRecord } from "../object";
import { isOwnPath } from "../own-path";
import Proportions from "../proportions";

const causes = [
  {
    id: 1,
    organizations: [
      { internalId: "fund-a", fund: true },
      { internalId: "org-b", fund: false },
    ],
  },
  { id: 2, organizations: [{ internalId: "org-c", fund: false }] },
];

function draft(changes: Partial<GiftDraft> = {}) {
  return {
    stage: 2,
    gift: {
      recipientName: "Recipient",
      senderName: "Sender",
      delivery: "email",
      recipientEmail: "recipient@example.com",
      recipientPhone: "",
      message: "A message",
      locale: "en",
      sendNow: false,
      sendDate: "2026-12-24",
      sendHour: 18,
      wrapper: "firs",
      chooser: "recipient",
    },
    donation: {
      amount: 30,
      proportions: Proportions.fromStrapiData(causes),
      firstName: "First",
      lastName: "Last",
      email: "donor@example.com",
      idCode: "",
      companyDonation: false,
      companyName: "",
      companyCode: "",
      paymentMethod: "cardPayments",
      newsletter: true,
      acceptTerms: true,
    },
    ownFallback: true,
    ...changes,
  } satisfies GiftDraft;
}

/** A kept draft with one of its fields replaced. */
function withField(part: "gift" | "donation", field: string, value: unknown) {
  const kept: unknown = JSON.parse(giftDraftJson(draft()));
  if (!isRecord(kept) || !isRecord(kept[part])) throw new Error("No draft");
  kept[part][field] = value;
  return JSON.stringify(kept);
}

const current = () => Proportions.fromStrapiData(causes);

describe("gift drafts", () => {
  it("gives back the form as it was kept, terms not agreed to", () => {
    const kept = draft();
    expect(parseGiftDraft(giftDraftJson(kept), current())).toEqual({
      ...kept,
      donation: { ...kept.donation, acceptTerms: false },
    });
  });

  it("goes back to choosing the split when the organizations have changed", () => {
    const parsed = parseGiftDraft(
      giftDraftJson(draft()),
      Proportions.fromStrapiData([causes[0]]),
    );
    expect(parsed?.stage).toBe(1);
    expect(parsed?.ownFallback).toBe(false);
    expect(parsed?.gift.recipientName).toBe("Recipient");
  });

  it("starts afresh with no draft, or one that's off", () => {
    expect(parseGiftDraft(null, current())).toBeNull();
    expect(parseGiftDraft("{", current())).toBeNull();
    expect(
      parseGiftDraft(withField("gift", "delivery", "post"), current()),
    ).toBeNull();
    expect(
      parseGiftDraft(withField("gift", "locale", "fr"), current()),
    ).toBeNull();
    expect(
      parseGiftDraft(withField("gift", "sendHour", 24), current()),
    ).toBeNull();
    expect(
      parseGiftDraft(withField("donation", "amount", 0), current()),
    ).toBeNull();
    expect(
      parseGiftDraft(withField("donation", "email", undefined), current()),
    ).toBeNull();
  });
});

describe("the page a payment was made from", () => {
  it("is only ever a page of this site", () => {
    expect(isOwnPath("/kingi")).toBe(true);
    expect(isOwnPath("/anneta?type=onetime&org=org-c")).toBe(true);
    expect(isOwnPath("//elsewhere.example")).toBe(false);
    expect(isOwnPath("/\\elsewhere.example")).toBe(false);
    expect(isOwnPath("https://elsewhere.example/")).toBe(false);
    expect(isOwnPath("/\t/elsewhere.example")).toBe(false);
  });
});
