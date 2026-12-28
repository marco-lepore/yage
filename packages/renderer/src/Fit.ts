import { Vec2 } from "@yagejs/core";
import { Graphics } from "pixi.js";
import type { Application, Container } from "pixi.js";
import type { FitMode } from "./types.js";

/** The stage transform currently applied by a {@link FitController}. */
export interface FitTransform {
  scaleX: number;
  scaleY: number;
  /** Screen-space pixel offset where virtual (0, 0) lands on the canvas. */
  offsetX: number;
  offsetY: number;
}

/** A rectangle in virtual-space pixels. */
export interface VirtualRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A rectangle in canvas CSS pixels (what the DOM sees). Structurally identical
 * to {@link VirtualRect}; distinguished at the type level so signatures can
 * signal which coordinate space a rect lives in.
 */
export type CanvasRect = VirtualRect;

/**
 * Runaway-feedback guard thresholds. A fit host element whose own height is
 * content-driven has no stable size: the canvas the controller sizes to it
 * becomes its tallest child, so the element's measured size is a function of
 * the canvas size. The renderer sets `display:block` on the canvas, which
 * collapses the common ~4px inline-descender gap to zero so the loop converges.
 * These bound the residual cases it can't (a vertical margin on the canvas,
 * sub-pixel / devicePixelRatio rounding, an extra wrapper element): once the
 * host element has grown by at most `RUNAWAY_STEP_PX` on this many consecutive
 * observer fires with the other axis held stable, treat it as a runaway, freeze
 * auto-resize, and warn once. The thresholds are deliberately loose — a real
 * resize jumps by more than `RUNAWAY_STEP_PX` or stops growing (resetting the
 * streak) long before `RUNAWAY_LIMIT`, while a true feedback loop never stops.
 */
const RUNAWAY_STEP_PX = 16;
const RUNAWAY_LIMIT = 64;

/**
 * Owns the world-root transform + canvas size under responsive fit.
 *
 * On `start()`, observes the target element and re-applies both
 * `app.renderer.resize(hostW, hostH)` and a scale/position transform on the
 * supplied container that maps the virtual rectangle into the new canvas
 * according to the fit mode. Guards against zero-size firings (detached /
 * `display:none` host elements).
 *
 * The container we transform must NOT be `app.stage` itself — Pixi's stage
 * is the active render group and `@pixi/tilemap`'s pipe double-applies any
 * transform on the active render group. The renderer plugin owns a
 * dedicated `_worldRoot` child of stage for this purpose; constructors in
 * tests pass any plain Container.
 *
 * With a null target (headless environments, tests without a DOM), applies the
 * transform once against a fixed host-element size and installs no observer.
 *
 * When `followDevicePixelRatio` is set, the canvas backing store also follows
 * the display's pixel ratio: a window moved to a display with another ratio,
 * or a browser zoom, resizes at the same CSS size with the new density. A game
 * that configured `resolution` keeps that fixed density instead.
 */
export class FitController {
  private observer: ResizeObserver | null = null;
  /**
   * The media query that reports the current pixel ratio, and the listener on
   * it. Both are replaced on each change, because the query names one ratio.
   * Released by `stop()` or a fixed resolution, so switching
   * fit mode or target keeps one listener.
   */
  private ratioQuery: MediaQueryList | null = null;
  private ratioListener: (() => void) | null = null;
  private transform: FitTransform = {
    scaleX: 1,
    scaleY: 1,
    offsetX: 0,
    offsetY: 0,
  };
  private canvasW: number;
  private canvasH: number;
  /**
   * Mask applied to the stage under `letterbox` to clip rendering to the
   * virtual rect. Lives as a child of `stage` so it inherits the same
   * scale/offset transform — drawing it at virtual-local `(0,0,vW,vH)`
   * lands it exactly on the virtual rect after the transform is applied.
   * `null` outside `letterbox` mode (no clipping needed for `expand`,
   * `cover`, or `stretch`).
   */
  private letterboxMask: Graphics | null = null;
  /**
   * Runaway-feedback guard. See {@link RUNAWAY_LIMIT}. `runawayStreak` counts
   * consecutive small monotonic host-element growths on one axis; on crossing
   * the limit `frozen` latches (auto-resize stops) and `runawayWarned`
   * debounces the console warning. All three reset whenever observation
   * (re)starts.
   */
  private runawayStreak = 0;
  private runawayWarned = false;
  private frozen = false;

