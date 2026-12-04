import { Anchor } from "../types.js";

/**
 * Where each `Anchor` sits on a box, as fractions of its width (`x`) and
 * height (`y`): 0 is the left or top edge, 0.5 the middle, 1 the right or
 * bottom edge. Every placement by anchor reads this one table.
 */
const FRACTIONS: Record<Anchor, { readonly x: number; readonly y: number }> = {
  [Anchor.TopLeft]: { x: 0, y: 0 },
  [Anchor.TopCenter]: { x: 0.5, y: 0 },
  [Anchor.TopRight]: { x: 1, y: 0 },
  [Anchor.CenterLeft]: { x: 0, y: 0.5 },
  [Anchor.Center]: { x: 0.5, y: 0.5 },
  [Anchor.CenterRight]: { x: 1, y: 0.5 },
  [Anchor.BottomLeft]: { x: 0, y: 1 },
  [Anchor.BottomCenter]: { x: 0.5, y: 1 },
  [Anchor.BottomRight]: { x: 1, y: 1 },
};

/** The point an `Anchor` names on a box, as fractions of its size. */
export function anchorFractions(anchor: Anchor): {
  readonly x: number;
  readonly y: number;
} {
  return FRACTIONS[anchor];
}
