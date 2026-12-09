import { FillGradient } from "pixi.js";
import type { GradientFill } from "./public-types.js";

/** A single color stop along a gradient, with yage's numeric color + alpha pair. */
export interface GradientStop {
  /** Position along the gradient, a finite number from 0 (start) to 1 (end). */
  offset: number;
  /** Color as 0xRRGGBB, an integer from 0x000000 to 0xffffff. */
  color: number;
  /** Opacity, a finite number from 0 to 1. Default: 1. */
  alpha?: number;
}

/**
 * How gradient coordinates are interpreted.
 *
 * - `"local"` — `start`/`end` (or `innerCenter`/`outerCenter`) are in the 0-1
 *   space of the shape the gradient fills. A vertical gradient from {0,0} to
 *   {0,1} scales to cover any rect it's applied to. This is the default.
 * - `"global"` — coordinates are absolute world/screen pixels. Useful when
 *   multiple shapes should share a single gradient "ruler."
 */
export type GradientSpace = "local" | "global";

/** Options for {@link linearGradient}. */
export interface LinearGradientOptions {
  stops: readonly GradientStop[];
  /**
   * Shorthand for common orientations. Ignored if {@link start} / {@link end}
   * are provided. Default: `"vertical"`.
   */
  axis?: "horizontal" | "vertical";
  /** Explicit start point. Overrides `axis`. */
  start?: { x: number; y: number };
  /** Explicit end point. Overrides `axis`. */
  end?: { x: number; y: number };
  /** Coordinate space for `start`/`end`. Default: `"local"`. */
  space?: GradientSpace;
}

/** Options for {@link radialGradient}. */
export interface RadialGradientOptions {
  stops: readonly GradientStop[];
  /** Center of the gradient. Default: `{ x: 0.5, y: 0.5 }` in local space. */
  center?: { x: number; y: number };
  /**
   * Center of the outer (end) circle. Default: same as {@link center}.
   * Set to a different point for offset / non-concentric radial gradients
   * (rim lighting, directional glows).
   */
  outerCenter?: { x: number; y: number };
  /** Radius of the inner (start) circle. Default: `0`. */
  innerRadius?: number;
  /** Radius of the outer (end) circle. Default: `0.5` in local space. */
  outerRadius?: number;
  /** Coordinate space for centers and radii. Default: `"local"`. */
  space?: GradientSpace;
}

/** A stop in the numeric form Pixi takes: channels 0-255, alpha 0-1. */
interface NumericColorStop {
  offset: number;
  color: { r: number; g: number; b: number; a: number };
}

function isUnit(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

/**
 * Throw for the first stop value that is out of range, before any gradient
 * is created. `context` is the factory's name.
 */
function assertStops(context: string, stops: readonly GradientStop[]): void {
  stops.forEach((stop, index) => {
    const at = `${context}: stops[${index}]`;
    if (!isUnit(stop.offset)) {
      throw new RangeError(
        `${at}.offset must be a finite number from 0 to 1, got ${stop.offset}`,
      );
    }
    if (
      !Number.isInteger(stop.color) ||
      stop.color < 0 ||
      stop.color > 0xffffff
    ) {
      throw new RangeError(
        `${at}.color must be an integer from 0x000000 to 0xffffff, got ${stop.color}`,
      );
    }
    if (stop.alpha !== undefined && !isUnit(stop.alpha)) {
      throw new RangeError(
        `${at}.alpha must be a finite number from 0 to 1, got ${stop.alpha}`,
      );
    }
  });
}

/**
 * Split a stop's 0xRRGGBB color into numeric channels. The stop never
 * becomes a CSS string, so an alpha below 1e-6 (which JavaScript prints in
 * exponent notation) stays a valid color.
 */
function stopToNumericColor(stop: GradientStop): NumericColorStop {
  return {
    offset: stop.offset,
    color: {
      r: (stop.color >> 16) & 0xff,
      g: (stop.color >> 8) & 0xff,
      b: stop.color & 0xff,
      a: stop.alpha ?? 1,
    },
  };
}

/**
 * Create a linear gradient fill usable with `GraphicsComponent` draws
 * (`g.rect(...).fill(myGradient)`).
 *
 * Uses yage-style numeric colors with optional alpha per stop, and a simple
 * axis shorthand for the common vertical/horizontal cases.
 *
 * Returns a `GradientFill` (pixi `FillGradient` under the hood). Call
 * `.destroy()` when you're done with it to release the backing texture —
 * components typically do this in `onDestroy()`.
 *
 * Throws a `RangeError` naming the stop when an `offset`, `color` or `alpha`
 * is out of range; nothing is created.
 */
export function linearGradient(options: LinearGradientOptions): GradientFill {
  assertStops("linearGradient", options.stops);
  const axis = options.axis ?? "vertical";
  const start = options.start ?? { x: 0, y: 0 };
  const end =
    options.end ?? (axis === "horizontal" ? { x: 1, y: 0 } : { x: 0, y: 1 });
  return new FillGradient({
    type: "linear",
    start,
    end,
    colorStops: options.stops.map(stopToNumericColor),
    textureSpace: options.space ?? "local",
  });
}

/**
 * Create a radial gradient fill. In `"local"` space (the default), centers
 * are in the 0-1 range of the filled shape's bounds.
 *
 * Throws a `RangeError` naming the stop when an `offset`, `color` or `alpha`
 * is out of range; nothing is created.
 */
export function radialGradient(options: RadialGradientOptions): GradientFill {
  assertStops("radialGradient", options.stops);
  const center = options.center ?? { x: 0.5, y: 0.5 };
  return new FillGradient({
    type: "radial",
    center,
    outerCenter: options.outerCenter ?? center,
    innerRadius: options.innerRadius ?? 0,
    outerRadius: options.outerRadius ?? 0.5,
    colorStops: options.stops.map(stopToNumericColor),
    textureSpace: options.space ?? "local",
  });
}
