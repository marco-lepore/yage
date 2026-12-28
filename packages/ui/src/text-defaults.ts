import type { TextStyle } from "@yagejs/renderer";

// ---------------------------------------------------------------------------
// Process-scoped UI default text style (set by UIPlugin.install)
// ---------------------------------------------------------------------------

// When two engines share a page, the most recently installed UIPlugin wins.
let uiDefaultTextStyle: TextStyle | undefined;

/**
 * Store the UI-level default text style. Layered over the renderer-level
 * default (`RendererConfig.defaultTextStyle`) for UI text and generated
 * control labels, so they can use a different font/fill than free-positioned
 * `TextComponent`.
 */
export function setUIDefaultTextStyle(style: TextStyle | undefined): void {
  uiDefaultTextStyle = style ? { ...style } : undefined;
}

/** Current UI-level default text style, if any. */
export function getUIDefaultTextStyle(): TextStyle | undefined {
  return uiDefaultTextStyle;
}

/** Compare top-level style or fit props so a fresh literal from a parent
 * render need not re-split or re-fit a label. A new nested object counts as
 * a change even when it happens to contain the same fields. */
export function sameTextProps<T extends object>(
  a: T | undefined,
  b: T | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a) as (keyof T)[];
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key])
  );
}