  constructor(
    private readonly app: Application,
    private readonly stage: Container,
    private readonly virtualWidth: number,
    private readonly virtualHeight: number,
    private mode: FitMode,
    private target: HTMLElement | null,
    initialCanvasW: number,
    initialCanvasH: number,
    private followDevicePixelRatio: boolean,
    /** Runs after every transform this controller applies. */
    private readonly onApply?: () => void,
  ) {
    this.canvasW = initialCanvasW;
    this.canvasH = initialCanvasH;
  }

  /**
   * Apply the current host-element size synchronously, then start observing it
   * for subsequent resizes. Idempotent: a second call while already observing
   * is a no-op. Pair with {@link stop} to disconnect.
   * With a null target, applies once using the initial canvas size and does
   * not observe.
   */
  start(): void {
    if (this.observer) return;

    this.runawayStreak = 0;
    this.runawayWarned = false;
    this.frozen = false;

    this.armRatioQuery();

    if (!this.target) {
      this.apply(this.canvasW, this.canvasH);
      return;
    }

    // A resize listener can replace the fit or tear down the renderer.
    // Install the observer first so stop() can disconnect it in either case.
    if (typeof ResizeObserver !== "undefined") this.observeHost(this.target);
    const { width, height } = this.measure(this.target);
    if (width > 0 && height > 0) {
      this.apply(width, height);
    }
  }

  private observeHost(target: HTMLElement): void {
    const observer = new ResizeObserver((entries) => {
      if (observer !== this.observer) return;
      const entry = entries[0];
      if (!entry) return;
      // Read the host element's content box, not its border box. The canvas is
      // a block-level child (the renderer forces `display:block`) laid out
      // inside that content box; measuring the element's border box would
      // re-add padding+border to the canvas on every apply and the observer
      // would chase its own output. contentBoxSize already excludes both.
      const size = entry.contentBoxSize?.[0];
      const w = size ? size.inlineSize : entry.contentRect.width;
      const h = size ? size.blockSize : entry.contentRect.height;
      if (w <= 0 || h <= 0) return;
      if (w === this.canvasW && h === this.canvasH) {
        this.runawayStreak = 0;
        return;
      }
      if (this.frozen) return;

      // A host element with no bounded height of its own is sized by the canvas
      // we just put in it, so each apply can make it measure slightly larger
      // and the observer re-fires forever. `display:block` kills the common
      // ~4px descender; this catches the residual (canvas margin, sub-pixel /
      // DPR rounding, wrapper elements): a small monotonic growth on one axis
      // with the other axis exactly stable, sustained for the limit.
      const dw = w - this.canvasW;
      const dh = h - this.canvasH;
      const creeping =
        (dh > 0 && dh <= RUNAWAY_STEP_PX && w === this.canvasW) ||
        (dw > 0 && dw <= RUNAWAY_STEP_PX && h === this.canvasH);
      this.runawayStreak = creeping ? this.runawayStreak + 1 : 0;

      if (this.runawayStreak >= RUNAWAY_LIMIT) {
        this.frozen = true;
        if (!this.runawayWarned) {
          this.runawayWarned = true;
          // The two `creeping` branches are mutually exclusive (`w ===
          // canvasW` forces `dw === 0`, contradicting `dw > 0`), so a
          // positive `dh` unambiguously identifies the runaway axis.
          const axis = dh > 0 ? "height" : "width";
          console.warn(
            `FitController: the fit container's ${axis} is being driven ` +
              `by the canvas inside it — it grows on every resize and ` +
              `never settles. The renderer sets \`display:block\` on the ` +
              `canvas to prevent this; the loop persists when the ` +
              `container has no bounded ${axis} of its own. Give it an ` +
              `explicit or bounded ${axis} (e.g. \`${axis}:100%\` under a ` +
              `sized ancestor, or \`max-${axis}\`). Auto-resize frozen at ` +
              `${this.canvasW}×${this.canvasH}px.`,
          );
        }
        return;
      }

      this.apply(w, h);
    });
    this.observer = observer;
    observer.observe(target);
  }

