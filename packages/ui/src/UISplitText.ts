import {
  buildTextOptions,
  fontFamilyNames,
  initialAutoSplit,
  setSplitText,
  splitIfNotEmpty,
} from "@yagejs/renderer";
import type {
  DisplayContainer,
  DisplaySplitBitmapText,
  DisplaySplitText,
  SegmentAnchor,
  TextSegment,
  TextStyle,
} from "@yagejs/renderer";
import {
  BitmapFontManager,
  CanvasTextMetrics,
  SplitText,
  SplitBitmapText,
} from "pixi.js";
import type { Node as YogaNode } from "yoga-layout";
import { MeasureMode, Display } from "yoga-layout";
import type { UISplitTextProps } from "./types.js";
import { UIElementBase } from "./UIElementBase.js";
import { createYogaNode, applyLayoutProps } from "./yoga-helpers.js";
import { applyConsumeInput, clearConsumeInput } from "./consume-input.js";
import { PointerEvents } from "./pointer-events.js";
import { FocusOutline, layoutBox } from "./internal/focus-outline.js";
import { FocusState } from "./focus/FocusState.js";
import {
  requestHoverFocus,
  requestPressFocus,
} from "./focus/pointer-request.js";
import { getUIDefaultTextStyle } from "./text-defaults.js";
import { runUICallback } from "./error-boundary.js";

/** The per-character / per-word / per-line segments of a split text. */
export interface TextSegments {
  /** The character segments, in reading order. Whitespace has no segment. */
  readonly chars: readonly TextSegment[];
  /** The word segments, each moving its characters with it. */
  readonly words: readonly TextSegment[];
  /** The line segments, each moving its words with it. */
  readonly lines: readonly TextSegment[];
}

/** Listener invoked after the text (re)splits into fresh segments. */
export type SplitListener = (segments: TextSegments) => void;

/**
 * Top-level shallow equality for two style objects. A new style literal of the
 * same shape (the common React re-render case) compares equal, so we skip the
 * expensive re-split; a nested object passed by fresh reference (e.g. a new
 * `dropShadow` literal) compares unequal and re-splits, which is correct-but-
 * conservative.
 */
function shallowEqualStyle(
  a: Partial<TextStyle> | undefined,
  b: Partial<TextStyle> | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  const ar = a as Record<string, unknown>;
  const br = b as Record<string, unknown>;
  return ak.every((k) => ar[k] === br[k]);
}

/**
 * UI element that renders text split into per-character / per-word / per-line
 * display objects for animated text — typewriter reveals, per-letter colour /
 * wave, staggered line entrances. The UI sibling of `@yagejs/renderer`'s
 * `SplitTextComponent`; wraps Pixi v8's experimental `SplitText` /
 * `SplitBitmapText` and lays the whole block out as one Yoga element.
 *
 * Unlike {@link UIText} it does **not** support `truncate` or word-wrap to the
 * Yoga slot — pre-break long copy with `\n`, or use `UIText` for flowing
 * paragraphs. Animate the exposed segments yourself (e.g. with the engine's
 * `Tween` / `Process`); {@link onSplit} fires whenever a `setText` re-split
 * invalidates the previous `chars` so you can rebind.
 *
 * @experimental `SplitText` is experimental in Pixi; char spacing can differ
 * slightly from `Text` (kerning is lost once glyphs are split).
 */
export class UISplitText extends UIElementBase {
  readonly displayObject: DisplayContainer;
  readonly yogaNode: YogaNode;
  private readonly _splitText: DisplaySplitText | DisplaySplitBitmapText;
  /** Whether this renders with a bitmap font (`SplitBitmapText`). */
  readonly isBitmap: boolean;
  /** Source string — measured for layout independent of per-glyph animation. */
  private _source: string;
  // Cached so `setStyle` keeps selecting the right Pixi class (canvas vs bitmap).
  private readonly _bitmap: boolean | undefined;
  // Whether Pixi auto-splits on text/style change. When false, `setText` /
  // `setStyle` clear the segments without rebuilding (the split is deferred to
  // `resplit()`), so emitting `onSplit` then would hand listeners empty arrays.
  private readonly _autoSplit: boolean;
  // Last style applied — `update()` re-applies (and re-splits) only on an
  // actual content change, so a parent re-render passing a fresh style literal
  // of the same shape doesn't re-split and reset in-flight glyph animations.
  private _appliedStyle: Partial<TextStyle> | undefined;
  private readonly pointerEvents: PointerEvents;
  private readonly _focus: FocusState;
  private readonly _focusOutline: FocusOutline;
  private readonly _splitListeners = new Set<SplitListener>();
  private _destroyed = false;

