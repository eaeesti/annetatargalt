import { describe, expect, it } from "vitest";
import {
  canArrive,
  daysAfter,
  estonianNow,
  giftDay,
  giftTokenIn,
  proportionsOfSplit,
  splitByPercent,
  validatePhone,
} from "../gift";

// 5 December 2026, 18:00 in Tallinn
const NOW = new Date("2026-12-05T16:00:00.000Z");

describe("estonianNow", () => {
  it("is Tallinn's day and hour", () => {
    expect(estonianNow(NOW)).toEqual({ date: "2026-12-05", hour: 18 });
    // 23:30 UTC is already the next day there
    expect(estonianNow(new Date("2026-12-05T23:30:00Z")).date).toBe(
      "2026-12-06",
    );
  });
});

describe("daysAfter", () => {
  it("goes over months and years", () => {
    expect(daysAfter("2026-12-30", 3)).toBe("2027-01-02");
  });
});

describe("canArrive", () => {
  it("takes an email from a later hour today to the window's last day", () => {
    expect(canArrive("email", "2026-12-05", 19, 31, NOW)).toBe(true);
    expect(canArrive("email", "2026-12-05", 18, 31, NOW)).toBe(false);
    expect(canArrive("email", "2027-01-04", 9, 31, NOW)).toBe(true);
    expect(canArrive("email", "2027-01-05", 9, 31, NOW)).toBe(false);
    expect(canArrive("email", "", 9, 31, NOW)).toBe(false);
  });

  it("takes a call any time today, but not yesterday", () => {
    expect(canArrive("call", "2026-12-05", 0, 31, NOW)).toBe(true);
    expect(canArrive("call", "2026-12-04", 0, 31, NOW)).toBe(false);
  });
});

describe("splitByPercent", () => {
  it("adds up, the cents left to the largest remainders", () => {
    expect(
      splitByPercent(777, [
        { organizationInternalId: "a", percent: 30 },
        { organizationInternalId: "b", percent: 30 },
        { organizationInternalId: "c", percent: 30 },
        { organizationInternalId: "d", percent: 10 },
      ]).map(({ amount }) => amount),
    ).toEqual([233, 233, 233, 78]);
  });
});

describe("validatePhone", () => {
  it("takes 7 to 15 digits", () => {
    expect(validatePhone("+372 5123 4567")).toBe(true);
    expect(validatePhone("123")).toBe(false);
    expect(validatePhone("call me")).toBe(false);
  });
});

describe("giftTokenIn", () => {
  it("reads the gift's token from a fragment", () => {
    expect(giftTokenIn("#gift=12.abc")).toBe("12.abc");
    expect(giftTokenIn("#token=12.abc")).toBeNull();
    expect(giftTokenIn("")).toBeNull();
  });
});

describe("giftDay", () => {
  it("is numbers in Estonian and words in English", () => {
    const day = new Date("2026-12-24T07:00:00Z");
    expect(giftDay(day, "et")).toBe("24.12.2026");
    expect(giftDay(day, "en")).toBe("24 December");
  });
});

describe("proportionsOfSplit", () => {
  const choices = {
    data: [
      {
        id: 1,
        organizations: [
          { internalId: "fund-a", fund: true },
          { internalId: "org-b", fund: false },
        ],
      },
      { id: 2, organizations: [{ internalId: "fund-c", fund: true }] },
      { id: "support", organizations: [{ internalId: "us", fund: true }] },
    ],
  };

  it("is each cause's share, split between its organizations", () => {
    const proportions = proportionsOfSplit(choices, [
      { organizationInternalId: "fund-a", percent: 40 },
      { organizationInternalId: "org-b", percent: 20 },
      { organizationInternalId: "fund-c", percent: 30 },
      { organizationInternalId: "us", percent: 10 },
    ]);
    expect(proportions.getProportion(1)).toBe(60);
    expect(proportions.getSubProportion(1, "fund-a")).toBe(67);
    expect(proportions.getSubProportion(1, "org-b")).toBe(33);
    expect(proportions.getProportion(2)).toBe(30);
    expect(proportions.getProportion("support")).toBe(10);
    expect(
      proportions
        .calculateAmounts(10, choices)
        .reduce((sum, { amount }) => sum + amount, 0),
    ).toBeCloseTo(10);
  });

  it("leaves a cause out of the split unchosen", () => {
    const proportions = proportionsOfSplit(choices, [
      { organizationInternalId: "fund-c", percent: 100 },
    ]);
    expect(proportions.chosenKeys()).toEqual([2]);
  });
});
