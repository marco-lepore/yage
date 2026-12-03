import type { Vec2Like } from "@yagejs/core";
import { SplitText, SplitBitmapText } from "pixi.js";
import { fontFamilyNames } from "./internal/fontFaces.js";
import { buildTextOptions } from "./internal/textConstruction.js";
import { assertFiniteNumber } from "./internal/validate.js";
import {
  initialAutoSplit,
  setSplitText,
  splitIfNotEmpty,
} from "./internal/split-text-guard.js";
import type {
  ColorValue,
  DestroyOptions,
  DisplaySplitBitmapText,
  DisplaySplitText,
  TextStyle,
} from "./public-types.js";
import type { RenderFacetSnapshot } from "./internal/renderFacet.js";
import {
  VisualComponent,
  type VisualComponentOptions,
} from "./VisualComponent.js";

/**
 * Renderer-specific extras `SplitTextComponent.inspectRender()` attaches on
 * top of the shared {@link RenderFacetSnapshot} base. Lets a typewriter reveal
 * be observed purely through the Inspector — `glyphs[i].visible` mirrors the
 * per-character display objects, and `visibleText` is the currently-painted
 * substring (whitespace-stripped: Pixi treats spaces as separators between
 * `words`/`lines`, not as `chars`, so a fully-revealed `"Hello world"` reports
 * `"Helloworld"`).
 */
export interface SplitTextRenderFacetExtras {
  glyphs: Array<{ visible: boolean }>;
  visibleText: string;
}

/** The full render facet shape returned by {@link SplitTextComponent.inspectRender}. */
export type SplitTextRenderFacet =
  RenderFacetSnapshot<SplitTextRenderFacetExtras>;

/**
 * Transform origin for a text segment, normalized 0–1. `0` is top-left, `0.5`
 * is center, `1` is bottom-right. A single number applies to both axes.
 */
export type SegmentAnchor = number | { x: number; y: number };

/** A point on a {@link TextSegment}: its position or its scale. */
export interface TextSegmentPoint {
  x: number;
  y: number;
  /** Set both axes; `set(v)` sets both to `v`. */
  set(x: number, y?: number): void;
}

/**
 * One piece of a split text, a character, a word or a line, as the split-text
 * visuals hand it out for animation. The component writes none of these, so
 * they are the game's to animate. A `setText`, `setStyle` or `resplit`
 * replaces every segment, so read the segments again after one.
 */
export interface TextSegment {
  /** Position within the parent segment (a character within its word, a word within its line), in pixels. */
  x: number;
  y: number;
  /** The same position as {@link x} and {@link y}, settable in one call. */
  readonly position: TextSegmentPoint;
  /** Rotation in radians, about the segment's anchor (`charAnchor`, `wordAnchor`, `lineAnchor`). */
  rotation: number;
  /** Scale about the segment's anchor. */
  readonly scale: TextSegmentPoint;
  /** Opacity, multiplied with the parent segments' and the component's. */
  alpha: number;
  /** Tint, multiplied with the parent segments' and the component's. */
  get tint(): number;
  set tint(value: ColorValue);
  /** Whether the segment draws. A hidden word hides its characters. */
  visible: boolean;
}

/** Options for creating a {@link SplitTextComponent}. */
export interface SplitTextComponentOptions extends VisualComponentOptions {
  /** The text string to render and segment. */
  text: string;
  /** Text style — forwards to PixiJS TextStyleOptions (CSS-like font properties). */
  style?: TextStyle;
  /**
   * Transform origin for the whole text block, normalized 0–1. Omit to put
   * the text's layout origin on the entity. See
   * {@link SplitTextComponent.anchor}.
   */
  anchor?: Vec2Like;
  /**
   * Render the segments with a bitmap font (`SplitBitmapText`) instead of
   * canvas `Text` (`SplitText`). Pass the installed/baked font name as
   * `style.fontFamily` (and glyph size as `style.fontSize`).
   */
  bitmap?: boolean;
  /** Transform origin for each character. Default `0` (top-left). */
  charAnchor?: SegmentAnchor;
  /** Transform origin for each word. Default `0` (top-left). */
  wordAnchor?: SegmentAnchor;
  /** Transform origin for each line. Default `0` (top-left). */
  lineAnchor?: SegmentAnchor;
  /**
   * Re-split automatically when `text` / `style` change. Default `true`.
   * Set `false` and call {@link SplitTextComponent.resplit} to batch updates.
   */
  autoSplit?: boolean;
}

