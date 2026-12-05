import type { Core } from "@strapi/strapi";

/**
 * How often each backend process looks for gifts that are due: every
 * minute, or as GIFT_TICK_MS says, for the end-to-end tests' stack.
 */
const TICK_EVERY_MS = Number(process.env.GIFT_TICK_MS) || 60 * 1000;

/** How long shutting down waits for a go that's under way. */
const STOP_WAIT_MS = 10 * 1000;

let ticking: ReturnType<typeof setInterval> | undefined;
let current: Promise<void> | null = null;
let stopping = false;

/**
 * Sends gifts' emails when they're due, reminds recipients to choose, and
 * settles the gifts whose recipients didn't (GiftService.tick). Every
 * process does, the database deciding which takes which gift.
 *
 * Only in production, or where GIFT_TICK_MS asks for it, as in the
 * end-to-end tests' stack: a copy of production's database, with gifts
 * still to send, would otherwise have a backend in development email their
 * recipients.
 */
export default ({ strapi }: { strapi: Core.Strapi }) => {
  if (process.env.NODE_ENV !== "production" && !process.env.GIFT_TICK_MS) {
    return;
  }
  stopping = false;
  ticking = setInterval(() => {
    // One go at a time: a slow one isn't overtaken by the next.
    if (current || stopping) return;
    current = strapi
      .plugin("donations")
      .service("gift")
      .tick(new Date(), () => stopping)
      .catch((error: unknown) => {
        strapi.log.error(
          `Gifts that were due weren't handled: ${String(error)}`,
        );
      })
      .finally(() => {
        current = null;
      });
  }, TICK_EVERY_MS);
  ticking.unref();
};

/**
 * On shutting down, starts no more goes, and lets the one under way finish
 * the email it's sending, for a while: it takes no more after it.
 */
export async function stopGifts(): Promise<void> {
  stopping = true;
  clearInterval(ticking);
  if (!current) return;
  await Promise.race([
    current,
    new Promise((resolve) => setTimeout(resolve, STOP_WAIT_MS)),
  ]);
}
