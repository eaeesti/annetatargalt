import { describe, it, expect } from "vitest";
import {
  categorizeStatement,
  selectTemplate,
  planRecurringImport,
  looksLikeCardPayout,
  classifyCreditLine,
  classifyDebitLine,
  computePayoutGrossFee,
  parsePayoutUuidPrefix,
  type RecurringTemplate,
  type DonorTemplates,
  type StatementInput,
  derivePayoutFees,
} from "../statement";
import type { BankTransaction, ReconcilableDonation } from "../reconciliation";

function txn(o: Partial<BankTransaction>): BankTransaction {
  return {
    date: "2026-06-15",
    amountCents: 3000,
    archivingCode: "2026061500000001",
    entryReference: "",
    description: "Anneta Targalt püsiannetus",
    idOrRegCode: "39001010001",
    counterpartyAccount: "EE001",
    counterpartyName: "Test Testija",
    direction: "C",
    ...o,
  };
}

function template(o: Partial<RecurringTemplate>): RecurringTemplate {
  return {
    id: 1,
    donorId: 10,
    datetime: "2026-01-01T00:00:00.000Z",
    amount: 3000,
    companyName: null,
    companyCode: null,
    bank: "swedbank",
    orgSplit: [
      { organizationInternalId: "ORG-A", amount: 2000 },
      { organizationInternalId: "ORG-B", amount: 1000 },
    ],
    ...o,
  };
}

function baseInput(o: Partial<StatementInput>): StatementInput {
  return {
    transactions: [],
    unreconciledDonations: [],
    reconciledCodes: new Set(),
    ignoredCodes: new Set(),
    donorsByCode: new Map(),
    ...o,
  };
}

// ─── helpers ─────────────────────────────────────────────────────────────────

describe("looksLikeCardPayout", () => {
  it("recognises Montonio payouts and the STRIPE/MONTONIO label", () => {
    expect(
      looksLikeCardPayout(
        txn({
          counterpartyName: "Montonio Finance UAB",
          description: "Card payout abc",
        }),
      ),
    ).toBe(true);
    expect(
      looksLikeCardPayout(
        txn({ counterpartyName: "STRIPE", description: "MONTONIO FINANCE" }),
      ),
    ).toBe(true);
  });

  it("leaves a normal donor transfer alone", () => {
    expect(
      looksLikeCardPayout(
        txn({
          counterpartyName: "Jaan Tamm",
          description: "Anneta Targalt annetus 5",
        }),
      ),
    ).toBe(false);
  });
});

describe("parsePayoutUuidPrefix", () => {
  it("pulls the (possibly truncated) uuid out of the Selgitus", () => {
    expect(
      parsePayoutUuidPrefix("Card payout faab4de5-117b-493d-b4d2-63b0f38bb"),
    ).toBe("faab4de5-117b-493d-b4d2-63b0f38bb");
    expect(parsePayoutUuidPrefix("Anneta Targalt annetus 5")).toBeNull();
  });
});

// ─── selectTemplate ──────────────────────────────────────────────────────────

describe("selectTemplate", () => {
  const newest = template({ id: 3, datetime: "2026-05-01T00:00:00Z" });
  const middle = template({ id: 2, datetime: "2026-03-01T00:00:00Z" });
  const oldest = template({ id: 1, datetime: "2026-01-01T00:00:00Z" });
  const templates = [newest, middle, oldest]; // newest first, as the repo returns

  it("picks the newest template that predates the payment", () => {
    expect(selectTemplate(templates, "2026-04-10")?.id).toBe(2);
    expect(selectTemplate(templates, "2026-06-10")?.id).toBe(3);
  });

  it("allows a 24h grace (template created later the same day), not well after", () => {
    expect(
      selectTemplate(
        [template({ id: 9, datetime: "2026-06-10T18:00:00Z" })],
        "2026-06-10",
      )?.id,
    ).toBe(9);
    expect(
      selectTemplate(
        [template({ id: 9, datetime: "2026-06-11T09:00:00Z" })],
        "2026-06-10",
      ),
    ).toBeNull();
  });

  it("returns null when every template is newer than the payment", () => {
    expect(selectTemplate(templates, "2025-12-01")).toBeNull();
  });
});

// ─── planRecurringImport ─────────────────────────────────────────────────────

