import type { CSSProperties } from "react";
import { BOW_HEIGHT, BOW_WIDTH, bowShapes } from "@/utils/gift-bow";

interface BowProps {
  /** The ribbon's colour ("#rrggbb"): the bow is a shade darker */
  ribbon: string;
  /** How many times as big to draw it (1 by default) */
  scale?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * The bow, drawn in plain boxes (see utils/gift-bow), BOW_WIDTH ×
 * BOW_HEIGHT, its knot in the middle, 84 pixels down. The page puts it on
 * the box; the email's pictures of it are drawn from it too.
 */
export default function Bow({ ribbon, scale = 1, className, style }: BowProps) {
  return (
    <div
      className={className}
      style={{
        display: "flex",
        width: BOW_WIDTH * scale,
        height: BOW_HEIGHT * scale,
        ...style,
      }}
    >
      {bowShapes(ribbon, scale).map(({ style: shape }, i) => (
        <div key={i} style={shape} />
      ))}
    </div>
  );
}
