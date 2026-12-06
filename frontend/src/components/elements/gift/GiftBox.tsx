import { useEffect, useRef } from "react";
import { classes } from "@/utils/react";
import type { GiftWrapper } from "@/utils/gift";
import {
  BOW_HEIGHT,
  BOW_WIDTH,
  RIBBON,
  RIBBON_ACROSS_TOP,
  bowDataUrl,
} from "@/utils/gift-bow";

/**
 * A row of the pattern, and the box's rows, as the email lays them out:
 * above the ribbon across, under it (hidden) and below it.
 */
const ROW = 24;
const ROWS_ABOVE_RIBBON = 4;
const ROWS = 10;
/** Where the bow's picture starts: the ribbon across is its own way down. */
const BOW_TOP = ROWS_ABOVE_RIBBON * ROW - RIBBON_ACROSS_TOP;
const HEIGHT = ROWS * ROW;
/**
 * The pattern's grid, as the email's (backend utils/gift-email.ts): each
 * character in a cell this wide, enough to fill half the box.
 */
const CELL = 14;
const CELLS = 26;

interface PatternRowProps {
  wrapper: GiftWrapper;
  row: string;
  side: "left" | "right";
}

/**
 * A row of the pattern in one half of the box: the email's grid, centred
 * on the box's middle, cell k having character k of the row repeated. The
 * right half fills it outwards from the middle; the left does the same
 * right to left, so the two halves meet as one sheet.
 */
function PatternRow({ wrapper, row, side }: PatternRowProps) {
  const characters = Array.from(row);
  const n = characters.length;
  return (
    <div
      dir={side === "left" ? "rtl" : "ltr"}
      className="overflow-hidden whitespace-nowrap"
      style={{ height: ROW }}
    >
      {Array.from({ length: CELLS }, (_, i) => {
        const k = side === "right" ? i : -1 - i;
        const character = characters[((k % n) + n) % n] ?? " ";
        return (
          <span
            key={i}
            className="inline-block text-center"
            style={{ width: CELL, color: wrapper.inks[character] }}
          >
            {character === " " ? "\u00A0" : `${character}\uFE0E`}
          </span>
        );
      })}
    </div>
  );
}

interface PaperProps {
  wrapper: GiftWrapper;
  /** Which half of the box it fills */
  side: "left" | "right";
}

/** The paper's pattern in one half of the box, all of its rows. */
export function Paper({ wrapper, side }: PaperProps) {
  return (
    <div
      className="overflow-hidden font-[Arial,Helvetica,sans-serif] text-[15px] select-none"
      style={{ height: HEIGHT, lineHeight: `${ROW}px` }}
      aria-hidden={true}
    >
      {wrapper.pattern.length > 0 &&
        Array.from({ length: ROWS }, (_, i) => (
          <PatternRow
            key={i}
            wrapper={wrapper}
            row={wrapper.pattern[i % wrapper.pattern.length] ?? ""}
            side={side}
          />
        ))}
    </div>
  );
}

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
 * The wrapped box, seen from above, as the email draws it: the paper in
 * two halves, the ribbons crossing, and the bow on the crossing. When it's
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

  const half = (side: "left" | "right") => (
    <div
      className={classes(
        "absolute inset-y-0 w-1/2 overflow-hidden",
        side === "left" ? "left-0 rounded-l-xl" : "right-0 rounded-r-xl",
      )}
      style={{ background: wrapper.paper }}
    >
      <Paper wrapper={wrapper} side={side} />
    </div>
  );
  return (
    <div
      ref={box}
      className={classes("relative rounded-xl shadow-lg", className)}
      style={{ height: HEIGHT }}
      aria-hidden={true}
    >
      {half("left")}
      {half("right")}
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
      {/* oxlint-disable-next-line next/no-img-element -- a drawing of our own */}
      <img
        src={bowDataUrl(wrapper.ribbon)}
        width={BOW_WIDTH}
        height={BOW_HEIGHT}
        alt=""
        className="absolute left-1/2 max-w-none -translate-x-1/2"
        style={{ top: BOW_TOP }}
      />
    </div>
  );
}
