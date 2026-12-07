/*
 * The wrapped box's picture, which gifts' emails show and the site draws
 * (utils/gift-box-image): its size and where it is.
 */

/**
 * Which drawing of the box this is, in its pictures' addresses: browsers
 * and mail proxies keep a picture for good, so a new drawing needs new
 * addresses. Raise it, and the backend's (BOX_VERSION in its
 * utils/gift-email), whenever the drawing changes.
 */
export const BOX_VERSION = 1;

/** Its size, in pixels: the backend's, as wide as the email's card */
export const BOX_WIDTH = 600;
export const BOX_HEIGHT = 240;

/** The path of the box's picture in the paper with this key (see options). */
export function boxPath(key: string): string {
  return `/api/gift/box/${BOX_VERSION}/${key}`;
}
