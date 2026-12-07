/** A touch screen without hover gets the folded, finger-sized layout. */
export const TOUCH_QUERY = "(hover: none) and (pointer: coarse)";

/** The live query, or undefined where the DOM has no matchMedia. */
export function touchQuery(): MediaQueryList | undefined {
  return typeof matchMedia === "function" ? matchMedia(TOUCH_QUERY) : undefined;
}
