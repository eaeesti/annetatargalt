const OWN = "https://own.invalid";

/**
 * Whether a path is one of this site's pages, not another site's: "//host",
 * "/\host" and the like, with tabs or newlines a browser strips, all lead
 * elsewhere.
 */
export function isOwnPath(path: string) {
  if (!path.startsWith("/")) return false;
  try {
    return new URL(path, OWN).origin === OWN;
  } catch {
    return false;
  }
}
