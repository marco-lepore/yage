import { Entity, Transform } from "@yagejs/core";
import { BlurFilter } from "pixi.js";
import {
  GraphicsComponent,
  RendererKey,
  SceneRenderTreeKey,
  rawFilter,
} from "@yagejs/renderer";
import type {
  EffectFactory,
  EffectHandle,
  EffectsHost,
} from "@yagejs/renderer";
import { colorGrade } from "@yagejs/effects";
import { CaseProbe } from "../probe.js";
import type { CaseReading } from "../probe.js";
import type { BaselinePixel } from "../types.js";
import type { BaselineScene } from "../cases.js";

// Two world layers above the lighting overlay, so their pixels are unlit, and
// a HUD layer above everything. The rects sit in the bottom strip, away from
// the other cases' drawings.
const LAYER_A = "world-scope-a";
const LAYER_B = "world-scope-b";
const LAYER_HUD = "world-scope-hud";

/** A world swatch, on the lower world layer. */
const WORLD_SWATCH = { x: 20, y: 310, width: 40, height: 40 };
/** A HUD swatch, on the screen-space layer above the world. */
const HUD_SWATCH = { x: 580, y: 310, width: 40, height: 40 };
/** Two rects of one colour that meet at x = 160, one on each world layer. */
const SEAM_LEFT = { x: 100, y: 300, width: 60, height: 52 };
const SEAM_RIGHT = { x: 160, y: 300, width: 60, height: 52 };

/** Where the case reads the canvas, in virtual pixels. */
const POINTS = {
  world: [40, 330],
  hud: [600, 330],
  seam: [160, 326],
  seamInside: [130, 326],
  /** Just left of the left seam rect, where a blur spreads its white. */
  seamOutside: [96, 326],
} as const satisfies Record<string, readonly [number, number]>;

type PointName = keyof typeof POINTS;
type Pixels = Record<PointName, BaselinePixel>;

/** What the case measured. Every colour is `[r, g, b, a]`. */
interface WorldScopeMeasurements {
  /** The canvas with no effect attached. */
  plain: Pixels;
  /** With a world-scope negative grade. */
  worldGrade: Pixels;
  /** With a scene-scope negative grade. */
  sceneGrade: Pixels;
  /** With one world-scope blur; `null` unless the page asked (`worldBlur=1`). */
  worldBlur: Pixels | null;
  /** With the same blur on each of the two world layers; `null` likewise. */
  layerBlur: Pixels | null;
  /**
   * Filter pushes a world-scope effect adds to one frame: the filtered
   * containers Pixi draws through filters. A blur runs several GPU passes
   * inside its one push.
   */
  worldPushes: number;
}

/** What the world-scope case reports: its measurements, `null` until taken. */
export interface WorldScopeReading extends CaseReading {
  /** Whether the measurements were taken. */
  measured: boolean;
  plain: Pixels | null;
  worldGrade: Pixels | null;
  sceneGrade: Pixels | null;
  worldBlur: Pixels | null;
  layerBlur: Pixels | null;
  worldPushes: number | null;
}

/** A blur strong enough to reach across the seam. */
function blur(): EffectFactory {
  const filter = new BlurFilter({ strength: 8, resolution: "inherit" });
  return rawFilter(filter);
}

/**
 * Draws world content and a HUD, then measures what a world-scope effect
 * covers: it attaches each effect, draws one frame, reads the canvas and
 * removes the effect again within one update, so no other case's frame ever
 * shows it.
 */
export class WorldScopeProbe extends CaseProbe {
  private readonly renderer = this.service(RendererKey);
  private readonly tree = this.service(SceneRenderTreeKey);
  private frames = 0;
  private result: WorldScopeMeasurements | undefined;

  update(): void {
    this.frames += 1;
    if (this.frames === 2) this.result = this.measure();
  }

  get settled(): boolean {
    return this.result !== undefined;
  }

  reading(): WorldScopeReading {
    return {
      measured: this.result !== undefined,
      plain: this.result?.plain ?? null,
      worldGrade: this.result?.worldGrade ?? null,
      sceneGrade: this.result?.sceneGrade ?? null,
      worldBlur: this.result?.worldBlur ?? null,
      layerBlur: this.result?.layerBlur ?? null,
      worldPushes: this.result?.worldPushes ?? null,
    };
  }

