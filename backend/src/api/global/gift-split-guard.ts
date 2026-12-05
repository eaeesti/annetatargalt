import type { Core } from "@strapi/strapi";
import { errors } from "@strapi/utils";
import { isRecord } from "../../utils/narrow";

const UID = "api::global.global";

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