  constructor(props: UISplitTextProps) {
    super();
    this.yogaNode = createYogaNode();
    this._source = props.children ?? "";
    this._bitmap = props.bitmap;
    this._autoSplit = props.autoSplit ?? true;
    this._appliedStyle = props.style;

    const { options, bitmap } = buildTextOptions(
      this._source,
      props.style,
      props.bitmap,
      undefined,
      getUIDefaultTextStyle(),
    );
    this.isBitmap = bitmap;
    const splitOptions = {
      text: this._source,
      style: options.style ?? {},
      ...(props.charAnchor !== undefined
        ? { charAnchor: props.charAnchor }
        : {}),
      ...(props.wordAnchor !== undefined
        ? { wordAnchor: props.wordAnchor }
        : {}),
      ...(props.lineAnchor !== undefined
        ? { lineAnchor: props.lineAnchor }
        : {}),
      // Never hand Pixi's split an empty string; see `setSplitText`.
      autoSplit: initialAutoSplit(this._autoSplit, this._source),
    };
    this._splitText = bitmap
      ? new SplitBitmapText(splitOptions)
      : new SplitText(splitOptions);

    applyLayoutProps(this.yogaNode, props);
    if (props.visible === false) this._splitText.visible = false;

    this.displayObject = this._splitText;
    this.applyTransformProps(props);
    applyConsumeInput(this._splitText, props.consumeInput);
    this.pointerEvents = new PointerEvents(this._splitText, props);

    // Out of focus navigation until a game asks for it with `focusable`.
    // Asked for, the block is outlined like every other focusable element;
    // the pointer still moves focus here, which keeps the mouse and the
    // keyboard on the same element.
    this._focusOutline = new FocusOutline({
      container: this._splitText,
      box: () => layoutBox(this.yogaNode),
    });
    this._focusOutline.set(props);
    this._focus = new FocusState(this, props, {
      focusableByDefault: false,
      paint: (focused) => this._focusOutline.setFocused(focused),
    });
    this._splitText.on("pointerover", () => {
      requestHoverFocus(this);
    });
    this._splitText.on("pointerdown", () => {
      requestPressFocus(this);
    });

    // Measure the text's NATURAL size via Pixi's metrics, not the live
    // container bounds — per-glyph animation moves/scales the chars, and we
    // don't want the Yoga box to jitter with the animation. No wordWrap /
    // truncate: the block lays out at its intrinsic size (pre-break with \n).
    this.yogaNode.setMeasureFunc((width, widthMode) => {
      const natural = this.measureNatural();
      let measuredWidth = natural.width;
      if (widthMode === MeasureMode.Exactly) {
        measuredWidth = width;
      } else if (widthMode === MeasureMode.AtMost) {
        measuredWidth = Math.min(natural.width, width);
      }
      return { width: measuredWidth, height: natural.height };
    });
  }

  /**
   * The character segments, in reading order, for per-glyph animation; the
   * element writes none of a segment's properties. A re-split replaces the
   * segments, so read this again after `setText`, `setStyle` or `resplit`.
   */
  get chars(): readonly TextSegment[] {
    return this._splitText.chars;
  }

  /** The word segments. Replaced by a re-split, like {@link chars}. */
  get words(): readonly TextSegment[] {
    return this._splitText.words;
  }

  /** The line segments. Replaced by a re-split, like {@link chars}. */
  get lines(): readonly TextSegment[] {
    return this._splitText.lines;
  }

  /** The current segments as one object — handy for `onSplit` callbacks. */
  get segments(): TextSegments {
    return {
      chars: this._splitText.chars,
      words: this._splitText.words,
      lines: this._splitText.lines,
    };
  }

  /**
   * Subscribe to (re)splits. The listener fires after every `setText` /
   * `setStyle` / `resplit` — i.e. whenever the segment objects may have
   * changed. A `setText` (content) change destroys and recreates `chars`, so
   * animations bound to the old ones must be rebound here; a `setStyle` change
   * reuses the same `chars`. Returns an unsubscribe function.
   */
  onSplit(listener: SplitListener): () => void {
    this._splitListeners.add(listener);
    return () => this._splitListeners.delete(listener);
  }

  private emitSplit(): void {
    if (this._splitListeners.size === 0) return;
    const segments = this.segments;
    // Snapshot: a listener may unsubscribe (or subscribe) itself while running.
    for (const listener of [...this._splitListeners]) {
      runUICallback(this.displayObject, "UI split listener", () =>
        listener(segments),
      );
    }
  }

  setText(s?: string): void {
    this._source = s ?? "";
    setSplitText(this._splitText, this._source, this._autoSplit);
    this.yogaNode.markDirty();
    // With autoSplit off, Pixi cleared the segments without rebuilding — the
    // real split is deferred to resplit(), which emits then. Emitting now would
    // hand listeners empty arrays.
    if (this._autoSplit) this.emitSplit();
  }

