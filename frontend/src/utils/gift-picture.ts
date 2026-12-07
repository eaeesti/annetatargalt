/*
 * What the routes that draw a gift's pictures for its email answer with:
 * the picture, kept for good, or why there's none, kept nowhere, so that
 * a mail proxy asks again later.
 */

/** Drawn at twice its size, for sharp screens. */
export const SCALE = 2;

/** A picture as a PNG, for browsers and mail proxies to keep for good. */
export const png = (picture: ArrayBuffer) =>
  new Response(picture, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });

/** No such picture: not one to keep, as it may be one some day. */
export const notFound = () =>
  new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

/** The backend couldn't say what to draw: to be asked again. */
export const unavailable = () =>
  new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
