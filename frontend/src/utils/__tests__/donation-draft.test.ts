import { describe, it, expect } from "vitest";
import { donationDraftJson, parseDonationDraft } from "../donation-draft";
import type { DonationState } from "../donation-draft";
import Proportions from "../proportions";
import { SUPPORT_KEY, splitChoices } from "../donation-amounts";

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

const banks = ["Bank A", "Bank B", null];

function current(data = causes) {
  return { proportions: Proportions.fromStrapiData(data), banks };
}

function donation(changes: Partial<DonationState> = {}): DonationState {
  return {
    amount: 30,
    type: "onetime",
    firstName: "Mari",
    lastName: "Maasikas",
    email: "mari@example.com",
    idCode: "49001010000",
    bank: "Bank B",
    companyDonation: false,
    companyName: "",
    companyCode: "",
    dedicateDonation: true,
    dedicationName: "Jaan",
    dedicationEmail: "jaan@example.com",
    dedicationMessage: "Palju õnne!",
    proportions: Proportions.fromStrapiData(causes),
    paymentMethod: "cardPayments",
    // not the form's default, so that keeping it shows
    newsletter: false,
    acceptTerms: true,
    ...changes,
  };
}

/** A kept draft with one of its form fields replaced. */
function withField(field: string, value: unknown): string {
  const draft = JSON.parse(donationDraftJson("null/null", 1, donation()));
  draft.donation[field] = value;
  return JSON.stringify(draft);
}

describe("donation drafts", () => {
  it("gives back the form as it was kept, terms not agreed to", () => {
    const json = donationDraftJson("null/null", 3, donation());
    expect(parseDonationDraft(json, "null/null", current())).toEqual({
      stage: 3,
      donation: donation({ acceptTerms: false }),
    });
  });

  it("leaves the newsletter unticked in a draft kept before there was a choice", () => {
    const draft = parseDonationDraft(
      withField("newsletter", undefined),
      "null/null",
      current(),
    );
    expect(draft?.donation.newsletter).toBe(false);
  });

  it("doesn't keep agreeing to the terms", () => {
    const json = donationDraftJson("null/null", 3, donation());
    expect(json).not.toContain("acceptTerms");
  });

  it("keeps the split, and a cause's own between its organizations", () => {
    // Cause 2 at 20%, and cause 1 split 30/70 between its fund and org-b.
    const proportions = Proportions.fromStrapiData(causes)
      .withShares([1, 2], [80, 20])
      .withSubProportions(
        1,
        new Proportions([
          ["fund-a", { proportion: 30, fund: true }],
          ["org-b", { proportion: 70, fund: false }],
        ]),
      );
    const json = donationDraftJson("null/null", 0, donation({ proportions }));

    const draft = parseDonationDraft(json, "null/null", current());
    expect(draft?.donation.proportions).toEqual(proportions);
    expect(draft?.donation.proportions.getProportion(2)).toBe(20);
    expect(draft?.donation.proportions.getSubProportion(1, "org-b")).toBe(70);
  });

  it("keeps support's share beside the causes", () => {
    const withSupport = splitChoices({ data: causes }, "tip-org");
    const proportions = Proportions.fromStrapiDataNoneChosen(
      withSupport.data,
    ).withShares([1, SUPPORT_KEY], [90, 10]);
    const json = donationDraftJson("null/null", 1, donation({ proportions }));

    const draft = parseDonationDraft(json, "null/null", {
      proportions: Proportions.fromStrapiDataNoneChosen(withSupport.data),
      banks,
    });
    expect(draft?.stage).toBe(1);
    expect(draft?.donation.proportions.getProportion(1)).toBe(90);
    expect(draft?.donation.proportions.getProportion(SUPPORT_KEY)).toBe(10);
  });

  it("starts at the split when support wasn't a choice yet", () => {
    const json = donationDraftJson("null/null", 1, donation());
    const current = Proportions.fromStrapiDataNoneChosen(
      splitChoices({ data: causes }, "tip-org").data,
    );

    const draft = parseDonationDraft(json, "null/null", {
      proportions: current,
      banks,
    });
    expect(draft?.stage).toBe(0);
    expect(draft?.donation.proportions).toEqual(current);
    expect(draft?.donation.email).toBe("mari@example.com");
  });

  it("reads a draft from the form with sliders, passing over their locks", () => {
    // That form kept whether each slider was locked, and whether the experts
    // decide for a cause.
    const draft = JSON.parse(donationDraftJson("null/null", 0, donation()));
    for (const share of Object.values<Record<string, unknown>>(
      draft.donation.proportions,
    )) {
      share.locked = true;
      share.toFund = false;
    }
    const parsed = parseDonationDraft(
      JSON.stringify(draft),
      "null/null",
      current(),
    );
    expect(parsed?.donation.proportions).toEqual(
      Proportions.fromStrapiData(causes),
    );
  });

  it("is only for the link it was kept for", () => {
    const json = donationDraftJson("onetime/org-c", 1, donation());
    expect(parseDonationDraft(json, "onetime/org-c", current())).not.toBeNull();
    expect(parseDonationDraft(json, "null/null", current())).toBeNull();
    expect(parseDonationDraft(json, "onetime/null", current())).toBeNull();
  });

  it("starts at the split, with the current one, when organizations changed", () => {
    const json = donationDraftJson("null/null", 3, donation());
    const changed = [
      causes[0],
      {
        id: 2,
        organizations: [
          { internalId: "org-c", fund: false },
          { internalId: "org-d", fund: false },
        ],
      },
    ];

    const draft = parseDonationDraft(json, "null/null", current(changed));
    expect(draft?.stage).toBe(0);
    expect(draft?.donation.proportions).toEqual(
      Proportions.fromStrapiData(changed),
    );
    expect(draft?.donation.email).toBe("mari@example.com");
  });

  it("starts at the split when a cause is gone", () => {
    const json = donationDraftJson("null/null", 2, donation());
    const draft = parseDonationDraft(json, "null/null", current([causes[0]]));
    expect(draft?.stage).toBe(0);
  });

  it("forgets a bank no longer listed, but not 'other'", () => {
    const gone = donationDraftJson("null/null", 3, donation({ bank: "Old" }));
    expect(
      parseDonationDraft(gone, "null/null", current())?.donation.bank,
    ).toBe("");

    const other = donationDraftJson(
      "null/null",
      3,
      donation({ bank: "other" }),
    );
    expect(
      parseDonationDraft(other, "null/null", current())?.donation.bank,
    ).toBe("other");
  });

  it("is null when nothing was kept or it isn't JSON", () => {
    expect(parseDonationDraft(null, "null/null", current())).toBeNull();
    expect(parseDonationDraft("{", "null/null", current())).toBeNull();
    expect(parseDonationDraft("[]", "null/null", current())).toBeNull();
  });

  it("is null when a field is missing or the wrong kind", () => {
    expect(
      parseDonationDraft(withField("email", undefined), "null/null", current()),
    ).toBeNull();
    expect(
      parseDonationDraft(withField("amount", "30"), "null/null", current()),
    ).toBeNull();
    expect(
      parseDonationDraft(withField("amount", 0), "null/null", current()),
    ).toBeNull();
    expect(
      parseDonationDraft(withField("type", "weekly"), "null/null", current()),
    ).toBeNull();
    expect(
      parseDonationDraft(
        withField("paymentMethod", "cash"),
        "null/null",
        current(),
      ),
    ).toBeNull();
  });

  it("is null when the step isn't one of the form's", () => {
    for (const stage of [-1, 4, 1.5, "1"]) {
      const draft = JSON.parse(donationDraftJson("null/null", 1, donation()));
      draft.stage = stage;
      expect(
        parseDonationDraft(JSON.stringify(draft), "null/null", current()),
      ).toBeNull();
    }
  });
});

