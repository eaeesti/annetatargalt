import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Core } from "@strapi/strapi";
import { donationsRepository } from "../../../../../db/repositories";

const publishedCampaignDates = vi.hoisted(() => vi.fn());
vi.mock("../../../../../strapi-internals", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  publishedCampaignDates,
}));

const { default: serviceFactory } = await import("../donation");

const service = serviceFactory({
  // oxlint-disable-next-line typescript/consistent-type-assertions
  strapi: {
    documents: () => ({
      findFirst: async () => ({
        tipOrganizationInternalId: "platform",
        externalOrganizationInternalId: "elsewhere",
      }),
    }),
  } as unknown as Core.Strapi,
});

describe("a campaign section's sum", () => {
  const sumInRange = vi.spyOn(
    donationsRepository,
    "sumFinalizedDonationsInRange",
  );

  beforeEach(() => {
    vi.clearAllMocks();
    sumInRange.mockResolvedValue(123_400);
  });

  it("counts between the section's dates, as the site's other sums count", async () => {
    const startDate = new Date("2026-11-30T22:00:00.000Z");
    const endDate = new Date("2026-12-31T21:59:00.000Z");
    publishedCampaignDates.mockResolvedValue({ startDate, endDate });

    expect(await service.sumOfCampaignDonations(5)).toBe(123_400);
    expect(publishedCampaignDates).toHaveBeenCalledWith(expect.anything(), 5);
    expect(sumInRange).toHaveBeenCalledWith({
      dateFrom: startDate,
      dateTo: endDate,
      excludeOrganizationInternalIds: ["platform", "elsewhere"],
      externalDonation: false,
    });
  });

  // A draft's, an unpublished page's, another kind of section's, or one
  // without both dates: nothing that would let anyone choose the range.
  it("is null for anything but a published campaign with both dates", async () => {
    publishedCampaignDates.mockResolvedValue(null);

    expect(await service.sumOfCampaignDonations(5)).toBeNull();
    expect(sumInRange).not.toHaveBeenCalled();
  });
});
