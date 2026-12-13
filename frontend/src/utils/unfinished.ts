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
 * Calls report when the visitor switches away from the page or closes it,
 * the last moment a phone's browser surely lets it send anything: once each
 * time active turns true, which is while a form is started and not sent.
 */
export function useWhenLeft(active: boolean, report: () => void) {
  const latest = useRef(report);
  useEffect(() => {
    latest.current = report;
  });
  useEffect(() => {
    if (!active) return;
    const onHidden = () => {
      if (document.visibilityState !== "hidden") return;
      document.removeEventListener("visibilitychange", onHidden);
      latest.current();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [active]);
}
