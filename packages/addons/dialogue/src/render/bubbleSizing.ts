/**
 * Shared speech-bubble sizing. The bubble chrome (`BubbleChrome`) and the bubble
 * body text (`BubbleTextView`) are independent presenters that the session drives
 * separately — and the chrome sizes *before* the text (`session.handleSay` calls
 * `chrome.present` then `text.present`). So they can't read a size off each other;
 * instead both compute it from the SAME inputs here, guaranteeing they agree and
 * the text sits inside its frame.
 *
 * Bubbles grow **width first**: a short line gets a snug bubble that widens up to
 * `maxWidth`; only past that does the text wrap and the bubble grow taller. That
 * keeps bubbles short (less likely to run off the top of the screen) and reads
 * more like a real speech bubble. Bitmap fonts size the same way — the renderer's
 * `measureWrappedText` is wrap-aware on both paths.
 */

import { measureWrappedText } from "@yagejs/renderer";

export interface BubbleSizeInput {
  /** Snuggest width (px). The bubble never gets narrower than this. */
  readonly minWidth: number;
  /** Widest the bubble grows before the text wraps to more lines. */
  readonly maxWidth: number;
  readonly padding: number;
  /** Minimum content height. */
  readonly minHeight: number;
  /** Body-text size + line advance (must match the text view's). */
  readonly textSize: number;
  readonly lineHeight: number;
  readonly fontFamily?: string | undefined;
  /** Set → measure via this baked bitmap-font atlas instead of `fontFamily`. */
  readonly bitmapFont?: string | undefined;
}

export interface BubbleSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Outer bubble size to fit `plainText` (markup already stripped): widen to the
 * text up to `maxWidth`, then wrap and grow height. Both clamped to the configured
 * minimums.
 */
export function bubbleSize(
  plainText: string,
  cfg: BubbleSizeInput,
): BubbleSize {
  const font = cfg.bitmapFont ?? cfg.fontFamily;
  const style = {
    fontSize: cfg.textSize,
    lineHeight: cfg.lineHeight,
    ...(font !== undefined ? { fontFamily: font } : {}),
  };
  const bitmapOpt = cfg.bitmapFont !== undefined ? { bitmap: true } : {};

  // Natural single-line width — does it fit under maxWidth? `wordWrap: false`
  // keeps a default text style that wraps from wrapping this measure.
  const natural = measureWrappedText(plainText, {
    style: { ...style, wordWrap: false },
    ...bitmapOpt,
  });
  const wantWidth = natural.width + 2 * cfg.padding;
  // Measure at exactly the width the view passes to SplitText, even for
  // a snug bubble. Bitmap word advances can differ from the unwrapped
  // string by a fraction of a pixel, pushing one word onto another line.
  let width = Math.max(cfg.minWidth, Math.min(cfg.maxWidth, wantWidth));
  const measure = () =>
    measureWrappedText(plainText, {
      style,
      wordWrapWidth: width - 2 * cfg.padding,
      ...bitmapOpt,
    });
  let wrapped = measure();
  if (
    natural.lineCount === 1 &&
    wrapped.lineCount > 1 &&
    width < cfg.maxWidth
  ) {
    // Preserve a single line when one extra pixel suffices. Otherwise
    // reserve height for all the lines actually drawn at the final width.
    width = Math.min(cfg.maxWidth, width + 1);
    wrapped = measure();
  }
  return {
    width,
    height: Math.max(
      cfg.minHeight,
      Math.max(wrapped.height, wrapped.lineCount * cfg.lineHeight) +
        2 * cfg.padding,
    ),
  };
}
