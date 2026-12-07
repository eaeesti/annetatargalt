import { describe, it, expect, vi } from "vitest";
import type { Core } from "@strapi/strapi";
import {
  requireSplitOrganizationsKept,
  requireUsableGiftSplit,
  savedGiftSplit,
} from "../gift-split-guard";

type Middleware = (
  context: { uid: string; action: string; params: Record<string, unknown> },
  next: () => Promise<unknown>,
) => Promise<unknown>;

/** The guard, with organizations only "fund" and "us" on the site and active. */
function guard() {
  let middleware: Middleware | undefined;
  const validate = vi.fn(
    async (
      amounts: { organizationInternalId: string; amount: number }[],
      total: number,
    ) => {
      if (
        amounts.some(
          ({ organizationInternalId }) =>
            !["fund", "us"].includes(organizationInternalId),
        )
      ) {
        return { valid: false, reason: "Invalid organization" };
      }
      return amounts.reduce((sum, { amount }) => sum + amount, 0) === total
        ? { valid: true }
        : { valid: false, reason: "Not 100" };
    },
  );
  requireUsableGiftSplit(
    // oxlint-disable-next-line typescript/consistent-type-assertions
    {
      documents: {
        use: (given: Middleware) => {
          middleware = given;
        },
      },
      plugin: () => ({
        service: () => ({ validateOrganizationAmounts: validate }),
      }),
    } as unknown as Core.Strapi,
  );
  if (!middleware) throw new Error("No middleware");
  const run = middleware;
  const next = vi.fn(async () => "saved");
  const save = (data: unknown, uid = "api::global.global") =>
    run({ uid, action: "update", params: { data } }, next);
  return { save, next, validate };
}

describe("saving the site's settings", () => {
  it("saves a default gift split of active organizations, adding up to 100", async () => {
    const { save, next } = guard();
    await expect(
      save({
        giftDefaultSplit: [
          { organizationInternalId: "fund", percent: 90 },
          { organizationInternalId: " us ", percent: 10 },
        ],
      }),
    ).resolves.toBe("saved");
    expect(next).toHaveBeenCalled();
  });

  it("refuses one with an organization that isn't on the site or active", async () => {
    const { save, next } = guard();
    await expect(
      save({
        giftDefaultSplit: [
          { organizationInternalId: "fund", percent: 90 },
          { organizationInternalId: "gone", percent: 10 },
        ],
      }),
    ).rejects.toThrow("default split can't be used");
    expect(next).not.toHaveBeenCalled();
  });

  it("refuses one that doesn't add up to 100", async () => {
    const { save } = guard();
    await expect(
      save({
        giftDefaultSplit: [{ organizationInternalId: "fund", percent: 90 }],
      }),
    ).rejects.toThrow("add up to 100");
  });

  it("leaves alone a save without a split, and other content", async () => {
    const { save, validate } = guard();
    await expect(save({ giftDefaultSplit: [] })).resolves.toBe("saved");
    await expect(save({ siteName: "Anneta" })).resolves.toBe("saved");
    await expect(
      save(
        { giftDefaultSplit: [{ organizationInternalId: "gone", percent: 1 }] },
        "api::page.page",
      ),
    ).resolves.toBe("saved");
    expect(validate).not.toHaveBeenCalled();
  });

  it("reads the split as the admin sends it", () => {
    expect(
      savedGiftSplit({
        giftDefaultSplit: [
          { id: 3, organizationInternalId: " fund ", percent: "60" },
          "junk",
        ],
      }),
    ).toEqual([{ organizationInternalId: "fund", amount: 60 }]);
    expect(savedGiftSplit({ title: "x" })).toBeNull();
  });
});

const PUBLISHED = "2026-12-01T10:00:00.000Z";