describe("planRecurringImport", () => {
  it("copies the template split when the amount matches", () => {
    const plan = planRecurringImport(txn({ amountCents: 3000 }), template({}));
    expect(plan.amountDrifted).toBe(false);
    expect(plan.orgDonations).toEqual([
      { organizationInternalId: "ORG-A", amountCents: 2000 },
      { organizationInternalId: "ORG-B", amountCents: 1000 },
    ]);
    expect(plan.paymentMethod).toBe("swedbank");
    expect(plan.iban).toBe("EE001");
    expect(plan.archivingCode).toBe("2026061500000001");
  });

  it("scales the split proportionally on amount drift, and still sums exactly", () => {
    const plan = planRecurringImport(
      txn({ amountCents: 1000 }),
      template({ amount: 3000 }),
    );
    expect(plan.amountDrifted).toBe(true);
    const total = plan.orgDonations.reduce((s, o) => s + o.amountCents, 0);
    expect(total).toBe(1000);
  });

  it("handles a rounding remainder without losing cents", () => {
    const plan = planRecurringImport(
      txn({ amountCents: 1000 }),
      template({
        amount: 3000,
        orgSplit: [
          { organizationInternalId: "A", amount: 1000 },
          { organizationInternalId: "B", amount: 1000 },
          { organizationInternalId: "C", amount: 1000 },
        ],
      }),
    );
    expect(plan.orgDonations.reduce((s, o) => s + o.amountCents, 0)).toBe(1000);
  });

  it("throws on a template with no org split (rather than crashing on resize)", () => {
    expect(() =>
      planRecurringImport(txn({}), template({ orgSplit: [] })),
    ).toThrow(/no organization split/);
  });
});

// ─── categorizeStatement ─────────────────────────────────────────────────────

function donation(o: Partial<ReconcilableDonation>): ReconcilableDonation {
  return {
    id: 1,
    amountCents: 3000,
    datetime: "2026-06-14T10:00:00Z",
    companyCode: null,
    donorIdCode: "39001010001",
    ...o,
  };
}

describe("classifyCreditLine", () => {
  const base: Parameters<typeof classifyCreditLine>[0] = {
    isCardPayout: false,
    ignoredNow: false,
    explicitDonation: false,
    cardAssignedNow: false,
    alreadyLinked: false,
    existingCategory: undefined,
  };

  it("an already-reconciled code re-imported with no action → donation (not undecided)", () => {
    expect(
      classifyCreditLine({
        ...base,
        alreadyLinked: true,
        existingCategory: "unimported",
      }),
    ).toEqual({ category: "donation", reclassify: false });
  });

  it("an already-reconciled payout code → card-payout", () => {
    expect(
      classifyCreditLine({
        ...base,
        alreadyLinked: true,
        isCardPayout: true,
        existingCategory: "unimported",
      }),
    ).toEqual({ category: "card-payout", reclassify: false });
  });

  it("a heuristic payout match does NOT override an existing 'ignored'", () => {
    expect(
      classifyCreditLine({
        ...base,
        isCardPayout: true,
        existingCategory: "ignored",
      }),
    ).toEqual({ category: "ignored", reclassify: false });
  });

  it("an explicit ignore this run → ignored + reclassify", () => {
    expect(
      classifyCreditLine({
        ...base,
        ignoredNow: true,
        existingCategory: "card-payout",
      }),
    ).toEqual({ category: "ignored", reclassify: true });
  });

  it("an explicit reconcile of a previously-ignored code → donation + reclassify", () => {
    expect(
      classifyCreditLine({
        ...base,
        explicitDonation: true,
        existingCategory: "ignored",
      }),
    ).toEqual({ category: "donation", reclassify: true });
  });

  it("a brand-new payout-looking line with no evidence → card-payout", () => {
    expect(classifyCreditLine({ ...base, isCardPayout: true })).toEqual({
      category: "card-payout",
      reclassify: false,
    });
  });

  it("a brand-new nondescript line → undecided", () => {
    expect(classifyCreditLine(base)).toEqual({
      category: "undecided",
      reclassify: false,
    });
  });

  it("an explicit card-payout assignment settles as card-payout even if the heuristic missed", () => {
    expect(
      classifyCreditLine({
        ...base,
        cardAssignedNow: true,
        isCardPayout: false,
      }),
    ).toEqual({ category: "card-payout", reclassify: true });
  });

  it("an already-linked code stays card-payout on re-import even without a matching heuristic", () => {
    // an operator previously reclassified this batch line to card-payout via
    // /transactions; re-importing it later must not downgrade it to donation
    expect(
      classifyCreditLine({
        ...base,
        alreadyLinked: true,
        isCardPayout: false,
        existingCategory: "card-payout",
      }),
    ).toEqual({ category: "card-payout", reclassify: false });
  });
});