describe("a draft across languages", () => {
  // The same two causes, each language with ids of its own.
  const english = [
    {
      id: 5,
      organizations: [
        { internalId: "fund-a", fund: true },
        { internalId: "org-b", fund: false },
      ],
    },
    { id: 4, organizations: [{ internalId: "fund-c", fund: true }] },
  ];
  const estonian = [
    {
      id: 2,
      organizations: [
        { internalId: "fund-a", fund: true },
        { internalId: "org-b", fund: false },
      ],
    },
    { id: 1, organizations: [{ internalId: "fund-c", fund: true }] },
  ];
  const documentIds: Record<number, string> = {
    5: "doc-1",
    4: "doc-2",
    2: "doc-1",
    1: "doc-2",
  };
  const toKept = (p: Proportions) =>
    p.renameKeys((key) => documentIds[Number(key)] ?? key);

  it("keeps the split when it's kept by document id", () => {
    // In English: 70 / 30, the first cause's all to its second organization.
    const start = Proportions.fromStrapiDataNoneChosen(english);
    const organizations = start.get(5).proportions;
    if (!organizations) throw new Error("no organizations");
    const chosen = start
      .withShares([5, 4], [70, 30])
      .withSubProportions(5, organizations.withEvenSplit(["org-b"]));
    const json = donationDraftJson(
      "null/null",
      0,
      donation({ proportions: toKept(chosen) }),
    );

    const draft = parseDonationDraft(json, "null/null", {
      proportions: toKept(Proportions.fromStrapiDataNoneChosen(estonian)),
      banks,
    });
    const restored = draft?.donation.proportions.renameKeys(
      (key) => ({ "doc-1": 2, "doc-2": 1 })[String(key)] ?? key,
    );
    expect(restored?.getProportion(2)).toBe(70);
    expect(restored?.getProportion(1)).toBe(30);
    expect(restored?.getSubProportion(2, "org-b")).toBe(100);
  });
});
