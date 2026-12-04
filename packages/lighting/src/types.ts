import { ServiceKey } from "@yagejs/core";
import type { Scene, Vec2Like } from "@yagejs/core";
import type { CameraComponent, RendererPlugin } from "@yagejs/renderer";
import type { LightingWorld } from "./LightingWorld.js";
import type { LightingWorldManager } from "./LightingWorldManager.js";

/** Scene-scoped lighting state registered by {@link LightingPlugin}. */
export const LightingWorldKey = new ServiceKey<LightingWorld>("lightingWorld", {
  scope: "scene",
  missingHint:
    "A scene has a lighting world only when it declares `lighting` " +
    "(`readonly lighting = true` for the plugin's defaults) and LightingPlugin " +
    "is installed.",
});

/** Engine-scoped owner of every live scene's lighting world. */
export const LightingWorldManagerKey = new ServiceKey<LightingWorldManager>(
  "lightingWorldManager",
);

/** Ambient light present where no source reaches. */
export interface AmbientLightOptions {
  /** Scalar light level used by `levelAt()`. Default `0.15`. */
  level?: number;
  /** RGB tint of ambient light in the drawn picture. Default `0xffffff`. */
  color?: number;
}

/** A spotlight cone on a {@link LightSource}. */
export interface LightConeOptions {
  /**
   * Full spread in radians, above 0 and at most a whole turn. The cone points
   * along the entity's world rotation.
   */
  angle: number;
  /**
   * Share of the spread the light fades across at the cone's edge, from 0 to
   * 1. Default `0`, a cone that ends on a line. A whole-turn cone reaches
   * every direction, so softness does nothing to it.
   */
  softness?: number;
}

/**
 * How the blurred copy of the light meets the light itself.
 *
 * - `"max"` keeps the brighter of the two in each colour channel. Lit areas
 *   and shadow borders stay as drawn; only the dark is lifted.
 * - `"mix"` blends the whole picture toward the blurred copy. The scene's
 *   overall brightness stays the same and every shadow edge softens.
 */
export type BounceBlend = "max" | "mix";

/**
 * Bounced light: a blurred copy of a scene's finished light buffer combined
 * with that buffer, so light creeps past shadow edges and around corners. It
 * is a visual treatment: `LightingWorld.levelAt()` never sees it.
 */
export interface BounceLightOptions {
  /**
   * How strongly the blurred copy shows, from 0 to 1: its brightness under
   * `"max"`, its share of the picture under `"mix"`.
   */
  strength: number;
  /** Blur radius of that copy, in screen pixels. */
  radius: number;
  /** How the copy meets the light. Default `"max"`. */
  blend?: BounceBlend;
}

/**
 * How one lit scene's lighting is drawn, overriding the plugin's defaults.
 * `Scene.lighting = true` lights a scene with the defaults unchanged.
 */
export interface SceneLightingOptions {
  /**
   * Name of an entry in {@link LightingConfig.renderers}. Omit for the
   * plugin's `defaultRenderer`.
   */
  readonly renderer?: string;
  /**
   * Bounced light for this scene. Omit for {@link LightingConfig.bounce};
   * `null` leaves this scene without bounce whatever that default says.
   */
  readonly bounce?: BounceLightOptions | null;
}

/** Values passed to a renderer when its scene is attached. */
export interface LightingRendererContext {
  readonly scene: Scene;
  readonly world: LightingWorld;
  readonly renderer: RendererPlugin;
  /** Bounced light this scene is drawn with, or `null` for none. */
  readonly bounce: BounceLightOptions | null;
}

/** Current view state passed to a lighting renderer once per render phase. */
export interface LightingRenderFrame {
  /** Highest-priority enabled camera in the scene, or `null` for identity coordinates. */
  readonly camera: CameraComponent | null;
  /** Virtual viewport width. */
  readonly width: number;
  /** Virtual viewport height. */
  readonly height: number;
}

/** Why the shader renderer's fallback drew a scene. */
export type LightingFallbackReason = "webgl1" | "shader-rejected";

/** One scene in the `"lighting"` Inspector extension. */
export interface LightingSceneDiagnostics {
  readonly scene: string;
  /** The configured renderer name the scene drew with. */
  readonly renderer: string;
  /** Why the shader renderer's fallback drew it, or `null`. */
  readonly fallback: {
    readonly reason: LightingFallbackReason;
    /** The driver's log for `"shader-rejected"`, else `null`. */
    readonly detail: string | null;
  } | null;
  /** The bounce blend the scene asked for and the one drawn, or `null` without bounce. */
  readonly bounce: {
    readonly requested: BounceBlend;
    readonly drawn: BounceBlend;
  } | null;
}

/**
 * The `"lighting"` Inspector extension, registered by `LightingPlugin`. Read
 * it with `inspector.getExtension<LightingDiagnostics>("lighting")`.
 */
export interface LightingDiagnostics {
  /** One entry per scene with a lighting world, oldest first. */
  scenes(): LightingSceneDiagnostics[];
}

/** A per-scene lighting backend. */
export interface LightingRenderer {
  /** Synchronize the backend with the world's current lights and view. */
  render(frame: LightingRenderFrame): void;
  /** Release every resource owned by this scene's backend. */
  destroy(): void;
}

/** Creates a fresh renderer for one scene. */
export type LightingRendererFactory = (
  context: LightingRendererContext,
) => LightingRenderer;

/** Plugin configuration shared by every scene. */
export interface LightingConfig {
  /** Ambient light configuration. */
  ambient?: AmbientLightOptions;
  /**
   * The renderers scenes pick from by name, through `Scene.lighting`. Omit
   * for `{ overlay: overlayLighting() }`. A `null` entry gives light-level
   * queries without visual output.
   */
  renderers?: Readonly<Record<string, LightingRendererFactory | null>>;
  /**
   * Which entry of {@link renderers} draws a scene that declares `lighting`
   * without naming a renderer. Default `"overlay"`, and it must be a key of
   * {@link renderers}. A scene that declares no `lighting` has no lighting.
   */
  defaultRenderer?: string;
  /**
   * Bounced light for every lit scene that sets none of its own through
   * `Scene.lighting`. Default off.
   */
  bounce?: BounceLightOptions;
}

/** A rectangular sample region for `LightingWorld.levelGridInto`. */
export interface LightGrid {
  /** World x of the region's left edge. */
  readonly x: number;
  /** World y of the region's top edge. */
  readonly y: number;
  /** Cells across. */
  readonly cols: number;
  /** Cells down. */
  readonly rows: number;
  /** Cell width in world pixels. */
  readonly cellWidth: number;
  /** Cell height in world pixels. */
  readonly cellHeight: number;
}

/** Geometry registered by a {@link LightOccluder}. */
export type LightOccluderShape =
  | { readonly type: "circle"; readonly radius: number }
  | { readonly type: "box"; readonly width: number; readonly height: number }
  | {
      readonly type: "polygon";
      readonly vertices: readonly Vec2Like[];
    };
