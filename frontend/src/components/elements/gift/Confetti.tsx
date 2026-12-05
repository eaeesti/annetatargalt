"use client";

import { useEffect, useRef } from "react";

/** How many pieces, and how long they fly at most. */
const PIECES = 46;
const FLIGHT_MS = 1600;

interface ConfettiProps {
  /** Where it bursts from, in the window */
  from: { x: number; y: number };
  colours: string[];
}

/**
 * A burst of confetti from a point, in the gift's colours, that falls away
 * and is gone. Over everything, fixed to the window: what's under it may
 * change meanwhile, as the gift's box gives way to its card. Nothing for
 * someone who's asked for less motion.
 */
export default function Confetti({ from, colours }: ConfettiProps) {
  const burst = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = burst.current;
    if (!element) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const pieces = Array.from(element.children).filter(
      (child) => child instanceof HTMLElement,
    );
    const flights = pieces.map((piece) => {
      const angle = Math.random() * Math.PI * 2;
      const distance = 120 + Math.random() * 140;
      return piece.animate(
        // In full colour most of the way, then fading as it falls
        [
          { transform: "translate(-50%, -50%) rotate(0deg)", opacity: 1 },
          { opacity: 1, offset: 0.7 },
          {
            transform: `translate(${Math.cos(angle) * distance}px, ${Math.sin(angle) * distance + 120}px) rotate(${Math.random() * 720}deg)`,
            opacity: 0,
          },
        ],
        {
          duration: FLIGHT_MS * (0.7 + Math.random() * 0.3),
          easing: "cubic-bezier(.1,.8,.3,1)",
          fill: "forwards",
        },
      );
    });
    return () => flights.forEach((flight) => flight.cancel());
  }, []);

  return (
    <div
      ref={burst}
      aria-hidden={true}
      className="pointer-events-none fixed z-50"
      style={{ left: from.x, top: from.y }}
    >
      {Array.from({ length: PIECES }, (_, i) => (
        <span
          key={i}
          className="absolute h-3 w-2 rounded-xs opacity-0"
          style={{ background: colours[i % colours.length] }}
        />
      ))}
    </div>
  );
}