/**
 * Displays text split into per-character / per-word / per-line display
 * objects, for animated and rich text — typewriter reveals, per-letter
 * colour / wave, staggered line entrances. Wraps Pixi v8's `SplitText`
 * (canvas) / `SplitBitmapText` (bitmap); the segments are exposed as
 * {@link SplitTextComponent.chars}, {@link SplitTextComponent.words}, and
 * {@link SplitTextComponent.lines} for the game to animate directly.
 *
 * For static or simple dynamic strings prefer {@link TextComponent} — a single
 * display object is cheaper and `SplitText` re-layout on every `text` change is
 * not free.
 *
 * @experimental Pixi marks `SplitText` experimental; its char spacing can
 * differ slightly from `Text` (browser kerning is lost once glyphs are split).
 */
export class SplitTextComponent extends VisualComponent {
  private readonly _splitText: DisplaySplitText | DisplaySplitBitmapText;
  /** Whether this renders with a bitmap font (`SplitBitmapText`). */
  readonly isBitmap: boolean;
  private _bitmap?: boolean;
  private _anchor: Vec2Like | undefined;
  private readonly _autoSplit: boolean;

  constructor(options: SplitTextComponentOptions) {
    super(options.layer);
    // Reuse the shared builder for style-default resolution and the
    // canvas/bitmap class pick. `resolution` is N/A for split text (Pixi's
    // SplitOptions has no resolution), so it's not forwarded.
    const { options: textOptions, bitmap } = buildTextOptions(
      options.text,
      options.style,
      options.bitmap,
      undefined,
    );
    this.isBitmap = bitmap;
    this._autoSplit = options.autoSplit ?? true;
    const splitOptions = {
      text: options.text,
      style: textOptions.style ?? {},
      ...(options.charAnchor !== undefined
        ? { charAnchor: options.charAnchor }
        : {}),
      ...(options.wordAnchor !== undefined
        ? { wordAnchor: options.wordAnchor }
        : {}),
      ...(options.lineAnchor !== undefined
        ? { lineAnchor: options.lineAnchor }
        : {}),
      // Never hand Pixi's split an empty string; see `setSplitText`.
      autoSplit: initialAutoSplit(this._autoSplit, options.text),
    };
    this._splitText = bitmap
      ? new SplitBitmapText(splitOptions)
      : new SplitText(splitOptions);

    if (options.bitmap !== undefined) this._bitmap = options.bitmap;
    if (options.anchor) {
      this.setBlockAnchor("SplitTextComponent.constructor", options.anchor);
    }
    this.applyVisualOptions(options);
  }

  override onAdd(): void {
    super.onAdd();
    if (this.isBitmap) return;
    // Pixi places each glyph with the face ready at the split. When a face
    // the text names loads later, split again so the glyphs sit at the new
    // face's spacing; the segments are replaced, as on any re-split.
    this.listenBus("fonts:loaded", ({ families }) => {
      const names = fontFamilyNames(this._splitText.style.fontFamily);
      if (names.some((name) => families.includes(name))) this.resplit();
    });
  }

  /**
   * The Pixi object this component draws with. Change the visual through the
   * component; see {@link VisualComponent.renderObject}.
   */
  get renderObject(): DisplaySplitText | DisplaySplitBitmapText {
    return this._splitText;
  }

  /**
   * The character segments, in reading order, for per-glyph animation.
   * Whitespace has no segment. A `setText`, `setStyle` or `resplit` replaces
   * the segments, so read this again after one.
   */
  get chars(): readonly TextSegment[] {
    return this._splitText.chars;
  }

  /**
   * The word segments, each moving its characters with it. Replaced by a
   * `setText`, `setStyle` or `resplit`, like {@link chars}.
   */
  get words(): readonly TextSegment[] {
    return this._splitText.words;
  }

  /**
   * The line segments, each moving its words with it. Replaced by a
   * `setText`, `setStyle` or `resplit`, like {@link chars}.
   */
  get lines(): readonly TextSegment[] {
    return this._splitText.lines;
  }

  /**
   * Replace the displayed string (re-splits when `autoSplit` is on). An empty
   * string renders nothing and leaves the segments empty.
   */
  setText(value: string): void {
    setSplitText(this._splitText, value, this._autoSplit);
    this.applyBlockAnchor();
  }

