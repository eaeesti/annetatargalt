import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * A row's id, signed, for a link that stands in for logging in: whoever has
 * the link can do what it's for (`purpose`) with that row and nothing else.
 *
 * The secret is the app's own key, so a new key breaks the links already
 * sent.
 */
function signature(purpose: string, id: number, secret: string): string {
  // 22 characters of base64url are 132 bits, plenty for a link nobody can guess.
  return createHmac("sha256", secret)
    .update(`${purpose}:${id}`)
    .digest("base64url")
    .slice(0, 22);
}

export function signedIdToken(
  purpose: string,
  id: number,
  secret: string,
): string {
  return `${id}.${signature(purpose, id, secret)}`;
}

/** The id a token is for, or null when it isn't one of ours for `purpose`. */
export function idFromSignedToken(
  purpose: string,
  token: unknown,
  secret: string,
): number | null {
  if (typeof token !== "string") return null;
  const match = /^(\d{1,9})\.([\w-]{22})$/.exec(token);
  if (!match) return null;
  const id = Number(match[1]);
  const expected = Buffer.from(signature(purpose, id, secret));
  const given = Buffer.from(match[2] ?? "");
  return expected.length === given.length && timingSafeEqual(expected, given)
    ? id
    : null;
}
