import { devWarn } from "@yagejs/core";
import { CanvasTextMetrics, Text } from "pixi.js";
import type { DisplayContainer, DisplayText } from "../public-types.js";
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

/**
 * Pixi event a canvas text emits after the renderer dropped its texture and
 * measurements because a face it names finished loading.
 */
const FONT_REFRESH_EVENT = "yage:font-refresh";

/**
 * Call `listener` each time the renderer re-measures and redraws `text`
 * because a face its `fontFamily` names finished loading. Returns the call
 * that removes the listener.
 *
 * @internal Used by `@yagejs/ui` to re-run the layout of a `UIText`.
 */
export function onTextFontRefresh(
  text: DisplayText,
  listener: () => void,
): () => void {
  text.on(FONT_REFRESH_EVENT, listener);
  return () => {
    text.off(FONT_REFRESH_EVENT, listener);
  };
}

/** A family name as the browser compares it: unquoted, trimmed, lower case. */
function normalizeFamily(name: string): string {
  return name
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2")
    .trim()
    .toLowerCase();
}

/** Every family a `fontFamily` style value names, normalized. */
export function familyNames(fontFamily: string | readonly string[]): string[] {
  const list = typeof fontFamily === "string" ? [fontFamily] : fontFamily;
  const names: string[] = [];
  for (const entry of list) {
    for (const part of entry.split(",")) {
      const name = normalizeFamily(part);
      if (name !== "") names.push(name);
    }
  }
  return names;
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
 * Collect every canvas `Text` under `root` (the root included) whose
 * `fontFamily` names one of `families`. Bitmap and HTML texts draw from
 * their own font data and are left alone.
 */
export function collectTextsUsing(
  root: DisplayContainer,
  families: ReadonlySet<string>,
  into: Set<DisplayText>,
): void {
  const stack: DisplayContainer[] = [root];
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (node.destroyed) continue;
    if (node instanceof Text) {
      const style = node.style;
      if (style && familyNames(style.fontFamily).some((n) => families.has(n))) {
        into.add(node);
      }
    }
    for (const child of node.children) stack.push(child);
  }
}

/**
 * Drop what Pixi measured and drew for `texts` so their next frame measures
 * and draws them again with the faces now loaded. Pixi keeps measurements in
 * caches keyed by the style, which does not change when a face loads, so
 * those caches are cleared too. Each text then emits the refresh event.
 */
export function refreshTexts(texts: ReadonlySet<DisplayText>): void {
  if (texts.size === 0) return;
  CanvasTextMetrics.clearMetrics();
  // Pixi keeps measured strings in a private cache with no public way to
  // clear it. Without this, the texts below would keep the fallback face's
  // width and height, and the new face would be cut off at the old size.
  (
    CanvasTextMetrics as unknown as {
      _measurementCache?: { clear?: () => void };
    }
  )._measurementCache?.clear?.();
  for (const text of texts) {
    if (text.destroyed) continue;
    // Releases the texture shared under this text's style key; the next
    // render draws a new one and the bounds are measured again.
    text.unload();
    text.emit(FONT_REFRESH_EVENT);
  }
}

/** The CSS `font` shorthand `document.fonts.load` takes for `face`. */
function fontShorthand(face: RendererFontFace): string {
  const style = face.style ?? "normal";
  const weight = face.weight ?? "normal";
  const family = face.family.replace(/["\\]/g, "\\$&");
  return `${style} ${String(weight)} 16px "${family}"`;
}

const WEIGHT_KEYWORDS = new Set(["normal", "bold", "bolder", "lighter"]);
const CSS_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

/** Whether `value` is a font weight the CSS `font` shorthand accepts. */
function isFontWeight(value: unknown): boolean {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 1 && value <= 1000;
  }
  if (typeof value !== "string") return false;
  const text = value.trim().toLowerCase();
  if (WEIGHT_KEYWORDS.has(text)) return true;
  if (!CSS_NUMBER.test(text)) return false;
  const number = Number(text);
  return number >= 1 && number <= 1000;
}

/** Whether `value` is a font style the CSS `font` shorthand accepts. */
function isFontStyle(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const text = value.trim().toLowerCase();
  if (text === "normal" || text === "italic" || text === "oblique") {
    return true;
  }
  const oblique = /^oblique\s+(\S+)deg$/.exec(text);
  if (!oblique?.[1] || !CSS_NUMBER.test(oblique[1])) return false;
  const angle = Number(oblique[1]);
  return angle >= -90 && angle <= 90;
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
    if (weight !== undefined && !isFontWeight(weight)) {
      throw new Error(
        `${at}.weight must be a CSS font weight: a number from 1 to 1000, or "normal", "bold", "bolder" or "lighter", got ${typeof weight === "string" ? JSON.stringify(weight) : String(weight)}.`,
      );
    }
    if (style !== undefined && !isFontStyle(style)) {
      throw new Error(
        `${at}.style must be a CSS font style: "normal", "italic", "oblique" or "oblique <angle>deg" with an angle from -90 to 90, got ${typeof style === "string" ? JSON.stringify(style) : String(style)}.`,
      );
    }
  });
}

/**
 * Load every face in `fonts` through the page's font set and wait for all of
 * them. A face that fails to load, or that no `@font-face` rule declares,
 * logs a warning in development and leaves its texts in a fallback face
 * until it does load; the other faces still load. Without a page font set
 * there is nothing to load, and this resolves at once.
 */
export async function loadFontFaces(
  source: FontFaceSource | undefined,
  fonts: readonly RendererFontFace[] | undefined,
): Promise<void> {
  if (!source || !fonts || fonts.length === 0) return;
  await Promise.all(
    fonts.map(async (face) => {
      const font = fontShorthand(face);
      try {
        const loaded = await source.load(font);
        if (loaded.length === 0) {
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
      }
    }),
  );
}