  setStyle(style: Partial<TextStyle>): void {
    const { options } = buildTextOptions(
      this._source,
      style,
      this._bitmap,
      undefined,
      getUIDefaultTextStyle(),
    );
    this._splitText.style = options.style ?? style;
    this._appliedStyle = style;
    this.yogaNode.markDirty();
    if (this._autoSplit) this.emitSplit();
  }

  /**
   * Re-split now (only needed when constructed with `autoSplit: false`). An
   * empty text has nothing to split and leaves the segments empty.
   */
  resplit(): void {
    splitIfNotEmpty(this._splitText);
    this.yogaNode.markDirty();
    this.emitSplit();
  }

  /**
   * A canvas split text whose `fontFamily` names a loaded face splits again,
   * so its glyphs take the face's spacing, and measures again.
   * @internal
   */
  _fontsLoaded(families: readonly string[]): void {
    if (this._destroyed || this.isBitmap) return;
    const names = fontFamilyNames(this._splitText.style.fontFamily);
    if (names.some((name) => families.includes(name))) this.resplit();
  }

  /** Transform origin (0–1) each character rotates / scales about. */
  set charAnchor(anchor: SegmentAnchor) {
    this._splitText.charAnchor = anchor;
  }
  get charAnchor(): SegmentAnchor {
    return this._splitText.charAnchor;
  }

  /** Transform origin (0–1) each word rotates / scales about. */
  set wordAnchor(anchor: SegmentAnchor) {
    this._splitText.wordAnchor = anchor;
  }
  get wordAnchor(): SegmentAnchor {
    return this._splitText.wordAnchor;
  }

  /** Transform origin (0–1) each line rotates / scales about. */
  set lineAnchor(anchor: SegmentAnchor) {
    this._splitText.lineAnchor = anchor;
  }
  get lineAnchor(): SegmentAnchor {
    return this._splitText.lineAnchor;
  }

  /** Follow the box layout gave this block, which is what the outline rings. */
  applyLayout(): void {
    this._focusOutline.refresh();
  }

  get visible(): boolean {
    return this.displayObject.visible;
  }
  set visible(v: boolean) {
    this.displayObject.visible = v;
    this.yogaNode.setDisplay(v ? Display.Flex : Display.None);
  }

  update(p: Partial<UISplitTextProps>): void {
    if ("children" in p) {
      const next = p.children ?? "";
      if (next !== this._source) this.setText(next);
    }
    // Re-style (and thus re-split) only on an actual content change. The React
    // reconciler runs update() on every commit with a fresh style object, so
    // without this guard a parent re-render would re-split every frame and
    // reset any in-flight per-glyph animation. Removing `style` resolves to
    // `{}` (default style) like any other reset.
    if ("style" in p) {
      const nextStyle = p.style ?? {};
      if (!shallowEqualStyle(nextStyle, this._appliedStyle)) {
        this.setStyle(nextStyle);
      }
    }
    if ("charAnchor" in p) this.charAnchor = p.charAnchor ?? 0;
    if ("wordAnchor" in p) this.wordAnchor = p.wordAnchor ?? 0;
    if ("lineAnchor" in p) this.lineAnchor = p.lineAnchor ?? 0;
    if ("consumeInput" in p) {
      applyConsumeInput(this._splitText, p.consumeInput);
    }
    this.pointerEvents.set(p);
    this._focus.set(p);
    this._focusOutline.set(p);
    applyLayoutProps(this.yogaNode, p);
    this.applyTransformProps(p);
    if ("visible" in p) this.visible = p.visible ?? true;
  }

  /**
   * What the Inspector reports for this split text: whether it takes part in
   * focus navigation, which is off unless the game asked for it, and whether
   * it holds focus right now. A test reads this instead of a screenshot.
   * @internal
   */
  _inspectState(): { focused: boolean; focusable: boolean } {
    return { focused: this._focus.focused, focusable: this._focus.focusable };
  }

  /** Idempotent — a second call is a no-op. */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this._focus.destroy();
    this._focusOutline.destroy();
    this._splitListeners.clear();
    clearConsumeInput(this._splitText);
    this.yogaNode.free();
    // `{ children: true }` so the per-line / word / char display objects that
    // `split()` parented are destroyed too — they're real children, not freed
    // by the default leaf destroy.
    this._splitText.destroy({ children: true });
  }

  /**
   * Natural (un-animated) text dimensions via Pixi's measurement APIs — stable
   * regardless of how the live segments have been transformed by animation.
   */
  private measureNatural(): { width: number; height: number } {
    if (this._source === "") return { width: 0, height: 0 };
    const style = this._splitText.style;
    const m = this.isBitmap
      ? BitmapFontManager.measureText(this._source, style)
      : CanvasTextMetrics.measureText(this._source, style);
    return { width: m.width, height: m.height };
  }
}
