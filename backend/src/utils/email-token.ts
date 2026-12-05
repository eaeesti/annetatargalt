import { idFromSignedToken, signedIdToken } from "./signed-id";

/**
 * The token in the link every email to a donor has, to the page where they
 * choose which emails they get: the donor's id, signed, so there's no account
 * to log in to. Whoever has the link can change that donor's emails and
 * nothing else, which is the most a forwarded email should allow.
 *
 * The secret is the app's own key, so a new key breaks the links in the
 * emails already sent.
 */
const PURPOSE = "email-preferences";

export function emailPreferencesToken(donorId: number, secret: string): string {
  return signedIdToken(PURPOSE, donorId, secret);
}

/** The donor a token is for, or null when it isn't one of ours. */
export function donorIdFromToken(
  token: unknown,
  secret: string,
): number | null {
  return idFromSignedToken(PURPOSE, token, secret);
}
