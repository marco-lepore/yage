import { devWarn } from "@yagejs/core";
import { CanvasTextMetrics, SplitText, Text } from "pixi.js";
// The live style object a Pixi text holds, not the renderer's `TextStyle`
// options alias: only the instance has `update()`.
import type { TextStyle as TextStyleInstance } from "pixi.js";
import type { DisplayContainer, TextStyle } from "../public-types.js";
import type { RendererFontFace } from "../types.js";

/**
 * The parts of the page's `FontFaceSet` (`document.fonts`) the renderer uses.
 * A page without one (a test run, a worker) has no font loading to follow.
 */
export interface FontFaceSource {
  load(font: string): Promise<readonly { readonly family: string }[]>;
  addEventListener(type: "loadingdone", listener: (event: Event) => void): void;
  removeEventListener(
    type: "loadingdone",
    listener: (event: Event) => void,
  ): void;
}

/** The page's `document.fonts`, or `undefined` where there is none. */
export function pageFontFaces(): FontFaceSource | undefined {
  const doc = (globalThis as { document?: { fonts?: unknown } }).document;
  const fonts = doc?.fonts as Partial<FontFaceSource> | undefined;
  if (
    !fonts ||
    typeof fonts.load !== "function" ||
    typeof fonts.addEventListener !== "function" ||
    typeof fonts.removeEventListener !== "function"
  ) {
    return undefined;
  }
  return fonts as FontFaceSource;
}

/** A family name as the browser compares it: unquoted, trimmed, lower case. */
function normalizeFamily(name: string): string {
  return name
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2")
    .trim()
    .toLowerCase();
}

/**
 * The family names a `fontFamily` style value lists, unquoted and in lower
 * case: the form the `fonts:loaded` event reports. Use it to tell whether a
 * text a game measured itself uses a face that just loaded.
 */
export function fontFamilyNames(
  fontFamily: string | readonly string[],
): string[] {
  // An array entry is one family, as Pixi quotes each entry whole; a string
  // is a CSS family list, split at the commas outside quotes.
  const parts =
    typeof fontFamily === "string" ? splitFamilyList(fontFamily) : fontFamily;
  const names: string[] = [];
  for (const part of parts) {
    const name = normalizeFamily(part);
    if (name !== "") names.push(name);
  }
  return names;
}

/** Split a CSS family list at the commas that sit outside quotes. */
function splitFamilyList(list: string): string[] {
  const parts: string[] = [];
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const char = list[i];
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ",") {
      parts.push(list.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(list.slice(start));
  return parts;
}

/** The families of the faces a `loadingdone` event reports, normalized. */
export function loadedFamilies(event: Event): Set<string> {
  const faces = (event as { fontfaces?: readonly { family?: unknown }[] })
    .fontfaces;
  const families = new Set<string>();
  if (!faces) return families;
  for (const face of faces) {
    if (typeof face.family !== "string") continue;
    const name = normalizeFamily(face.family);
    if (name !== "") families.add(name);
  }
  return families;
}

/**
 * Collect the style of every canvas text under `root` (the root included)
 * whose `fontFamily` names one of `families`: each `Text`, and each canvas
 * `SplitText`, whose own style its re-split measures with. Bitmap and HTML
 * texts draw from their own font data and are left alone.
 */
export function collectStylesUsing(
  root: DisplayContainer,
  families: ReadonlySet<string>,
  into: Set<TextStyleInstance>,
): void {
  const stack: DisplayContainer[] = [root];
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (node.destroyed) continue;
    if (node instanceof Text || node instanceof SplitText) {
      const style = node.style;
      if (
        style &&
        fontFamilyNames(style.fontFamily).some((n) => families.has(n))
      ) {
        into.add(style);
      }
    }
    for (const child of node.children) stack.push(child);
  }
}

/**
 * Make every text drawn with one of `styles` measure and draw again with the
 * faces now loaded. Pixi caches font metrics by font string, so those are
 * cleared; it caches each text's measurements and texture under its style's
 * key, which `update()` changes, so the next frame measures and draws anew.
 */
export function refreshStyles(styles: ReadonlySet<TextStyleInstance>): void {
  CanvasTextMetrics.clearMetrics();
  for (const style of styles) style.update();
}