  /**
   * Stop observing and release the ResizeObserver. Removes the letterbox
   * mask from the stage so re-installing fit (or destroying the renderer)
   * doesn't leave a dangling Graphics child. Leaves the scale/position
   * transform on the stage untouched.
   */
  stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.releaseRatioQuery();
    this.removeLetterboxMask();
  }

  /** Change density at the current fit, even while host resizing is frozen. */
  setResolution(resolution: number, followDevicePixelRatio: boolean): void {
    this.followDevicePixelRatio = followDevicePixelRatio;
    if (followDevicePixelRatio) this.armRatioQuery();
    else this.releaseRatioQuery();
    if (this.app.renderer.resolution !== resolution) {
      this.resizeCanvas(this.canvasW, this.canvasH, resolution);
    }
  }

  /**
   * Start following the display's pixel ratio, unless the game fixed the
   * resolution or the controller already follows it.
   */
  private armRatioQuery(): void {
    if (!this.followDevicePixelRatio) return;
    if (this.ratioQuery) return;
    this.listenToRatio();
  }

  /**
   * Listen for the current ratio ceasing to match. The query names one ratio,
   * so the listener arms a fresh query for the new one before resizing the
   * canvas at its unchanged CSS size. The density is independent of that size,
   * so this runs while auto-resize is frozen too.
   */
  private listenToRatio(): void {
    if (typeof window === "undefined") return;
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(
      `(resolution: ${window.devicePixelRatio}dppx)`,
    );
    const listener = (): void => {
      if (query !== this.ratioQuery) return;
      this.releaseRatioQuery();
      this.setResolution(window.devicePixelRatio, true);
    };
    query.addEventListener("change", listener);
    this.ratioQuery = query;
    this.ratioListener = listener;
  }

  private releaseRatioQuery(): void {
    if (this.ratioQuery && this.ratioListener) {
      this.ratioQuery.removeEventListener("change", this.ratioListener);
    }
    this.ratioQuery = null;
    this.ratioListener = null;
  }

  /** Update mode and/or target without rebuilding the controller. */
  reconfigure(mode: FitMode, target: HTMLElement | null): void {
    const targetChanged = target !== this.target;
    this.mode = mode;
    this.target = target;
    if (targetChanged) {
      this.observer?.disconnect();
      this.observer = null;
      this.start();
    } else if (this.target) {
      const { width, height } = this.measure(this.target);
      if (width > 0 && height > 0) this.apply(width, height);
    } else {
      this.apply(this.canvasW, this.canvasH);
    }
  }

  get currentMode(): FitMode {
    return this.mode;
  }

  get currentTarget(): HTMLElement | null {
    return this.target;
  }

  get canvasSize(): { width: number; height: number } {
    return { width: this.canvasW, height: this.canvasH };
  }

  get currentTransform(): Readonly<FitTransform> {
    return this.transform;
  }

  /** CSS pixels relative to the canvas → virtual-space pixels. */
  canvasToVirtual(x: number, y: number): Vec2 {
    const { scaleX, scaleY, offsetX, offsetY } = this.transform;
    return new Vec2((x - offsetX) / scaleX, (y - offsetY) / scaleY);
  }

  /** Virtual-space pixels → CSS pixels relative to the canvas. */
  virtualToCanvas(x: number, y: number): Vec2 {
    const { scaleX, scaleY, offsetX, offsetY } = this.transform;
    return new Vec2(x * scaleX + offsetX, y * scaleY + offsetY);
  }

  /**
   * Where the declared virtual rectangle sits on the canvas, in CSS pixels.
   * Useful for positioning DOM overlays over the play area, cropping
   * screenshots to gameplay, or mapping CSS-coord picking regions. Derived
   * from the stage transform: `{ x: offsetX, y: offsetY, width: vW*scaleX,
   * height: vH*scaleY }`.
   */
  get virtualCanvasRect(): CanvasRect {
    const { scaleX, scaleY, offsetX, offsetY } = this.transform;
    return {
      x: offsetX,
      y: offsetY,
      width: this.virtualWidth * scaleX,
      height: this.virtualHeight * scaleY,
    };
  }

  /**
   * Full canvas extent expressed in virtual-space pixels. Unlike
   * {@link visibleVirtualRect} this is NOT clamped to the declared virtual
   * bounds — under `letterbox` / `expand` on an off-aspect host element it
   * extends past `virtualSize` on the unscaled axis (negative `x`/`y` or
   * `width`/`height` greater than the virtual dimension). Under `cover` it
   * equals `visibleVirtualRect`; under `stretch` it equals the virtual rect.
   */
  get visibleCanvasRect(): VirtualRect {
    const { scaleX, scaleY, offsetX, offsetY } = this.transform;
    // `+ 0` normalizes `-0` (e.g. when `offsetX === 0`) so consumer
    // comparisons with strict equality / `Object.is` don't trip up.
    const x = -offsetX / scaleX + 0;
    const y = -offsetY / scaleY + 0;
    const width = this.canvasW / scaleX;
    const height = this.canvasH / scaleY;
    return { x, y, width, height };
  }

  /**
   * The sub-rectangle of the declared virtual space (0..virtualWidth,
   * 0..virtualHeight) that is actually on-screen, clamped to the virtual
   * bounds. Use this to anchor HUD / UI to what the player can see, while
   * gameplay continues to use the full `virtualSize` as its play area.
   *
   * - `letterbox` / `expand` / `stretch`: always the full virtual rect (no cropping).
   * - `cover`: a strict sub-rect — the long axis is cropped by the canvas
   *   edges. Example: under a 1000×600 host element with 400×300 virtual, cover
   *   scales to 2.5 and crops 30 virtual pixels off each of top / bottom,
   *   so `visibleVirtualRect` is `{ x: 0, y: 30, width: 400, height: 240 }`.
   */
  get visibleVirtualRect(): VirtualRect {
    const { scaleX, scaleY, offsetX, offsetY } = this.transform;
    // Inverse-transform the canvas corners back into virtual space.
    const xStart = -offsetX / scaleX;
    const xEnd = (this.canvasW - offsetX) / scaleX;
    const yStart = -offsetY / scaleY;
    const yEnd = (this.canvasH - offsetY) / scaleY;
    // Clamp to the declared virtual rect — matters for `cover`; no-op
    // otherwise since letterbox/stretch already stay within bounds.
    const x = Math.max(0, xStart);
    const y = Math.max(0, yStart);
    const width = Math.max(0, Math.min(this.virtualWidth, xEnd) - x);
    const height = Math.max(0, Math.min(this.virtualHeight, yEnd) - y);
    return { x, y, width, height };
  }

  /**
   * Rectangles of virtual space that are currently off-screen (inside
   * `virtualSize` but outside `visibleVirtualRect`). Gameplay still runs
   * in these regions — they are just clipped by the canvas edges.
   *
   * - `letterbox` / `expand` / `stretch`: always `[]` (nothing cropped inside virtual).
   * - `cover`: 1 or 2 strips on the cropped axis (top + bottom on a wide host
   *   element; left + right on a tall one). Example: under a 1000×600 element
   *   with 400×300 virtual, cover crops 30 px off top/bottom, so the rects are
   *   `[{x:0,y:0,w:400,h:30}, {x:0,y:270,w:400,h:30}]`.
   *
   * Strips are returned in axis order: top-then-bottom or left-then-right.
   * Zero-sized strips are omitted.
   */
  get croppedVirtualRects(): readonly VirtualRect[] {
    const vis = this.visibleVirtualRect;
    const vw = this.virtualWidth;
    const vh = this.virtualHeight;
    const out: VirtualRect[] = [];
    // Top strip
    if (vis.y > 0) {
      out.push({ x: 0, y: 0, width: vw, height: vis.y });
    }
    // Bottom strip
    const bottomStart = vis.y + vis.height;
    if (bottomStart < vh) {
      out.push({
        x: 0,
        y: bottomStart,
        width: vw,
        height: vh - bottomStart,
      });
    }
    // Left strip (only if not already captured by top/bottom which span full width)
    if (vis.x > 0) {
      out.push({ x: 0, y: vis.y, width: vis.x, height: vis.height });
    }
    // Right strip
    const rightStart = vis.x + vis.width;
    if (rightStart < vw) {
      out.push({
        x: rightStart,
        y: vis.y,
        width: vw - rightStart,
        height: vis.height,
      });
    }
    return out;
  }

  /**
   * Rectangles of the visible canvas that sit OUTSIDE the declared virtual
   * rect — the letterbox/expand "bars" expressed in virtual-space pixels.
   * Geometric complement of `virtualRect` inside {@link visibleCanvasRect}.
   *
   * Populated whenever the host element's aspect doesn't match virtual and
   * there's canvas area beyond virtual: true under `letterbox` and `expand`,
   * empty under `cover` (virtual always covers the canvas) and `stretch`
   * (virtual exactly fills the canvas).
   *
   * Under `expand` these are the "play-adjacent" strips the game is expected
   * to draw into — fog, parallax, decorative backdrop, bar-anchored HUD.
   * Under `letterbox` they describe where the background-color bars land, so
   * the same rects can drive optional bar customization on top of a
   * letterbox render.
   *
   * Strips are returned in axis order: top-then-bottom on tall host elements,
   * left-then-right on wide ones. Zero-sized strips are omitted.
   */
  get extendedVirtualRects(): readonly VirtualRect[] {
    const vc = this.visibleCanvasRect;
    const vw = this.virtualWidth;
    const vh = this.virtualHeight;
    const out: VirtualRect[] = [];
    // Top strip
    if (vc.y < 0) {
      out.push({ x: vc.x, y: vc.y, width: vc.width, height: -vc.y });
    }
    // Bottom strip
    const vcBottom = vc.y + vc.height;
    if (vcBottom > vh) {
      out.push({ x: vc.x, y: vh, width: vc.width, height: vcBottom - vh });
    }
    // Left strip (only the portion not already captured by full-width top/bottom).
    // Full-width strips and full-height strips are mutually exclusive under
    // letterbox/expand (only one axis of bars exists at a time), so we can
    // safely emit the side strips keyed to the visible-inside-virtual band.
    const insideTop = Math.max(0, vc.y);
    const insideBottom = Math.min(vh, vcBottom);
    const insideHeight = Math.max(0, insideBottom - insideTop);
    if (vc.x < 0) {
      out.push({
        x: vc.x,
        y: insideTop,
        width: -vc.x,
        height: insideHeight,
      });
    }
    const vcRight = vc.x + vc.width;
    if (vcRight > vw) {
      out.push({
        x: vw,
        y: insideTop,
        width: vcRight - vw,
        height: insideHeight,
      });
    }
    return out;
  }

  private measure(el: HTMLElement): { width: number; height: number } {
    // Match the ResizeObserver path: return the content box, not the
    // border-box. `getBoundingClientRect()` always reports border-box, so
    // subtract padding + border via computed style. Without this, the
    // initial synchronous apply (before any observer fire) sizes the canvas
    // to the host element's outer rect; on an element without an explicit
    // height that pushes it taller, and the observer then chases it.
    const rect = el.getBoundingClientRect();
    if (typeof getComputedStyle === "undefined") {
      return { width: rect.width, height: rect.height };
    }
    const style = getComputedStyle(el);
    const padX =
      (parseFloat(style.paddingLeft) || 0) +
      (parseFloat(style.paddingRight) || 0);
    const padY =
      (parseFloat(style.paddingTop) || 0) +
      (parseFloat(style.paddingBottom) || 0);
    const borderX =
      (parseFloat(style.borderLeftWidth) || 0) +
      (parseFloat(style.borderRightWidth) || 0);
    const borderY =
      (parseFloat(style.borderTopWidth) || 0) +
      (parseFloat(style.borderBottomWidth) || 0);
    return {
      width: Math.max(0, rect.width - padX - borderX),
      height: Math.max(0, rect.height - padY - borderY),
    };
  }

  private resizeCanvas(
    width: number,
    height: number,
    resolution?: number,
  ): void {
    const { renderer } = this.app;
    if (resolution === undefined) renderer.resize(width, height);
    else renderer.resize(width, height, resolution);

    // Pixi autoDensity divides the rounded backing dimensions by resolution
    // when it writes the CSS size (801px at 0.5 becomes 802px). Restore the
    // box used by fit and input before a content-sized host can observe it.
    if (!renderer.view?.autoDensity) return;
    const style = this.app.canvas?.style;
    if (style) {
      style.width = `${width}px`;
      style.height = `${height}px`;
    }
  }

  private apply(hostW: number, hostH: number): void {
    const vW = this.virtualWidth;
    const vH = this.virtualHeight;

    let scaleX: number;
    let scaleY: number;
    let offsetX: number;
    let offsetY: number;

    if (this.mode === "stretch") {
      scaleX = hostW / vW;
      scaleY = hostH / vH;
      offsetX = 0;
      offsetY = 0;
    } else {
      // letterbox + expand share the same transform (uniform min-scale,
      // centered). They differ only in rendering convention: letterbox
      // paints the leftover canvas with the app background color, expand
      // lets the game draw into it. Exposed via `extendedVirtualRects`.
      const scale =
        this.mode === "cover"
          ? Math.max(hostW / vW, hostH / vH)
          : Math.min(hostW / vW, hostH / vH);
      scaleX = scale;
      scaleY = scale;
      offsetX = (hostW - vW * scale) / 2;
      offsetY = (hostH - vH * scale) / 2;
    }

    this.resizeCanvas(hostW, hostH);
    this.stage.scale.set(scaleX, scaleY);
    this.stage.position.set(offsetX, offsetY);

    this.canvasW = hostW;
    this.canvasH = hostH;
    this.transform = { scaleX, scaleY, offsetX, offsetY };

    // Letterbox is documented as "leftover space painted with backgroundColor"
    // — i.e. bars are blank. Without a mask, content drawn at stage-local
    // coords outside (0,0,vW,vH) leaks into the bars (visible whenever the
    // game's world is larger than the virtual rect, e.g. a side-scroller
    // wider than the viewport). Install a clip rect to enforce the doc'd
    // contract. `expand`, `cover`, and `stretch` deliberately don't clip:
    // `expand` lets the game draw into bars on purpose, `cover` and
    // `stretch` fully cover the canvas already.
    this.applyLetterboxMask();
    this.onApply?.();
  }

  private applyLetterboxMask(): void {
    if (this.mode === "letterbox") {
      if (!this.letterboxMask) {
        // Don't clobber a pre-existing stage mask. Letterbox clipping is a
        // fit-level convenience; a caller-installed `stage.mask` is the
        // explicit escape hatch and takes precedence. Removal is also
        // defensive — `removeLetterboxMask` only clears `stage.mask` when
        // it still points at our Graphics. The comparison must be loose:
        // pixi's `Container.mask` getter reads through an internal effect
        // object, so an unmasked container reports `undefined`, not `null`.
        if (this.stage.mask != null) return;
        this.letterboxMask = new Graphics();
        this.stage.addChild(this.letterboxMask);
        this.stage.mask = this.letterboxMask;
      }
      this.letterboxMask
        .clear()
        .rect(0, 0, this.virtualWidth, this.virtualHeight)
        .fill(0xffffff);
      return;
    }
    this.removeLetterboxMask();
  }

  private removeLetterboxMask(): void {
    if (!this.letterboxMask) return;
    if (this.stage.mask === this.letterboxMask) {
      this.stage.mask = null;
    }
    this.stage.removeChild(this.letterboxMask);
    this.letterboxMask.destroy();
    this.letterboxMask = null;
  }
}
