import { useSyncExternalStore } from "react";

const neverChanges = () => () => {};

/**
 * False while React hydrates HTML the server rendered, which can't have
 * what's kept in the visitor's browser; true from then on, and from the
 * start on a page opened within the site.
 */
export function useInBrowser() {
  return useSyncExternalStore(
    neverChanges,
    () => true,
    () => false,
  );
}
