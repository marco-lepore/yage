import { Vec2Buffer } from "@yagejs/core";
import type { ErrorBoundary, Scene } from "@yagejs/core";
import type { LightingComposite } from "./LightingComposite.js";
import type { LightOccluder } from "./LightOccluder.js";
import type { LightSource } from "./LightSource.js";
import type {
  AmbientLightOptions,
  BounceBlend,
  LightGrid,
  LightingFallbackReason,
  LightingRenderer,
  LightingRenderFrame,
} from "./types.js";
import { coneFactor, coneInnerCosine, coneOuterCosine } from "./cone.js";
import { LampView, OccluderFootprintPool } from "./occlusion.js";
import type { OccluderFootprint } from "./occlusion.js";
import { FULL_TURN, assertColor, assertUnit, clampUnit } from "./validation.js";

const DEFAULT_AMBIENT_LEVEL = 0.15;
const DEFAULT_AMBIENT_COLOR = 0xffffff;

/**
 * Per-scene light state.
 *
 * `levelAt(x, y)` reports a continuous value from 0 to 1. The ambient level
 * and every radial source contribution are added, then clamped. A source
 * contributes in proportion to how much of its lamp an enabled occluder
 * leaves visible from the point, which for a point lamp is all of it or none;
 * `levelGridInto` answers the same question for a whole grid in one call.
 */
export class LightingWorld {
  private readonly positionScratch = new Vec2Buffer();
  /** Reused footprints, refreshed on the first shadow test of each query. */
  private readonly footprints = new OccluderFootprintPool();
  /** Footprints near enough to shadow the light being summed. */
  private readonly inReach: OccluderFootprint[] = [];
  /** The lamp being summed, as the point being sampled sees it. */
  private readonly lamp = new LampView();
  /** Double-precision cell totals, so a grid cell matches `levelAt` exactly. */
  private accumulator = new Float64Array(0);
  readonly scene: Scene;

  private readonly _sources = new Set<LightSource>();
  private readonly _occluders = new Set<LightOccluder>();
  private readonly errorBoundary: ErrorBoundary | undefined;
  private backend: LightingRenderer | null = null;
  /** The composite the scene's renderer draws its light through, if any. */
  private composite: LightingComposite | null = null;
  /** Set by a renderer factory that built something other than it names. */
  private _fallback: {
    readonly reason: LightingFallbackReason;
    readonly detail: string | null;
  } | null = null;
  private _ambientLevel: number;
  private _ambientColor: number;
  private destroyed = false;

  constructor(
    scene: Scene,
    ambient: AmbientLightOptions = {},
    errorBoundary?: ErrorBoundary,
  ) {
    const level = ambient.level ?? DEFAULT_AMBIENT_LEVEL;
    const color = ambient.color ?? DEFAULT_AMBIENT_COLOR;
    assertUnit(level, "Lighting ambient level");
    assertColor(color, "Lighting ambient color");

    this.scene = scene;
    this._ambientLevel = level;
    this._ambientColor = color;
    this.errorBoundary = errorBoundary;
  }

  /** Every effectively enabled light source in this scene. */
  get sources(): ReadonlySet<LightSource> {
    return this._sources;
  }

  /** Every effectively enabled occluder in this scene. */
  get occluders(): ReadonlySet<LightOccluder> {
    return this._occluders;
  }

  /** Scalar light present where no source reaches. */
  get ambientLevel(): number {
    return this._ambientLevel;
  }

  /** RGB ambient tint used by visual renderers. */
  get ambientColor(): number {
    return this._ambientColor;
  }

  /** Set the ambient light level and optionally its RGB tint. */
  setAmbient(level: number, color: number = this._ambientColor): void {
    assertUnit(level, "Lighting ambient level");
    assertColor(color, "Lighting ambient color");
    if (level === this._ambientLevel && color === this._ambientColor) return;
    this._ambientLevel = level;
    this._ambientColor = color;
  }

  /** Return the combined light level at a world-space point. */
  levelAt(x: number, y: number): number {
    let footprintCount: number | undefined;
    let level = this._ambientLevel;
    for (const source of this._sources) {
      const position = source.getPositionInto(this.positionScratch);
      const sourceX = position.x;
      const sourceY = position.y;
      const dx = x - sourceX;
      const dy = y - sourceY;
      const distanceSquared = dx * dx + dy * dy;
      const radius = source.radius;
      if (distanceSquared >= radius * radius) continue;
      const distance = Math.sqrt(distanceSquared);
      const coneAngle = source.coneAngle;
      let cone = 1;
      if (coneAngle < FULL_TURN) {
        const rotation = source.rotation;
        cone = coneFactorAt(
          dx,
          dy,
          distance,
          Math.cos(rotation),
          Math.sin(rotation),
          coneOuterCosine(coneAngle),
          coneInnerCosine(coneAngle, source.coneSoftness),
        );
        if (cone === 0) continue;
      }
      let coverage = 1;
      if (source.castShadows) {
        footprintCount ??= this.footprints.refresh(this._occluders);
        const halfSize = source.size / 2;
        if (halfSize === 0) {
          if (this.shadowed(footprintCount, sourceX, sourceY, x, y)) continue;
        } else {
          coverage = this.covered(
            footprintCount,
            sourceX,
            sourceY,
            x,
            y,
            halfSize,
          );
          if (coverage === 0) continue;
        }
      }
      const falloff = 1 - distance / radius;
      level += source.intensity * falloff * coverage * cone;
      if (level >= 1) return 1;
    }
    return clampUnit(level);
  }