describe("classifyDebitLine", () => {
  it("a new line, or a migration stub, is money out", () => {
    expect(classifyDebitLine(undefined)).toBe("outgoing");
    expect(classifyDebitLine("unimported")).toBe("outgoing");
  });

  it("keeps a category someone gave the line", () => {
    expect(classifyDebitLine("undecided")).toBe("undecided");
    expect(classifyDebitLine("ignored")).toBe("ignored");
    expect(classifyDebitLine("outgoing")).toBe("outgoing");
  });
});

describe("derivePayoutFees", () => {
  const donation = (id: number, amountCents: number, finalized = true) => ({
    id,
    amountCents,
    finalized,
  });

  it("takes the gross from the linked donations and the fee from the difference", () => {
    // Two card donations, €30 and €10; the bank got €39 after a €1 fee.
    expect(
      derivePayoutFees(3900, [donation(1, 3000), donation(2, 1000)]),
    ).toEqual({
      grossCents: 4000,
      feeCents: 100,
      feeByDonation: [
        { id: 1, feeCents: 75 },
        { id: 2, feeCents: 25 },
      ],
    });
  });

  it("gives a zero fee for a bank-link payout paid out in full", () => {
    expect(derivePayoutFees(2000, [donation(1, 2000)])).toEqual({
      grossCents: 2000,
      feeCents: 0,
      feeByDonation: [{ id: 1, feeCents: 0 }],
    });
  });

  it("waits while a linked donation is pending", () => {
    expect(
      derivePayoutFees(3900, [donation(1, 3000), donation(2, 1000, false)]),
    ).toBeNull();
  });

  it("gives up on a payout that is only partly linked", () => {
    // Only one of the payout's donations is linked, so it adds up to less
    // than the bank received.
    expect(derivePayoutFees(3900, [donation(1, 3000)])).toBeNull();
  });

  it("gives up on an implausibly large fee", () => {
    expect(derivePayoutFees(1000, [donation(1, 2000)])).toBeNull();
  });

  it("needs at least one linked donation", () => {
    expect(derivePayoutFees(1000, [])).toBeNull();
  });
});

describe("computePayoutGrossFee", () => {
  it("sums gross across every order, not just ones with a donation reference", () => {
    // a refund/fee line with no donation id still counts toward gross
    const { grossCents, feeCents } = computePayoutGrossFee(
      [
        { donationId: 1, grossCents: 5000 },
        { donationId: null, grossCents: 2000 }, // no matched donation
        { donationId: 2, grossCents: 3000 },
      ],
      9500, // net credited
    );
    expect(grossCents).toBe(10000);
    expect(feeCents).toBe(500);
  });

  it("returns null/null when any order's gross didn't parse (partial sum would understate it)", () => {
    const result = computePayoutGrossFee(
      [
        { donationId: 1, grossCents: 5000 },
        { donationId: 2, grossCents: NaN },
      ],
      4000,
    );
    expect(result).toEqual({ grossCents: null, feeCents: null });
  });

  it("rejects an implausible fee (> 15% of gross)", () => {
    const result = computePayoutGrossFee(
      [{ donationId: 1, grossCents: 10000 }],
      5000, // implies a 50% fee
    );
    expect(result).toEqual({ grossCents: null, feeCents: null });
  });

  it("rejects a negative fee (net exceeds gross)", () => {
    const result = computePayoutGrossFee(
      [{ donationId: 1, grossCents: 5000 }],
      6000,
    );
    expect(result).toEqual({ grossCents: null, feeCents: null });
  });

  it("returns null/null for no orders", () => {
    expect(computePayoutGrossFee([], 1000)).toEqual({
      grossCents: null,
      feeCents: null,
    });
  });
});