/** The CSS `font` shorthand `document.fonts.load` takes for `face`. */
function fontShorthand(face: RendererFontFace): string {
  const style = face.style ?? "normal";
  const weight = face.weight ?? "normal";
  const family = face.family.replace(/["\\]/g, "\\$&");
  return `${style} ${String(weight)} 16px "${family}"`;
}

/** The weight strings `TextStyle.fontWeight` takes. */
const WEIGHTS: ReadonlySet<string> = new Set<
  NonNullable<TextStyle["fontWeight"]>
>([
  "normal",
  "bold",
  "bolder",
  "lighter",
  "100",
  "200",
  "300",
  "400",
  "500",
  "600",
  "700",
  "800",
  "900",
]);

/** The styles `TextStyle.fontStyle` takes. */
const STYLES: ReadonlySet<string> = new Set<
  NonNullable<TextStyle["fontStyle"]>
>(["normal", "italic", "oblique"]);

/** How long the install waits for the listed faces before it carries on. */
export const FONT_LOAD_TIMEOUT_MS = 3000;

/** Quote a value for an error message. */
function shown(value: unknown): string {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

/**
 * Validate `RendererConfig.fonts` before anything is created, so a bad entry
 * throws naming the entry instead of failing later in the browser.
 */
export function validateFontFaces(fonts: unknown): void {
  if (fonts === undefined) return;
  if (!Array.isArray(fonts)) {
    throw new Error(
      `RendererPlugin: fonts must be an array of { family, weight?, style? }, got ${typeof fonts}.`,
    );
  }
  fonts.forEach((entry: unknown, i) => {
    const at = `RendererPlugin: fonts[${i}]`;
    if (typeof entry !== "object" || entry === null) {
      throw new Error(
        `${at} must be { family, weight?, style? }, got ${String(entry)}.`,
      );
    }
    const { family, weight, style } = entry as Record<string, unknown>;
    if (typeof family !== "string" || family.trim() === "") {
      throw new Error(
        `${at}.family must be a non-empty font family name, got ${JSON.stringify(family)}.`,
      );
    }
    const weightValid =
      typeof weight === "number"
        ? Number.isFinite(weight) && weight >= 1 && weight <= 1000
        : typeof weight === "string" && WEIGHTS.has(weight);
    if (weight !== undefined && !weightValid) {
      throw new Error(
        `${at}.weight must be a number from 1 to 1000 or a TextStyle fontWeight ("normal", "bold", "bolder", "lighter", "100" to "900"), got ${shown(weight)}.`,
      );
    }
    if (
      style !== undefined &&
      !(typeof style === "string" && STYLES.has(style))
    ) {
      throw new Error(
        `${at}.style must be "normal", "italic" or "oblique", got ${shown(style)}.`,
      );
    }
  });
}

/**
 * Load every face in `fonts` through the page's font set and wait for them,
 * for at most `timeoutMs`. A face that fails to load, that no `@font-face`
 * rule declares, or that is still loading when the time is up logs a warning
 * in development and leaves its texts in a fallback face until it loads; the
 * other faces still load. Without a page font set there is nothing to load,
 * and this resolves at once.
 */
export async function loadFontFaces(
  source: FontFaceSource | undefined,
  fonts: readonly RendererFontFace[] | undefined,
  timeoutMs: number = FONT_LOAD_TIMEOUT_MS,
): Promise<void> {
  if (!source || !fonts || fonts.length === 0) return;
  await Promise.all(
    fonts.map(async (face) => {
      const font = fontShorthand(face);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<"timeout">((resolve) => {
        // The install runs before the game loop exists, so there is no
        // engine time to wait on.
        // eslint-disable-next-line no-restricted-globals
        timer = setTimeout(() => resolve("timeout"), timeoutMs);
      });
      try {
        const loaded = await Promise.race([source.load(font), timedOut]);
        if (loaded === "timeout") {
          devWarn(
            `RendererPlugin: fonts entry "${font}" did not load within ` +
              `${timeoutMs} ms; the engine starts without it, and its texts ` +
              "draw in a fallback until it loads.",
          );
        } else if (loaded.length === 0) {
          devWarn(
            `RendererPlugin: fonts entry "${font}" matched no @font-face rule. ` +
              "Import its stylesheet (for example the @fontsource package) " +
              "before the engine starts; texts in this face draw in a fallback.",
          );
        }
      } catch (error) {
        devWarn(
          `RendererPlugin: fonts entry "${font}" failed to load ` +
            `(${error instanceof Error ? error.message : String(error)}); ` +
            "texts in this face draw in a fallback until it loads.",
        );
      } finally {
        clearTimeout(timer);
      }
    }),
  );
}