/** Each document's rows: its published one in Estonian, and its draft. */
const ROWS: Record<string, Record<string, unknown>[]> = {
  "doc-fund": [
    { internalId: "fund", active: true, publishedAt: PUBLISHED },
    { internalId: "fund", active: true, publishedAt: null },
  ],
  "doc-other": [{ internalId: "other", active: true, publishedAt: null }],
  // Saved so before "fund" was in the split, and not published yet
  "doc-fund-off": [
    { internalId: "fund", active: true, publishedAt: PUBLISHED },
    { internalId: "fund", active: false, publishedAt: null },
  ],
  "doc-fund-renamed": [
    { internalId: "fund", active: true, publishedAt: PUBLISHED },
    { internalId: "fund-2", active: true, publishedAt: null },
  ],
};

/** The organization guard, with "fund" in the default split, the one saved. */
function organizationGuard() {
  let middleware: Middleware | undefined;
  requireSplitOrganizationsKept(
    // oxlint-disable-next-line typescript/consistent-type-assertions
    {
      documents: Object.assign(
        () => ({
          findFirst: async () => ({
            giftDefaultSplit: [
              { organizationInternalId: "fund", percent: 100 },
            ],
          }),
        }),
        {
          use: (given: Middleware) => {
            middleware = given;
          },
        },
      ),
      db: {
        query: () => ({
          findMany: async ({ where }: { where: { documentId: string } }) =>
            ROWS[where.documentId] ?? [],
        }),
      },
    } as unknown as Core.Strapi,
  );
  if (!middleware) throw new Error("No middleware");
  const run = middleware;
  const next = vi.fn(async () => "done");
  const act = (
    action: string,
    documentId: string,
    { data, locale }: { data?: unknown; locale?: unknown } = {},
  ) =>
    run(
      {
        uid: "api::organization.organization",
        action,
        params: {
          documentId,
          ...(data === undefined ? {} : { data }),
          ...(locale === undefined ? {} : { locale }),
        },
      },
      next,
    );
  return { act, next };
}

describe("taking an organization off the site", () => {
  it("is refused for one in the gifts' default split", async () => {
    const { act, next } = organizationGuard();
    await expect(act("unpublish", "doc-fund")).rejects.toThrow(
      "fund is in the gifts' default split",
    );
    await expect(act("delete", "doc-fund")).rejects.toThrow("default split");
    await expect(act("delete", "doc-fund", { locale: "*" })).rejects.toThrow(
      "default split",
    );
    await expect(
      act("unpublish", "doc-fund", { locale: "et" }),
    ).rejects.toThrow("default split");
    await expect(
      act("update", "doc-fund", { data: { active: false } }),
    ).rejects.toThrow("default split");
    // Cleared, as the admin's Clear button leaves it
    await expect(
      act("update", "doc-fund", { data: { active: null } }),
    ).rejects.toThrow("default split");
    expect(next).not.toHaveBeenCalled();
  });

  it("is refused for giving it another internalId, in any language", async () => {
    const { act, next } = organizationGuard();
    await expect(
      act("update", "doc-fund", {
        data: { internalId: "fund-2" },
        locale: "en",
      }),
    ).rejects.toThrow("default split");
    expect(next).not.toHaveBeenCalled();
  });

  it("is refused for publishing a draft saved inactive or renamed before", async () => {
    const { act, next } = organizationGuard();
    await expect(act("publish", "doc-fund-off")).rejects.toThrow(
      "default split",
    );
    await expect(
      act("publish", "doc-fund-renamed", { locale: "en" }),
    ).rejects.toThrow("default split");
    expect(next).not.toHaveBeenCalled();
  });

  it("goes ahead for one that isn't, a translation, or other changes", async () => {
    const { act, next } = organizationGuard();
    await expect(act("unpublish", "doc-other")).resolves.toBe("done");
    // The gifts check only the default language
    await expect(act("unpublish", "doc-fund", { locale: "en" })).resolves.toBe(
      "done",
    );
    await expect(act("delete", "doc-fund", { locale: "en" })).resolves.toBe(
      "done",
    );
    await expect(
      act("update", "doc-fund", {
        data: { title: "A new name", internalId: "fund", active: true },
      }),
    ).resolves.toBe("done");
    await expect(act("publish", "doc-fund")).resolves.toBe("done");
    expect(next).toHaveBeenCalledTimes(5);
  });
});
