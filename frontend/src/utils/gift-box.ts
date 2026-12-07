import { createHash } from "node:crypto";
import type { GiftWrapper } from "./gift";

/*
 * Where the wrapped box's picture is, which gifts' emails show and the
 * site draws (utils/gift-box-image): for the server, which works out the
 * paper's key.
 */

/**
 * Which drawing of the box this is, in its pictures' addresses: browsers
 * and mail proxies keep a picture for good, so a new drawing needs new
 * addresses. Raise it, and the backend's (BOX_VERSION in its
 * utils/gift-email), whenever the drawing changes.
 */
export const BOX_VERSION = 1;

/**
 * A paper's key, in its picture's address: the same for papers that look
 * the same, whatever their ids, as the backend works it out (wrapperKey in
 * its utils/gift-wrappers).
 */
export function wrapperKey({ paper, pattern, inks, ribbon }: GiftWrapper) {
  const sortedInks = Object.entries(inks).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return createHash("sha256")
    .update(JSON.stringify([paper, pattern, sortedInks, ribbon]))
    .digest("hex")
    .slice(0, 16);
}

/** The path of the box's picture in a paper. */
export function boxPath(wrapper: GiftWrapper): string {
  return `/api/gift/box/${BOX_VERSION}/${wrapperKey(wrapper)}`;
}
