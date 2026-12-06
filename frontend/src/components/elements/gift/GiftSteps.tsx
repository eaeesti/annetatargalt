import { CheckIcon } from "@heroicons/react/20/solid";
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
 * The form's steps in a row, each a bullet and its name: a tick for one
 * done, which takes the donor back to it, a ring for the one they're on,
 * and a grey ring for those to come, joined by a line.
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
              className={classes(
                done
                  ? "bg-primary-600 group-hover:bg-primary-800"
                  : here
                    ? "border-2 border-primary-600"
                    : "border-2 border-slate-300",
                "relative flex h-5 w-5 flex-none items-center justify-center rounded-full",
              )}
            >
              {done && (
                <CheckIcon className="h-3.5 w-3.5 text-white" aria-hidden />
              )}
              {here && <span className="h-2 w-2 rounded-full bg-primary-600" />}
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
