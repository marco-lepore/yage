import { measureWrappedText } from "./assets.js";
import type { MeasuredText } from "./assets.js";
import type { TextStyle } from "./public-types.js";
import { assertCount, assertFiniteNumber } from "./internal/validate.js";

/** A range of whole pixel sizes to try, largest first. */
export interface TextFit {
  /** Smallest readable size in px, at least 1. */
  readonly minFontSize: number;
  /** Preferred size in px. At most 256 sizes may be tried. */
  readonly maxFontSize: number;
  /** Also limit the number of lines. A limit of 1 disables wrapping. */
  readonly maxLines?: number;
  /** Reflow at each size, default true. Explicit newlines still count. */
  readonly wrap?: boolean;
}

export interface FitTextOptions extends TextFit {
  /** Available width in px, after padding. */
  readonly maxWidth: number;
  /** Available height in px, after padding. Omit for an auto-height box. */
  readonly maxHeight?: number;
  /** The drawn style. Fitting supplies fontSize, wordWrap and wordWrapWidth. */
  readonly style?: TextStyle;
  /** Measure with the bitmap font that will draw the text. */
  readonly bitmap?: boolean;
}

/** Metrics and the exact style to draw, including when the smallest size overflows. */
export interface FittedText extends MeasuredText {
  readonly fontSize: number;
  readonly style: TextStyle;
  readonly overflow: boolean;
}

/** @internal Validate a UI text or button fit policy before changing its state. */
export function validateTextFit(fit: TextFit): void {
  const { minFontSize, maxFontSize, maxLines } = fit;
  assertCount("fitText", "minFontSize", minFontSize);
  assertCount("fitText", "maxFontSize", maxFontSize);
  if (
    !Number.isSafeInteger(maxFontSize) ||
    maxFontSize < minFontSize ||
    maxFontSize - minFontSize >= 256
  ) {
    throw new Error(
      `fitText: maxFontSize must be a safe integer from minFontSize through minFontSize + 255, got ${maxFontSize} for minFontSize ${minFontSize}.`,
    );
  }
  if (maxLines !== undefined) assertCount("fitText", "maxLines", maxLines);
}

/**
 * Find the largest readable size within the box and line limit. Run on a
 * change of text, available space, style or loaded font. Pass the returned
 * style to the text node. The input text and style are left intact.
 */
export function fitText(text: string, options: FitTextOptions): FittedText {
  validateTextFit(options);
  const { maxWidth, maxHeight, minFontSize, maxFontSize, maxLines } = options;
  assertFiniteNumber("fitText", "maxWidth", maxWidth, 0);
  if (maxHeight !== undefined) {
    assertFiniteNumber("fitText", "maxHeight", maxHeight, 0);
  }
  const style: TextStyle = {
    ...options.style,
    wordWrap: options.wrap !== false && maxLines !== 1 && maxWidth > 0,
    wordWrapWidth: maxWidth,
  };
  const measure = { style, bitmap: options.bitmap ?? false };
  // Wrapping can change at any step. A wide line with a stroke may spill
  // over the edge and then fit again at a larger size after reflow, so
  // binary search would miss valid sizes. Stop at the first fit.
  for (let fontSize = maxFontSize; ; fontSize--) {
    style.fontSize = fontSize;
    const metrics = measureWrappedText(text, measure);
    const overflow =
      metrics.width > maxWidth ||
      (maxHeight !== undefined && metrics.height > maxHeight) ||
      (maxLines !== undefined && metrics.lineCount > maxLines);
    if (!overflow || fontSize === minFontSize) {
      return { ...metrics, fontSize, style, overflow };
    }
  }
}
