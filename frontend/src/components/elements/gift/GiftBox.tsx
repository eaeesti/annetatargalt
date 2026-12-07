import { useEffect, useRef } from "react";
import { classes } from "@/utils/react";
import type { GiftWrapper } from "@/utils/gift";
import { RIBBON } from "@/utils/gift-bow";
import {
  BOW_TOP,
  ROW,
  ROWS,
  ROWS_ABOVE_RIBBON,
  patternShapes,
  shapePaint,
} from "@/utils/gift-paper";
import Bow from "./Bow";

const HEIGHT = ROWS * ROW;
/** The pattern's width, wider than any box: centred on it, cut to it */
const PATTERN_WIDTH = 1200;

interface GiftBoxProps {
  wrapper: GiftWrapper;
  /** Opening: it shakes, then pops (see SHAKE_MS and POP_MS). */
  opened: boolean;
  className?: string;
}

/** How long the box shakes when it's opened, and then pops. */
export const SHAKE_MS = 700;
export const POP_MS = 300;

/** The shake: a wiggle that grows and settles, in degrees. */
const WIGGLE = [0, -7, 7, -6, 6, -3, 0];

/**
 * The wrapped box, seen from above, as the email's picture has it: the
 * paper and its pattern (utils/gift-paper), the ribbons crossing, and the
 * bow on the crossing. When it's
 * opened, it shakes twice and pops (the page adds the confetti); without
 * motion, it only fades.
 */
export default function GiftBox({ wrapper, opened, className }: GiftBoxProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = box.current;
    if (!opened || !element) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pop = () =>
      element.animate(
        [
          { transform: "scale(1)", opacity: 1 },
          { transform: still ? "scale(1)" : "scale(1.15)", opacity: 0 },
        ],
        { duration: POP_MS, easing: "ease-out", fill: "forwards" },
      );
    if (still) {
      pop();
      return;
    }
    const shake = element.animate(
      WIGGLE.map((degrees) => ({ transform: `rotate(${degrees}deg)` })),
      { duration: SHAKE_MS, easing: "ease-in-out" },
    );
    shake.onfinish = pop;
    return () => shake.cancel();
  }, [opened]);

  return (
    <div
      ref={box}
      className={classes(
        "relative overflow-hidden rounded-xl shadow-lg",
        className,
      )}
      style={{ height: HEIGHT, background: wrapper.paper }}
      aria-hidden={true}
    >
      <svg
        className="absolute top-0 left-1/2 max-w-none -translate-x-1/2"
        width={PATTERN_WIDTH}
        height={HEIGHT}
        viewBox={`0 0 ${PATTERN_WIDTH} ${HEIGHT}`}
      >
        {patternShapes(wrapper, PATTERN_WIDTH, HEIGHT).map((shape, i) => (
          <path key={i} d={shape.d} {...shapePaint(shape)} />
        ))}
      </svg>
      <div
        className="absolute inset-y-0 left-1/2 -translate-x-1/2"
        style={{ width: RIBBON, background: wrapper.ribbon }}
      />
      <div
        className="absolute inset-x-0"
        style={{
          top: ROWS_ABOVE_RIBBON * ROW,
          height: RIBBON,
          background: wrapper.ribbon,
        }}
      />
      <Bow
        ribbon={wrapper.ribbon}
        className="absolute left-1/2 -translate-x-1/2"
        style={{ top: BOW_TOP }}
      />
    </div>
  );
}