  private measure(): WorldScopeMeasurements {
    const negative = (): EffectFactory => colorGrade({ preset: "negative" });
    const layers = [this.tree.get(LAYER_A).fx, this.tree.get(LAYER_B).fx];
    const pushesWithout = this.countPushes();
    const world = this.tree.world.fx.addEffect(negative());
    const pushesWith = this.countPushes();
    world.remove();
    return {
      plain: this.read(),
      worldGrade: this.readWith([this.tree.world.fx], negative),
      sceneGrade: this.readWith([this.tree.fx], negative),
      // The blurs run several full-canvas passes each, which takes seconds
      // on a slow machine at a high device scale factor, so only the page
      // that reads them asks for them.
      ...(this.measuresBlur()
        ? {
            worldBlur: this.readWith([this.tree.world.fx], blur),
            layerBlur: this.readWith(layers, blur),
          }
        : { worldBlur: null, layerBlur: null }),
      worldPushes: pushesWith - pushesWithout,
    };
  }

  private measuresBlur(): boolean {
    return (this.scene as BaselineScene).measurements.worldBlur;
  }

  /** Read the canvas with one effect from `make` on each of `hosts`. */
  private readWith(
    hosts: readonly EffectsHost[],
    make: () => EffectFactory,
  ): Pixels {
    const handles: EffectHandle[] = hosts.map((host) => host.addEffect(make()));
    try {
      return this.read();
    } finally {
      for (const handle of handles) handle.remove();
    }
  }

  /** Filter pushes one frame makes. */
  private countPushes(): number {
    const filters = this.renderer.application.renderer.filter;
    const push = filters.push;
    let count = 0;
    filters.push = function (this: typeof filters, ...args) {
      count += 1;
      return push.apply(this, args);
    };
    try {
      this.renderer.render();
    } finally {
      filters.push = push;
    }
    return count;
  }

  /** Draw one frame and read every point, as the test profile reads pixels. */
  private read(): Pixels {
    // Draw and copy in one task: the browser clears the drawing buffer once
    // it has composited the page.
    this.renderer.render();
    const canvas = this.renderer.canvas;
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext("2d", { willReadFrequently: true });
    if (ctx === null) {
      throw new Error("Baseline world-scope: the page offers no 2d context.");
    }
    ctx.drawImage(canvas, 0, 0);
    const scale = canvas.width / this.renderer.canvasSize.width;
    const pixels = {} as Pixels;
    for (const name of Object.keys(POINTS) as PointName[]) {
      const [x, y] = POINTS[name];
      const point = this.renderer.virtualToCanvas(x, y);
      const data = ctx.getImageData(
        Math.round(point.x * scale),
        Math.round(point.y * scale),
        1,
        1,
      ).data;
      pixels[name] = [data[0]!, data[1]!, data[2]!, data[3]!];
    }
    return pixels;
  }
}

/** One rect drawn on `layer`. */
function rect(
  layer: string,
  area: { x: number; y: number; width: number; height: number },
  color: number,
): GraphicsComponent {
  return new GraphicsComponent({ layer }).draw((g) => {
    g.rect(area.x, area.y, area.width, area.height).fill({ color });
  });
}

/** World content on two world layers, a HUD above them, and the probe. */
export class WorldScopeCase extends Entity {
  setup(): void {
    const tree = this.scene.use(SceneRenderTreeKey);
    // Above the lighting overlay (order 900), below the UI layer (1000).
    tree.ensureLayer({ name: LAYER_A, order: 950 });
    tree.ensureLayer({ name: LAYER_B, order: 960 });
    tree.ensureLayer({ name: LAYER_HUD, order: 1100, space: "screen" });
    this.add(new Transform());
    const parts = [
      rect(LAYER_A, WORLD_SWATCH, 0x3b82f6),
      rect(LAYER_A, SEAM_LEFT, 0xffffff),
      rect(LAYER_B, SEAM_RIGHT, 0xffffff),
      rect(LAYER_HUD, HUD_SWATCH, 0xffffff),
    ];
    // An entity holds one component per class, so each rect is a child.
    for (const [index, part] of parts.entries()) {
      const child = this.spawnChild(`world-scope:${index}`);
      child.add(new Transform());
      child.add(part);
    }
    this.add(new WorldScopeProbe());
  }
}
