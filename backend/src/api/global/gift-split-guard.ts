import type { Core } from "@strapi/strapi";
import { errors } from "@strapi/utils";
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

/**
 * Refuses taking an organization in the gifts' default split off the site,
 * by unpublishing, deactivating or deleting it, which would have every gift
 * whose recipient chooses refused: it comes out of the split first, in the
 * site's settings.
 */
export function requireSplitOrganizationsKept(strapi: Core.Strapi): void {
  strapi.documents.use(async (context, next) => {
    const data: unknown =
      "data" in context.params ? context.params.data : undefined;
    const leaving =
      context.action === "delete" ||
      context.action === "unpublish" ||
      (context.action === "update" && isRecord(data) && data.active === false);
    if (
      context.uid === ORGANIZATION &&
      leaving &&
      "documentId" in context.params &&
      typeof context.params.documentId === "string"
    ) {
      // internalId isn't translated, so every row of the document has it.
      const rows = await strapiTable<{ internalId: string | null }>(
        strapi,
        ORGANIZATION,
      ).findMany({
        where: { documentId: context.params.documentId },
        select: ["internalId"],
      });
      const inSplit = await splitOrganizations(strapi);
      const kept = [
        ...new Set(rows.map(({ internalId }) => internalId)),
      ].filter((id): id is string => typeof id === "string" && inSplit.has(id));
      if (kept.length > 0) {
        throw new errors.ValidationError(
          `${kept.join(", ")} is in the gifts' default split, in the site's settings: take it out of the split there first.`,
        );
      }
    }
    return next();
  });
}
