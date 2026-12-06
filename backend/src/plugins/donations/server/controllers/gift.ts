import type { Core } from "@strapi/strapi";
import type { Context } from "koa";
import {
  FixedWindowLimiter,
  isInternalAddress,
} from "../../../../utils/rate-limiter";
import { isRecord } from "../../../../utils/narrow";

const WINDOW_MS = 10 * 60 * 1000;

// The preview is asked for as the donor types, a few times a minute at most;
// opening a gift and choosing are a few times per gift. Well over what a
// person needs, well under what a script wants: guessing a gift's token is
// hopeless anyway, but each request reads the CMS.
const previews = new FixedWindowLimiter(200, WINDOW_MS);
const opens = new FixedWindowLimiter(60, WINDOW_MS);
const choices = new FixedWindowLimiter(20, WINDOW_MS);

/**
 * Whether the request is within its limit, counting it. Behind a proxy that
 * hides visitors' addresses there's no key, and nothing is limited (see
 * isInternalAddress).
 */
function allowed(ctx: Context, limiter: FixedWindowLimiter): boolean {
  const ip = ctx.request.ip;
  return isInternalAddress(ip) || limiter.tryConsume(ip);
}

const TOO_MANY = { error: "Too many requests from here. Try again later." };

export default ({ strapi }: { strapi: Core.Strapi }) => {
  const service = () => strapi.plugin("donations").service("gift");
  return {
    /**
     * What the form offers and allows: the wrapping papers, which the
     * recipient's page draws too, and the limits it checks. And the colours
     * the site draws bows in.
     */
    async options(ctx: Context) {
      try {
        return ctx.send(await service().options());
      } catch (error) {
        strapi.log.error(`The gift options couldn't be read: ${String(error)}`);
        return ctx.internalServerError("The gift options couldn't be read");
      }
    },

    /** The gift's email as the form has it so far. */
    async preview(ctx: Context) {
      if (!allowed(ctx, previews)) return ctx.send(TOO_MANY, 429);
      try {
        return ctx.send(await service().preview(ctx.request.body));
      } catch (error) {
        strapi.log.error(`A gift's preview failed: ${String(error)}`);
        return ctx.badRequest("The preview couldn't be made");
      }
    },

    /**
     * A gift for its page, with the token from its link in the body. A
     * failure is the server's, which the page tries again after.
     */
    async open(ctx: Context) {
      if (!allowed(ctx, opens)) return ctx.send(TOO_MANY, 429);
      const body: unknown = ctx.request.body;
      let view;
      try {
        view = await service().open(isRecord(body) ? body.token : null);
      } catch (error) {
        strapi.log.error(`A gift couldn't be opened: ${String(error)}`);
        return ctx.internalServerError("The gift couldn't be opened");
      }
      if (!view) return ctx.notFound("No such gift");
      // Its names and message were deleted, a while after it was done with
      if (view === "gone") {
        return ctx.send({ error: "This gift's page was deleted" }, 410);
      }
      return ctx.send({ gift: view });
    },

    /** The recipient's choice of where their gift goes. */
    async choose(ctx: Context) {
      if (!allowed(ctx, choices)) return ctx.send(TOO_MANY, 429);
      const body: unknown = ctx.request.body;
      let result;
      try {
        result = await service().choose(
          isRecord(body) ? body.token : null,
          isRecord(body) ? body.amounts : null,
        );
      } catch (error) {
        strapi.log.error(`A gift's choice failed: ${String(error)}`);
        return ctx.internalServerError("The choice couldn't be made");
      }
      if (result === null) return ctx.notFound("No such gift");
      if (result === false) {
        return ctx.badRequest("Where this gift goes can't be chosen");
      }
      return ctx.send({ gift: result });
    },
  };
};
