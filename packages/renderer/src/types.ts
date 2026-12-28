import { ServiceKey } from "@yagejs/core";
import type { RendererPlugin } from "./RendererPlugin.js";
import type { ApplicationOptions, TextStyle } from "./public-types.js";

/** Service key for the RendererPlugin. */
export const RendererKey = new ServiceKey<RendererPlugin>("renderer");

/**
 * Scale mode for the responsive-fit API.
 * - `letterbox` — preserve aspect, fit inside the host element, paint bars with the background color
 *   (with `backgroundColor: "transparent"` the page behind the canvas shows in the bars).
 * - `expand` — same scaling as `letterbox` (virtual rect always fully visible), but
 *   the bar region is left to the game to draw into. Pair with
 *   `RendererPlugin.extendedVirtualRects` / `visibleCanvasRect` to render fog, parallax,
 *   or a decorative backdrop into the extra space.
 * - `cover` — preserve aspect, fill the host element; content overflows the virtual rect on the long axis.
 * - `stretch` — non-uniform scale; the virtual rect is squashed/pulled to match the host element.
 */
export type FitMode = "letterbox" | "expand" | "cover" | "stretch";

/** The graphics API Pixi draws the canvas with. See `RendererPlugin.backend`. */
export type RendererBackend = "webgl" | "webgpu";

/** Options for the responsive-fit API. */
export interface RendererFitOptions {
  /** Scale mode. See {@link FitMode}. */
  mode: FitMode;
  /**
   * Element whose size the canvas matches. Defaults, in order:
   * {@link RendererConfig.container}, then `canvas.parentElement`. If neither
   * is available the controller falls back to a one-shot transform against
   * the initial `width × height` and installs no `ResizeObserver` — pass
   * `{ target: document.body }` explicitly for full-page fit.
   */
  target?: HTMLElement;
}

/**
 * Configuration for the renderer plugin. The renderer draws under a content
 * security policy whose `script-src` omits `'unsafe-eval'` with no extra
 * configuration.
 */
export interface RendererConfig {
  /** Initial canvas width in CSS pixels before responsive `fit` takes over. Backing-store size is `width × resolution`. */
  width: number;
  /** Initial canvas height in CSS pixels before responsive `fit` takes over. Backing-store size is `height × resolution`. */
  height: number;
  /** Game coordinate width (default: width). */
  virtualWidth?: number;
  /** Game coordinate height (default: height). */
  virtualHeight?: number;
  /**
   * Color the canvas is cleared to every frame, as a hex number (default
   * `0x000000`). Under `letterbox` this is also the color of the bars.
   *
   * `"transparent"` clears to fully transparent pixels, so whatever is behind
   * the canvas shows through: the bars show the page (a CSS background,
   * texture or frame around the play area), and so does any part of the play
   * area the game does not draw. Paint the play area's own background in a
   * scene, for example a full-size rectangle on the lowest layer.
   */
  backgroundColor?: number | "transparent";
  /** Existing canvas element to use. */
  canvas?: HTMLCanvasElement;
  /** Container element — canvas will be auto-appended here. */
  container?: HTMLElement;
  /**
   * Device pixel ratio, held fixed at the value you pass. Set it to 1 to draw
   * one texel per CSS pixel whatever the display does. Left out, the canvas
   * follows the display's pixel ratio for crisp rendering on HiDPI displays,
   * including a window moved to a display with another ratio and a browser
   * zoom. A `resolution` passed in `pixi` is held fixed the same way.
   * Call `renderer.setResolution` to change this choice while running.
   */
  resolution?: number;
  /**
   * Additional PixiJS Application options. `preference` names the graphics
   * API tried first, or the list tried in order: the renderer draws with
   * WebGL or WebGPU, and Pixi's Canvas 2D renderer is not one of them.
   * `accessibilityOptions.activateOnTab` defaults to `false`, so a Tab press
   * reaches the game's input and does not turn on Pixi's accessibility layer.
   */
  pixi?: Omit<Partial<ApplicationOptions>, "preference"> & {
    preference?: RendererBackend | readonly RendererBackend[];
  };
  /**
   * Responsive fit. Defaults to `{ mode: "letterbox" }` against the resolved
   * target (see {@link RendererFitOptions.target}), so the canvas is
   * responsive out of the box — override to change mode or pin to a specific
   * host element. See {@link RendererFitOptions}.
   */
  fit?: RendererFitOptions;
  /**
   * One-flag preset for pixel-art games. When `true`, the plugin:
   *
   * - Sets `TextureStyle.defaultOptions.scaleMode = "nearest"` so freshly
   *   loaded textures sample without bilinear blur.
   * - Enables `roundPixels` on the Pixi `Application` so subpixel transforms
   *   don't smear sprite edges.
   * - Applies `image-rendering: pixelated` (with `-webkit-optimize-contrast`
   *   for Safari) to the canvas element so the browser scales the backing
   *   store with nearest-neighbor, not bicubic.
   *
   * Composes with `pixi`: explicit `pixi.roundPixels: false` wins over the
   * preset. Default: `false`.
   */
  pixelArtPreset?: boolean;
  /**
   * Engine-level default text style, applied as the base under every
   * `TextComponent` / `UIText` `style` (per-text values win). Lets you set an
   * app-wide font / fill without importing pixi to touch
   * `TextStyle.defaultTextStyle`. `resolution` is not a style property — pass it
   * per `TextComponent`. `@yagejs/ui`'s `UIPlugin({ defaultTextStyle })`
   * can layer a UI-only override on top.
   */
  defaultTextStyle?: TextStyle;
  /**
   * Faces declared in CSS (`@font-face`, for example by importing an
   * `@fontsource` package) that the renderer loads before the first frame.
   * The renderer's install waits for them for at most 3 seconds, so text in
   * the first scene draws in the right face. A face that fails to load, that
   * no `@font-face` rule declares, or that is still loading after 3 seconds
   * logs a warning in development and the engine starts anyway; its texts
   * draw in a fallback face and are redrawn when the face loads. Ignored on a
   * page without `document.fonts`.
   */
  fonts?: readonly RendererFontFace[];
}

/** A CSS-declared face for {@link RendererConfig.fonts}. */
export interface RendererFontFace {
  /** The `font-family` name its `@font-face` rule declares, such as `"Inter"`. */
  family: string;
  /**
   * The weight to load: a number from 1 to 1000, or a `TextStyle`
   * `fontWeight` such as `"bold"` or `"700"`. Default `"normal"`.
   */
  weight?: number | NonNullable<TextStyle["fontWeight"]>;
  /** The style to load: `"normal"`, `"italic"` or `"oblique"`. Default `"normal"`. */
  style?: NonNullable<TextStyle["fontStyle"]>;
}
