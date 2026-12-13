import { useEffect, useRef } from "react";

/** One thing a form's step can wait for, as its hint and its analytics name it */
export interface Needed {
  /** Its name in analytics: snake_case, the same in both languages */
  field: string;
  /** Still holding the step up */
  blocking: boolean;
  /** Nothing given yet, as opposed to something given that won't do */
  empty: boolean;
  /** How the hint under the step's button names it, if it does */
  label: string | null;
}

/** A field typed in, empty while it holds only spaces */
export function typed(
  field: string,
  blocking: boolean,
  value: string,
  label: string | null,
): Needed {
  return { field, blocking, empty: !value.trim(), label };
}

/**
 * What a step still waits for, by its fields' analytics names, comma
 * separated in the order the step asks ("none" for none): those not given
 * yet, and those given that won't do. Never what was typed.
 */
export function unfinished(needed: Needed[]) {
  const fields = (empty: boolean) =>
    needed
      .filter((need) => need.blocking && need.empty === empty)
      .map(({ field }) => field)
      .join(",") || "none";
  return { missing: fields(true), invalid: fields(false) };
}

/**
 * Calls report each time the visitor switches away from the page or closes
 * it; report itself decides whether there's anything to say (a form
 * started and not sent). Switching away is the last moment a phone's
 * browser surely lets a page send anything, so it can't wait to see whether
 * they come back: one who does, and leaves again, is reported again, so
 * only a visit's last report, in a visit that sent nothing, is where it was
 * left. Going on to another of the site's pages isn't counted: the form
 * also unmounts when it's only made anew in place, as for another link's.
 */
export function useWhenLeft(report: () => void) {
  const latest = useRef(report);
  useEffect(() => {
    latest.current = report;
  });
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") latest.current();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, []);
}