  /** The string currently displayed. */
  get content(): string {
    return this._splitText.text;
  }

  /** Replace the text style (re-splits when `autoSplit` is on). */
  setStyle(style: TextStyle): void {
    const { options } = buildTextOptions(
      this._splitText.text,
      style,
      this._bitmap,
      undefined,
    );
    this._splitText.style = options.style ?? style;
    this.applyBlockAnchor();
  }

  /**
   * Re-split now. Only needed when constructed with `autoSplit: false` — after
   * `setText` / `setStyle`, call this to apply the change in one pass.
   */
  resplit(): void {
    if (!splitIfNotEmpty(this._splitText)) return;
    this.applyBlockAnchor();
  }

  /**
   * The point of the whole text block that sits on the entity position, as a
   * fraction of the measured block: `{ x: 0, y: 0 }` is its top-left corner
   * and `{ x: 0.5, y: 0.5 }` its centre. A re-split measures the block again
   * and keeps the same fraction.
   *
   * `undefined` (the default) puts the text's layout origin on the entity
   * instead, which can sit a few pixels off the measured corner, so
   * assigning `undefined` and assigning `{ x: 0, y: 0 }` differ. Each read
   * returns a new object; a non-finite coordinate throws.
   */
  get anchor(): Vec2Like | undefined {
    return this._anchor ? { ...this._anchor } : undefined;
  }

  set anchor(value: Vec2Like | undefined) {
    if (value === undefined) {
      this._anchor = undefined;
      this._splitText.pivot.set(0, 0);
      return;
    }
    this.setBlockAnchor("SplitTextComponent.anchor", value);
  }

  /** Transform origin for each character (normalized 0–1). */
  set charAnchor(anchor: SegmentAnchor) {
    this._splitText.charAnchor = anchor;
  }
  get charAnchor(): SegmentAnchor {
    return this._splitText.charAnchor;
  }

  /** Transform origin for each word (normalized 0–1). */
  set wordAnchor(anchor: SegmentAnchor) {
    this._splitText.wordAnchor = anchor;
  }
  get wordAnchor(): SegmentAnchor {
    return this._splitText.wordAnchor;
  }

  /** Transform origin for each line (normalized 0–1). */
  set lineAnchor(anchor: SegmentAnchor) {
    this._splitText.lineAnchor = anchor;
  }
  get lineAnchor(): SegmentAnchor {
    return this._splitText.lineAnchor;
  }

  private setBlockAnchor(context: string, value: Vec2Like): void {
    assertFiniteNumber(context, "anchor.x", value.x);
    assertFiniteNumber(context, "anchor.y", value.y);
    this._anchor = { x: value.x, y: value.y };
    this.applyBlockAnchor();
  }

  private applyBlockAnchor(): void {
    if (!this._anchor) return;
    const bounds = this._splitText.getLocalBounds();
    this._splitText.pivot.set(
      bounds.x + bounds.width * this._anchor.x,
      bounds.y + bounds.height * this._anchor.y,
    );
  }

  /**
   * Derived render facet for the Inspector. Beyond the shared world-space
   * `bounds` and container-level `visible`, this walks the per-character
   * segments and reports `glyphs` (one `{ visible }` per char in reading
   * order) plus `visibleText` — the substring currently painted. This is the
   * read-only window into a typewriter reveal: `visibleText` reports only the
   * glyphs whose `chars[i].visible` is still on. See {@link computeRenderFacet}
   * for the bounds coordinate space.
   *
   * Note: Pixi's `chars` array (and therefore `glyphs` / `visibleText`)
   * contains only the rendered glyph segments — whitespace is laid out via
   * `words`/`lines` and is NOT a char. So `visibleText` strips spaces: a fully
   * revealed `"Hello world"` reports `"Helloworld"`. Use it to compare *which
   * glyphs* are on screen, not to reconstruct the original string verbatim.
   */
  inspectRender(): SplitTextRenderFacet {
    const facet = super.inspectRender();
    const chars = this._splitText.chars;
    const glyphs = chars.map((char) => ({ visible: char.visible }));
    const visibleText = chars
      .filter((char) => char.visible)
      .map((char) => char.text)
      .join("");
    return { ...facet, glyphs, visibleText };
  }

  /**
   * `{ children: true }` so the per-line / word / char display objects that
   * `split()` parented are destroyed too (not freed by the default destroy).
   */
  protected destroyOptions(): DestroyOptions {
    return { children: true };
  }
}