  /**
   * Sample a rectangular grid of light levels into `out`, row by row, one
   * sample at each cell's centre. Every cell holds what `levelAt` returns for
   * that centre.
   *
   * Each source is summed over the cells its radius reaches, against the
   * occluders within that radius, so the cost grows with the lit area rather
   * than with the whole grid.
   */
  levelGridInto(out: Float32Array, grid: LightGrid): Float32Array {
    const { x: originX, y: originY, cols, rows, cellWidth, cellHeight } = grid;
    assertPositiveInteger(cols, "cols");
    assertPositiveInteger(rows, "rows");
    assertFinite(originX, "x");
    assertFinite(originY, "y");
    assertPositiveSize(cellWidth, "cellWidth");
    assertPositiveSize(cellHeight, "cellHeight");
    const cellCount = cols * rows;
    if (out.length !== cellCount) {
      throw new RangeError(
        `LightingWorld.levelGridInto: out must hold cols * rows samples ` +
          `(${cellCount}), got ${out.length}.`,
      );
    }

    const levels = this.ensureAccumulator(cellCount);
    levels.fill(this._ambientLevel, 0, cellCount);

    let footprintCount: number | undefined;
    for (const source of this._sources) {
      const position = source.getPositionInto(this.positionScratch);
      const sourceX = position.x;
      const sourceY = position.y;
      const radius = source.radius;
      const intensity = source.intensity;
      const halfSize = source.size / 2;
      const coneAngle = source.coneAngle;
      const coned = coneAngle < FULL_TURN;
      const rotation = source.rotation;
      const aimX = coned ? Math.cos(rotation) : 0;
      const aimY = coned ? Math.sin(rotation) : 0;
      const coneOuter = coneOuterCosine(coneAngle);
      const coneInner = coneInnerCosine(coneAngle, source.coneSoftness);

      const minCol = Math.max(
        0,
        Math.ceil((sourceX - radius - originX) / cellWidth - 0.5),
      );
      const maxCol = Math.min(
        cols - 1,
        Math.floor((sourceX + radius - originX) / cellWidth - 0.5),
      );
      const minRow = Math.max(
        0,
        Math.ceil((sourceY - radius - originY) / cellHeight - 0.5),
      );
      const maxRow = Math.min(
        rows - 1,
        Math.floor((sourceY + radius - originY) / cellHeight - 0.5),
      );
      if (minCol > maxCol || minRow > maxRow) continue;

      const inReach = this.inReach;
      const lamp = this.lamp;
      inReach.length = 0;
      if (source.castShadows) {
        footprintCount ??= this.footprints.refresh(this._occluders);
        // Rays run from a cell to anywhere on the lamp, so a wide lamp reaches
        // its own half-width past the light's radius.
        const reach = radius + halfSize;
        for (let i = 0; i < footprintCount; i++) {
          const footprint = this.footprints.get(i);
          if (!footprint.withinRange(sourceX, sourceY, reach)) continue;
          if (footprint.contains(sourceX, sourceY)) continue;
          inReach.push(footprint);
        }
      }

      for (let row = minRow; row <= maxRow; row++) {
        const y = originY + (row + 0.5) * cellHeight;
        const rowStart = row * cols;
        for (let col = minCol; col <= maxCol; col++) {
          const index = rowStart + col;
          if (levels[index]! >= 1) continue;
          const x = originX + (col + 0.5) * cellWidth;
          const dx = x - sourceX;
          const dy = y - sourceY;
          const distanceSquared = dx * dx + dy * dy;
          if (distanceSquared >= radius * radius) continue;
          const distance = Math.sqrt(distanceSquared);
          let cone = 1;
          if (coned) {
            cone = coneFactorAt(
              dx,
              dy,
              distance,
              aimX,
              aimY,
              coneOuter,
              coneInner,
            );
            if (cone === 0) continue;
          }
          let coverage = 1;
          if (halfSize === 0) {
            let blocked = false;
            for (const footprint of inReach) {
              if (!footprint.blocks(sourceX, sourceY, x, y)) continue;
              blocked = true;
              break;
            }
            if (blocked) continue;
          } else if (lamp.aimAt(x, y, sourceX, sourceY, halfSize)) {
            for (const footprint of inReach) {
              footprint.projectShadow(lamp);
              if (lamp.blocked) break;
            }
            coverage = lamp.litShare;
            if (coverage === 0) continue;
          }
          levels[index] =
            levels[index]! +
            intensity * (1 - distance / radius) * coverage * cone;
        }
      }
    }

    for (let i = 0; i < cellCount; i++) out[i] = clampUnit(levels[i]!);
    return out;
  }