describe("categorizeStatement", () => {
  it("counts already-reconciled and ignored codes, acts on neither", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({ archivingCode: "DONE" }),
          txn({ archivingCode: "IGNORED" }),
        ],
        reconciledCodes: new Set(["DONE"]),
        ignoredCodes: new Set(["IGNORED"]),
      }),
    );
    expect(report.counts).toMatchObject({ alreadyReconciled: 1, ignored: 1 });
    expect(report.recurringImports).toHaveLength(0);
    expect(report.notADonation).toHaveLength(0);
    expect(report.alreadyIgnored.map((t) => t.archivingCode)).toEqual([
      "IGNORED",
    ]);
  });

  it("never re-reconciles a code that is already on a donation or ignored, even if matchDonations finds a same-amount donation in the window", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({ archivingCode: "DONE", amountCents: 3000, date: "2026-06-15" }),
          txn({
            archivingCode: "IGN",
            amountCents: 3000,
            date: "2026-06-15",
            idOrRegCode: "38000000000",
          }),
        ],
        unreconciledDonations: [
          donation({ id: 7, amountCents: 3000, donorIdCode: "39001010001" }),
          donation({ id: 8, amountCents: 3000, donorIdCode: "38000000000" }),
        ],
        reconciledCodes: new Set(["DONE"]),
        ignoredCodes: new Set(["IGN"]),
      }),
    );
    expect(report.reconcile).toHaveLength(0);
    expect(report.counts).toMatchObject({ alreadyReconciled: 1, ignored: 1 });
  });

  it("a code matching >1 existing donation goes to needs-a-decision, not auto-reconcile", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({ archivingCode: "DUP", amountCents: 3000, date: "2026-06-15" }),
        ],
        unreconciledDonations: [
          donation({ id: 7, amountCents: 3000 }),
          donation({ id: 8, amountCents: 3000 }),
        ],
      }),
    );
    expect(report.reconcile).toHaveLength(0);
    expect(report.needsDecision).toHaveLength(1);
    expect(report.needsDecision[0].reason).toMatch(/matches 2 existing/);
  });

  it("a code more than one donor gives as theirs goes to needs-a-decision", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [txn({ archivingCode: "CO", idOrRegCode: "10000000" })],
        donorsByCode: new Map(),
        contestedCodes: new Map([["10000000", 2]]),
      }),
    );
    expect(report.recurringImports).toHaveLength(0);
    expect(report.needsDecision[0].reason).toMatch(/2 donors give this code/);
  });

  it("recurring template with no org split → needs a decision, not a crash", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [txn({ archivingCode: "NOSPLIT", amountCents: 3000 })],
        donorsByCode: new Map<string, DonorTemplates>([
          [
            "39001010001",
            { donorId: 10, templates: [template({ orgSplit: [] })] },
          ],
        ]),
      }),
    );
    expect(report.recurringImports).toHaveLength(0);
    expect(report.needsDecision[0].reason).toMatch(/no organization split/);
  });

  it("assigns a code to an existing unreconciled donation (step 2 wins over import)", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({ archivingCode: "X", amountCents: 3000, date: "2026-06-15" }),
        ],
        unreconciledDonations: [donation({ id: 7, amountCents: 3000 })],
        donorsByCode: new Map([
          ["39001010001", { donorId: 10, templates: [template({})] }],
        ]),
      }),
    );
    expect(report.reconcile).toEqual([
      { donationId: 7, archivingCode: "X", source: "idcode-amount-date" },
    ]);
    expect(report.recurringImports).toHaveLength(0);
  });

  it("plans a recurring import when no donation exists yet", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [txn({ archivingCode: "NEW", amountCents: 3000 })],
        donorsByCode: new Map<string, DonorTemplates>([
          ["39001010001", { donorId: 10, templates: [template({})] }],
        ]),
      }),
    );
    expect(report.recurringImports).toHaveLength(1);
    expect(report.recurringImports[0]).toMatchObject({
      archivingCode: "NEW",
      donorId: 10,
      templateId: 1,
      amountCents: 3000,
    });
  });

  it("splits a payment by the newest template, even when an older one has its amount", () => {
    const tenEuros = template({
      id: 4,
      datetime: "2026-02-01T00:00:00Z",
      amount: 1000,
      orgSplit: [{ organizationInternalId: "ORG-B", amount: 1000 }],
    });
    const fiftyEuros = template({
      id: 5,
      datetime: "2026-03-01T00:00:00Z",
      amount: 5000,
      orgSplit: [
        { organizationInternalId: "ORG-A", amount: 4000 },
        { organizationInternalId: "ORG-C", amount: 1000 },
      ],
    });
    const report = categorizeStatement(
      baseInput({
        transactions: [txn({ archivingCode: "NEW", amountCents: 1000 })],
        donorsByCode: new Map<string, DonorTemplates>([
          ["39001010001", { donorId: 10, templates: [fiftyEuros, tenEuros] }],
        ]),
      }),
    );
    expect(report.recurringImports[0]).toMatchObject({
      templateId: 5,
      amountCents: 1000,
      orgDonations: [
        { organizationInternalId: "ORG-A", amountCents: 800 },
        { organizationInternalId: "ORG-C", amountCents: 200 },
      ],
    });
  });

  it("routes card payouts to their own bucket", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({
            archivingCode: "P",
            counterpartyName: "Montonio Finance UAB",
            description: "Card payout abc123",
            amountCents: 29263,
          }),
        ],
      }),
    );
    expect(report.cardPayouts).toHaveLength(1);
    expect(report.recurringImports).toHaveLength(0);
  });

  it("known donor with no template → needs a decision, not an import", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [txn({ archivingCode: "Q" })],
        donorsByCode: new Map([
          ["39001010001", { donorId: 10, templates: [] }],
        ]),
      }),
    );
    expect(report.recurringImports).toHaveLength(0);
    expect(report.needsDecision).toHaveLength(1);
    expect(report.needsDecision[0].reason).toMatch(/no recurring template/);
  });

  it("donation-like Selgitus from an unknown sender → needs a decision", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({
            archivingCode: "R",
            idOrRegCode: "99999999999",
            description: "Anneta Targalt annetus",
          }),
        ],
      }),
    );
    expect(report.needsDecision).toHaveLength(1);
    expect(report.notADonation).toHaveLength(0);
  });

  it("everything else → not a donation", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({
            archivingCode: "S",
            idOrRegCode: "",
            counterpartyName: "Some Foundation",
            description: "Saadud intress",
          }),
        ],
      }),
    );
    expect(report.notADonation).toHaveLength(1);
  });

  it("ignores debit rows and rows with no archiving code", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({ direction: "D", archivingCode: "D1" }),
          txn({ archivingCode: "" }),
        ],
      }),
    );
    expect(report.counts.creditTransactions).toBe(0);
  });

  it("surfaces unplaceable lines (codeless credits, no D/C marker) in notImported", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({ archivingCode: "OK" }),
          txn({
            archivingCode: "",
            entryReference: "900000009",
            counterpartyName: "",
            description: "Saadud intress",
            amountCents: 22,
          }),
          txn({
            direction: "",
            archivingCode: "",
            entryReference: "900000010",
          }),
        ],
      }),
    );
    expect(report.counts.notImported).toBe(2);
    expect(report.notImported.map((n) => n.transaction.description)).toContain(
      "Saadud intress",
    );
    expect(report.notImported.map((n) => n.reason)).toEqual([
      "credit with no archiving code — bank interest or adjustment",
      "line has no debit/credit marker",
    ]);
  });

  it("splits credit lines into allCredits and debit lines into allDebits (both deduped)", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({ archivingCode: "A" }),
          txn({ archivingCode: "A" }), // dupe
          txn({ archivingCode: "B" }),
          txn({ direction: "D", archivingCode: "OUT1" }),
          txn({ direction: "D", archivingCode: "OUT1" }), // dupe
          txn({ direction: "D", archivingCode: "OUT2" }),
          txn({ direction: "D", archivingCode: "" }), // no code, excluded
        ],
        recordedCodes: new Set(["A"]),
      }),
    );
    expect(report.allCredits.map((t) => t.archivingCode).sort()).toEqual([
      "A",
      "B",
    ]);
    expect(report.allDebits.map((t) => t.archivingCode).sort()).toEqual([
      "OUT1",
      "OUT2",
    ]);
    // B, OUT1, OUT2 are not in recordedCodes — all get written on apply
    expect(report.counts.unrecorded).toBe(3);
    expect(report.counts.outgoing).toBe(2);
  });

  it("counts migration stubs ('unimported') as unrecorded even though the code exists", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({ archivingCode: "STUB" }),
          txn({ archivingCode: "NEW" }),
        ],
        recordedCodes: new Set(["STUB"]),
        unimportedCodes: new Set(["STUB"]),
      }),
    );
    // STUB is a stub to overwrite, NEW is brand new — both get written
    expect(report.counts.unrecorded).toBe(2);
  });

  it("counts recorded lines that are missing a direction, apart from new ones and stubs", () => {
    const report = categorizeStatement(
      baseInput({
        transactions: [
          txn({ archivingCode: "OLD" }),
          txn({ direction: "D", archivingCode: "OLDOUT" }),
          txn({ archivingCode: "DONE" }),
          txn({ archivingCode: "STUB" }),
          txn({ archivingCode: "NEW" }),
        ],
        recordedCodes: new Set(["OLD", "OLDOUT", "DONE", "STUB"]),
        unimportedCodes: new Set(["STUB"]),
        undirectedCodes: new Set(["OLD", "OLDOUT", "STUB"]),
      }),
    );
    expect(report.counts.undirected).toBe(2); // OLD, OLDOUT
    expect(report.counts.unrecorded).toBe(2); // STUB, NEW
  });
});
