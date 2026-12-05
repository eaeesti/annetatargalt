import type { Core } from "@strapi/strapi";
import type { Context } from "koa";
import { auditLog } from "../utils/audit-log";
import { idOf } from "../../../../utils/narrow";

export default ({ strapi }: { strapi: Core.Strapi }) => {
  const service = () => strapi.plugin("donations").service("gift");
  return {
    /** The gifts the team is to call about, by day. */
    async calls(ctx: Context) {
      const calls = await service().callsToMake();
      await auditLog(ctx, "gifts.calls");
      return ctx.send({ data: calls });
    },

    /** A call made: its gift leaves the list, and its number is deleted. */
    async called(ctx: Context) {
      const id = idOf(ctx.params.id);
      if (!id) return ctx.badRequest("Invalid gift ID");
      if (!(await service().markCalled(id))) {
        return ctx.notFound("No call to make for this gift");
      }
      await auditLog(ctx, "gifts.called", String(id));
      return ctx.send({ ok: true });
    },
  };
};