  /** Whether an occluder stands between a light and a point. */
  private shadowed(
    footprintCount: number,
    sourceX: number,
    sourceY: number,
    x: number,
    y: number,
  ): boolean {
    for (let i = 0; i < footprintCount; i++) {
      const footprint = this.footprints.get(i);
      // A light inside an occluder shines out of it rather than being
      // swallowed by it, so a lamp mounted on a pillar still lights the room.
      if (footprint.contains(sourceX, sourceY)) continue;
      if (footprint.blocks(sourceX, sourceY, x, y)) return true;
    }
    return false;
  }

  /**
   * Share of a lamp of half-width `halfSize` that reaches a point, from 0 to
   * 1. An occluder that holds the light is skipped, as it is for a point lamp.
   */
  private covered(
    footprintCount: number,
    sourceX: number,
    sourceY: number,
    x: number,
    y: number,
    halfSize: number,
  ): number {
    const lamp = this.lamp;
    if (!lamp.aimAt(x, y, sourceX, sourceY, halfSize)) return 1;
    for (let i = 0; i < footprintCount; i++) {
      const footprint = this.footprints.get(i);
      if (footprint.contains(sourceX, sourceY)) continue;
      footprint.projectShadow(lamp);
      if (lamp.blocked) return 0;
    }
    return lamp.litShare;
  }

  private ensureAccumulator(cellCount: number): Float64Array {
    if (this.accumulator.length < cellCount) {
      this.accumulator = new Float64Array(cellCount);
    }
    return this.accumulator;
  }

  /** Register a source. Components call this while effectively enabled. */
  registerSource(source: LightSource): void {
    if (this._sources.has(source)) return;
    this._sources.add(source);
  }

  /** Remove a source without destroying it. */
  unregisterSource(source: LightSource): void {
    this._sources.delete(source);
  }

  /** Register renderer-neutral shadow geometry. */
  registerOccluder(occluder: LightOccluder): void {
    if (this._occluders.has(occluder)) return;
    this._occluders.add(occluder);
  }

  /** Remove renderer-neutral shadow geometry without destroying it. */
  unregisterOccluder(occluder: LightOccluder): void {
    this._occluders.delete(occluder);
  }

  /** @internal Why the shader renderer's fallback drew this scene. */
  _noteFallback(reason: LightingFallbackReason, detail: string | null): void {
    this._fallback = { reason, detail };
  }

  /** @internal The fallback record, or `null` when none was chosen. */
  get _fallbackRecord(): {
    readonly reason: LightingFallbackReason;
    readonly detail: string | null;
  } | null {
    return this._fallback;
  }

  /**
   * @internal Registered by the {@link LightingComposite} the scene's
   * renderer draws through, so the bounce blend has one owner.
   */
  _attachComposite(composite: LightingComposite): void {
    this.composite = composite;
  }

  /** @internal The bounce blend the composite draws, or `null` without one. */
  get _bounceBlend(): BounceBlend | null {
    return this.composite?.bounceBlend ?? null;
  }

  /** @internal Read the bounce blend again on a replacement context. */
  _followGraphicsContext(): void {
    this.composite?._followGraphicsContext();
  }

  /** @internal */
  _attachRenderer(renderer: LightingRenderer): void {
    if (this.backend) {
      throw new Error(
        `LightingWorld for scene "${this.scene.name}" already has a renderer.`,
      );
    }
    this.backend = renderer;
  }

  /** @internal */
  _render(frame: LightingRenderFrame): void {
    const backend = this.backend;
    if (!backend) return;
    if (this.errorBoundary) {
      this.errorBoundary.wrapCallback(() => backend.render(frame), {
        kind: "Lighting renderer",
        scene: this.scene.name,
      });
      return;
    }
    backend.render(frame);
  }

  /** Release the renderer and clear registered scene state. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const backend = this.backend;
    this.backend = null;
    this.composite = null;
    try {
      if (backend && this.errorBoundary) {
        this.errorBoundary.wrapCallback(() => backend.destroy(), {
          kind: "Lighting renderer teardown",
          scene: this.scene.name,
        });
      } else {
        backend?.destroy();
      }
    } finally {
      this._sources.clear();
      this._occluders.clear();
    }
  }
}

/**
 * How much of a light a cone lets reach a point, from 0 outside it to 1
 * inside. `aimX`/`aimY` is the cone's unit direction; a point standing on the
 * lamp has no direction and counts as fully lit.
 */
function coneFactorAt(
  dx: number,
  dy: number,
  distance: number,
  aimX: number,
  aimY: number,
  outer: number,
  inner: number,
): number {
  if (distance === 0) return 1;
  return coneFactor((dx * aimX + dy * aimY) / distance, outer, inner);
}

function assertPositiveInteger(value: number, name: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(
      `LightingWorld.levelGridInto: ${name} must be a positive integer, got ${value}.`,
    );
  }
}

function assertPositiveSize(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(
      `LightingWorld.levelGridInto: ${name} must be a finite number greater than 0, got ${value}.`,
    );
  }
}

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `LightingWorld.levelGridInto: ${name} must be a finite number, got ${value}.`,
    );
  }
}
