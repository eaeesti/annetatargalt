import { CheckCircleIcon } from "@heroicons/react/20/solid";
import { Fragment } from "react";
import { classes } from "@/utils/react";

interface GiftStepsProps {
  titles: (string | null)[];
  current: number;
  /** Back to a step done already */
  goTo: (step: number) => void;
  label: string;
}

/**
 * The form's steps in a row, each a bullet and its name: a ticked circle
 * for one done, which takes the donor back to it, a dot with a halo for the
 * one they're on, and a small grey dot for those to come, joined by a line.
 * Dots, not rings: a ring looks like a radio button to click.
 */
export default function GiftSteps({
  titles,
  current,
  goTo,
  label,
}: GiftStepsProps) {
  return (
    <nav aria-label={label}>
      <ol className="flex items-center gap-2 sm:gap-3">
        {titles.map((title, step) => {
          const done = step < current;
          const here = step === current;
          const bullet = (
            <span
              aria-hidden={true}
              className="relative flex size-5 flex-none items-center justify-center"
            >
              {done ? (
                <CheckCircleIcon className="size-full text-primary-600 group-hover:text-primary-800" />
              ) : here ? (
                <>
                  <span className="absolute size-4 rounded-full bg-primary-200" />
                  <span className="relative block size-2 rounded-full bg-primary-600" />
                </>
              ) : (
                <span className="size-2 rounded-full bg-slate-300" />
              )}
            </span>
          );
          const name = (
            <span
              className={classes(
                done
                  ? "text-slate-700 group-hover:text-slate-900"
                  : here
                    ? "text-primary-700"
                    : "text-slate-500",
                // On two lines on a narrow screen, never past its edge
                "min-w-0 text-sm leading-tight font-medium",
              )}
            >
              {title}
            </span>
          );
          return (
            <Fragment key={step}>
              {step > 0 && (
                <li
                  aria-hidden={true}
                  className={classes(
                    done || here ? "bg-primary-600" : "bg-slate-200",
                    "h-0.5 min-w-3 flex-1",
                  )}
                />
              )}
              <li aria-current={here ? "step" : undefined} className="min-w-0">
                {done ? (
                  <button
                    type="button"
                    onClick={() => goTo(step)}
                    className="group flex max-w-full cursor-pointer items-center gap-2 text-left"
                  >
                    {bullet}
                    {name}
                  </button>
                ) : (
                  <span className="flex min-w-0 items-center gap-2">
                    {bullet}
                    {name}
                  </span>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
