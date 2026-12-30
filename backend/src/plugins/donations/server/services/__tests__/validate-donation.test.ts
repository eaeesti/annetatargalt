import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Core } from "@strapi/strapi";
import serviceFactory from "../donation";

const findMany = vi.fn();
const findBank = vi.fn();
const service = serviceFactory({
  // The validation reads only the organizations and the banks from Strapi.
  // oxlint-disable-next-line typescript/consistent-type-assertions
  strapi: {
    documents: () => ({ findMany }),
    db: { query: () => ({ findOne: findBank }) },
  } as unknown as Core.Strapi,
});

function donation(
  amounts: { organizationInternalId: string; amount: number }[],
) {
  return {
    firstName: "Test",
    lastName: "Donor",
    email: "test@example.org",
    amount: amounts.reduce((sum, { amount }) => sum + amount, 0),
    type: "onetime",
    paymentMethod: "paymentInitiation",
    amounts,
  };
}

describe("validateDonation's organizations", () => {
  beforeEach(() => {
    findMany.mockReset();
    findMany.mockResolvedValue([
      { id: 1, internalId: "org-a", active: true },
      { id: 2, internalId: "org-b", active: true },
      { id: 3, internalId: "org-c", active: false },
    ]);
  });

  it("checks all of a donation's organizations in one query", async () => {
    const result = await service.validateDonation(
      donation([
        { organizationInternalId: "org-a", amount: 1000 },
        { organizationInternalId: "org-b", amount: 500 },
      ]),
    );

    expect(result).toEqual({ valid: true });
    expect(findMany).toHaveBeenCalledOnce();
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({
      filters: { internalId: { $in: ["org-a", "org-b"] } },
    });
  });

  it("refuses an organization that isn't active, or doesn't exist", async () => {
    for (const internalId of ["org-c", "org-x"]) {
      const result = await service.validateDonation(
        donation([
          { organizationInternalId: "org-a", amount: 1000 },
          { organizationInternalId: internalId, amount: 500 },
        ]),
      );
      expect(result).toEqual({
        valid: false,
        reason: `Not a valid organization: ${internalId}`,
      });
    }
  });

  it("refuses a list longer than the form could send, before asking Strapi", async () => {
    const result = await service.validateDonation(
      donation(
        Array.from({ length: 51 }, () => ({
          organizationInternalId: "org-a",
          amount: 100,
        })),
      ),
    );

    expect(result).toEqual({
      valid: false,
      reason: "Invalid organization amounts",
    });
    expect(findMany).not.toHaveBeenCalled();
  });
});

describe("validateDonation's bank", () => {
  beforeEach(() => {
    findMany.mockReset();
    findMany.mockResolvedValue([{ id: 1, internalId: "org-a", active: true }]);
    findBank.mockReset();
    findBank.mockImplementation(async ({ where }) =>
      where.bank === "Listed bank" ? { id: 1 } : null,
    );
  });

  /** A standing order with the bank a request gave, whatever it is. */
  function validateBank(bank: unknown) {
    const request: ReturnType<typeof donation> & { bank?: string } = {
      ...donation([{ organizationInternalId: "org-a", amount: 1000 }]),
      type: "recurring",
    };
    return service.validateDonation(Object.assign(request, { bank }));
  }

  it("takes a bank with a link, 'other' and none, without asking Strapi", async () => {
    for (const bank of ["swedbank", "lhv", "seb", "other", "", null]) {
      expect(await validateBank(bank)).toEqual({ valid: true });
    }
    expect(await validateBank(undefined)).toEqual({ valid: true });
    expect(findBank).not.toHaveBeenCalled();
  });

  it("takes a bank listed in Strapi", async () => {
    expect(await validateBank("Listed bank")).toEqual({ valid: true });
  });

  it("refuses any other text", async () => {
    for (const bank of ["<img src=x>", "Swedbank", "listed"]) {
      expect(await validateBank(bank)).toEqual({
        valid: false,
        reason: "Invalid bank",
      });
    }
  });

  it("refuses what isn't text, before asking Strapi", async () => {
    for (const bank of [{ $ne: "x" }, ["lhv"], 1, false]) {
      expect(await validateBank(bank)).toEqual({
        valid: false,
        reason: "Invalid bank",
      });
    }
    expect(findBank).not.toHaveBeenCalled();
  });
});
