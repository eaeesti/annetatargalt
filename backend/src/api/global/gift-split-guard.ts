import type { Core } from "@strapi/strapi";
import { errors } from "@strapi/utils";
import { DEFAULT_LOCALE } from "../../utils/locale";
import { isRecord } from "../../utils/narrow";
import { strapiTable } from "../../strapi-internals";

const UID = "api::global.global";
const ORGANIZATION = "api::organization.organization";

/**
 * The default gift split a save of the site's settings gives, as whole
 * percents of 100: null when the save doesn't give one.
 */
export function savedGiftSplit(
  data: unknown,
): { organizationInternalId: string; amount: number }[] | null {
  if (!isRecord(data) || !Array.isArray(data.giftDefaultSplit)) return null;
  return data.giftDefaultSplit.filter(isRecord).map((share) => ({
    organizationInternalId:
      typeof share.organizationInternalId === "string"
        ? share.organizationInternalId.trim()
        : "",
    amount: Number(share.percent),
  }));
}

/**
 * Refuses saving the site's settings with a default gift split the gift
 * form can't use: an organization that isn't on the site or isn't active,
 * or percents that don't add up to 100. Without one, the site has no gifts.
 */
export function requireUsableGiftSplit(strapi: Core.Strapi): void {
  strapi.documents.use(async (context, next) => {
    if (
      context.uid === UID &&
      (context.action === "create" || context.action === "update")
    ) {
      const split = savedGiftSplit(
        "data" in context.params ? context.params.data : undefined,
      );
      if (split && split.length > 0) {
        const checked: { valid: boolean; reason?: string } = await strapi
          .plugin("donations")
          .service("donation")
          .validateOrganizationAmounts(split, 100);
        if (!checked.valid) {
          throw new errors.ValidationError(
            `The gifts' default split can't be used (${checked.reason ?? "invalid"}): each organization in it has to be on the site and active, and the percents have to add up to 100.`,
          );
        }
      }
    }
    return next();
  });
}

/** The organizations in the gifts' default split now, by internalId. */
async function splitOrganizations(strapi: Core.Strapi): Promise<Set<string>> {
  const global: unknown = await strapi
    .documents(UID)
    .findFirst({ populate: { giftDefaultSplit: true } });
  return new Set(
    (savedGiftSplit(global) ?? [])
      .map(({ organizationInternalId }) => organizationInternalId)
      .filter(Boolean),
  );
}

/** An organization's row in one language, its draft or published. */
interface OrganizationRow {
  internalId: string | null;
  active: boolean | null;
  publishedAt: unknown;
}

/**
 * Whether an action on an organization takes the one with `internalId` off
 * what the gifts can use, its published row in the default language:
 * deleting or unpublishing that, or saving or publishing it inactive or
 * with another internalId. Neither of those is translated, so a change in
 * any language is one in all; a translation itself can go.
 */
export function takesOffSplit(
  action: string,
  params: unknown,
  rows: OrganizationRow[],
  internalId: string,
): boolean {
  if (!isRecord(params)) return false;
  const { data, locale } = params;
  switch (action) {
    case "delete":
    case "unpublish":
      // No locale is the default one
      return (
        !locale ||
        locale === "*" ||
        locale === DEFAULT_LOCALE ||
        (Array.isArray(locale) && locale.includes(DEFAULT_LOCALE))
      );
    case "update":
      return (
        isRecord(data) &&
        // Cleared is off too, as the donation form reads it
        (("active" in data && data.active !== true) ||
          (typeof data.internalId === "string" &&
            data.internalId !== internalId))
      );
    case "publish":
      // What's published is the draft, which may have been saved so before
      // the organization was in the split
      return rows.some(
        (row) =>
          !row.publishedAt &&
          (row.active !== true || row.internalId !== internalId),
      );
    default:
      return false;
  }
}

/**
 * Refuses taking an organization in the gifts' default split off the site
 * (see takesOffSplit), which would have every gift whose recipient chooses
 * refused: it comes out of the split first, in the site's settings.
 */
export function requireSplitOrganizationsKept(strapi: Core.Strapi): void {
  strapi.documents.use(async (context, next) => {
    const { action, params } = context;
    if (
      context.uid === ORGANIZATION &&
      ["delete", "unpublish", "update", "publish"].includes(action) &&
      "documentId" in params &&
      typeof params.documentId === "string"
    ) {
      const rows = await strapiTable<OrganizationRow>(
        strapi,
        ORGANIZATION,
      ).findMany({
        where: { documentId: params.documentId },
        select: ["internalId", "active", "publishedAt"],
      });
      const inSplit = await splitOrganizations(strapi);
      const kept = [
        ...new Set(rows.map(({ internalId }) => internalId)),
      ].filter(
        (id): id is string =>
          typeof id === "string" &&
          inSplit.has(id) &&
          takesOffSplit(action, params, rows, id),
      );
      if (kept.length > 0) {
        throw new errors.ValidationError(
          `${kept.join(", ")} is in the gifts' default split, in the site's settings: take it out of the split there first.`,
        );
      }
    }
    return next();
  });
}
