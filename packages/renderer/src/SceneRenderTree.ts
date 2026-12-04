import { ServiceKey } from "@yagejs/core";
import type { Scene } from "@yagejs/core";
import type { LayerDef } from "./LayerDef.js";
import type { RenderLayer, CreateLayerOptions } from "./RenderLayer.js";
import type { EffectFactory } from "./effects/Effect.js";
import type { EffectHandle } from "./effects/EffectHandle.js";
import type { EffectsHost } from "./effects/EffectsHost.js";
import type { MaskFactory } from "./masks/MaskFactory.js";
import type { MaskHandle } from "./masks/MaskHandle.js";
import type { DisplayContainer, TextureResource } from "./public-types.js";
import type { DrawContext } from "./DrawContext.js";
import type { CreateTextureOptions } from "./RendererPlugin.js";

/**
 * Options for `ensureLayer` beyond the declarative `LayerDef`. Used by
 * plugins (e.g. UI) to auto-provision screen-space layers so they stay
 * fixed to the viewport under the default camera.
 */
export type EnsureLayerOptions = Pick<
  CreateLayerOptions,
  "space" | "group" | "eventMode"
>;

/**
 * The scene's world group: every on-screen layer at or below its topmost
 * world layer (see `LayerDef.group`). Reached as `tree.world`.
 */
export interface SceneWorldLayers {
  /**
   * World-scope effects host. `.fx.addEffect(...)` attaches one filter to
   * the world group's container, so it covers every world-group layer in one
   * pass, with no seams where layers overlap, and leaves the UI group
   * above it untouched. It applies after layer-scope effects and before
   * scene-scope ones. Effect coordinates are virtual pixels. Use it for a
   * color grade, blur, shockwave or hit flash on the world that must keep
   * the HUD sharp. Survives until the scene exits or the handle is
   * `.remove()`d.
   */
  readonly fx: EffectsHost;
  /**
   * Attach a mask to the world group, replacing any existing one. Clips the
   * world layers and leaves the UI group alone. Torn down on scene exit.
   */
  setMask(factory: MaskFactory): MaskHandle;
  /** Detach and destroy the world mask, if any. */
  clearMask(): void;
  /** The layers in the world group, sorted by draw order. */
  readonly layers: readonly RenderLayer[];
}

/**
 * Scene-owned render tree. Created by `SceneRenderTreeProvider` when a scene
 * enters. Scoped DI: components resolve via `this.use(SceneRenderTreeKey)`.
 */
export interface SceneRenderTree {
  /** The single root container for the scene's world and screen layers.
   * Lives under the renderer's world-root container (which sits under
   * `app.stage` and holds the fit transform). Its children are two group
   * containers, the world group and the UI group above it, which hold the
   * layers' containers. For code that adds its own Pixi objects to the
   * scene; game code changes the scene's look through `alpha`, `visible`,
   * `setOffset`, `fx`, `world` and `setMask`. */
  readonly root: DisplayContainer;
  /**
   * Opacity of the whole scene, canvas layers included, multiplied into
   * every layer's own. Default `1`. A scene transition fades a scene through
   * it, and a scene can fade its own content in. A non-finite value throws.
   */
  alpha: number;
  /**
   * Whether the scene draws, canvas layers included. The scene stack writes
   * it too: it hides a scene under one whose `transparentBelow` is `false`,
   * shows every scene while a transition runs, and applies that rule again
   * when the transition ends, replacing a value set here.
   */
  visible: boolean;
  /** The scene's offset in virtual pixels, as {@link setOffset} set it. Default `(0, 0)`. */
  readonly offset: Readonly<{ x: number; y: number }>;
  /**
   * Draw the whole scene shifted by `(x, y)` virtual pixels, canvas layers
   * included. A sliding scene transition moves a scene through it. Throws on
   * a non-finite value.
   */
  setOffset(x: number, y: number): void;
  /** Get a layer by name. Throws if not found. */
  get(name: string): RenderLayer;
  /** Get a layer by name, or undefined if not found. */
  tryGet(name: string): RenderLayer | undefined;
  /** All layers, sorted by draw order. */
  getAll(): readonly RenderLayer[];
  /** The auto-created "default" layer (order 0). */
  readonly defaultLayer: RenderLayer;
  /**
   * Get an existing layer or create it from the given definition. Used by
   * plugins like UI that auto-provision a layer if the game didn't declare
   * one explicitly. Pass `{ space: "screen" }` so a default camera leaves
   * the layer fixed to the viewport (e.g. screen-space HUD).
   * Existing layers keep their settings. A differing requested order warns in
   * development once per tree, layer name, and expected order.
   */
  ensureLayer(def: LayerDef, opts?: EnsureLayerOptions): RenderLayer;
  /**
   * Scene-scope effects host — `.fx.addEffect(...)` attaches a filter to the
   * entire per-scene root container, after layer- and world-scope effects
   * have composited. It covers the UI group too; use `world.fx` to leave
   * the HUD out.
   * Common use: scene-wide CRT, color grade, vignette. Survives until the
   * scene exits or the handle is `.remove()`d.
   *
   * `.fx.findEffect(definition)` finds an attached effect when the caller no
   * longer has its original handle.
   */
  readonly fx: EffectsHost;
  /**
   * The scene's world group and its effects host and mask: every on-screen
   * layer at or below the topmost world layer. `tree.world.fx` grades or
   * blurs the world and leaves the HUD above it alone; `tree.fx` covers
   * both. See {@link SceneWorldLayers} and `LayerDef.group`.
   */
  readonly world: SceneWorldLayers;
  /**
   * Attach one effect to several layers and control it through one handle.
   * The factory is called once per layer, so this is one filter pass per
   * listed layer: N fullscreen layers cost N fullscreen passes per frame. For
   * a single layer prefer `tree.get(name).fx.addEffect(...)`.
   *
   * Handle methods fan out to every layer; values (`enabled`, return values
   * of extras such as `trigger`) come from the first listed layer. Layers
   * with different camera bindings receive the same layer-local arguments.
   * Throws when `layers` is empty or names a layer the scene does not have.
   *
   * ```ts
   * const grade = tree.addLayerEffect(colorGrade({ preset: "night" }), [
   *   "background",
   *   "world",
   *   "props",
   * ]);
   * grade.fadeOut(1); // fades on all three
   * ```
   */
  addLayerEffect<H extends EffectHandle>(
    factory: EffectFactory<H>,
    layers: readonly string[],
  ): H;
  /**
   * Attach a scene-scope mask, replacing any existing one. Clips the entire
   * per-scene root. Torn down on scene exit. While a transition mask is set,
   * the new mask waits and takes effect when the transition mask is removed.
   */
  setMask(factory: MaskFactory): MaskHandle;
  /** Detach and destroy the scene-scope mask, if any. */
  clearMask(): void;
  /**
   * Mask the scene for a transition, such as a circle or a checkerboard
   * revealing it. The scene's own mask from {@link setMask} is set aside, not
   * destroyed, and comes back when the returned handle's `remove()` runs.
   * Setting another transition mask replaces this one. Torn down on scene
   * exit.
   */
  setTransitionMask(factory: MaskFactory): MaskHandle;
  /**
   * Draw `node` after this scene's layers, outside every layer- and
   * scene-scope effect and mask, while it keeps its logical parent (position,
   * alpha, visibility, camera). Screen-scope effects still cover it. Draw
   * order among nodes attached this way is attach order. `node` must be in
   * this scene's tree.
   *
   * Visual components expose the same thing as
   * `VisualComponentOptions.renderAboveEffects`; use this for a display
   * object the game parents into the tree itself.
   */
  renderAboveEffects(node: DisplayContainer): void;
  /** Undo `renderAboveEffects`. No-op when `node` is not attached. */
  renderWithEffects(node: DisplayContainer): void;
  /**
   * Bake a texture this scene owns, as `RendererPlugin.createTexture` does
   * (same drawing callback and options). The scene destroys it when it
   * exits, after its render tree is torn down, so nothing the scene drew can
   * still draw it. Destroying it earlier by hand works as for any
   * `createTexture` result. Only this scene's content may show it.
   */
  createTexture(
    draw: (g: DrawContext) => void,
    options?: CreateTextureOptions,
  ): TextureResource;
}

/**
 * Provider that materializes and tears down per-scene render trees. Held
 * engine-globally so the inspector and renderer-owned tools can enumerate
 * trees.
 */
export interface SceneRenderTreeProvider {
  createForScene(scene: Scene): SceneRenderTree;
  destroyForScene(scene: Scene): void;
  /** Look up the render tree for a given scene. */
  getTree(scene: Scene): SceneRenderTree | undefined;
  /** Iterate every live scene/tree pair. */
  allTrees(): Iterable<[Scene, SceneRenderTree]>;
  /** Reorder the scene's container to render on top of its root peers. */
  bringSceneToFront?(scene: Scene): void;
}

/**
 * Engine-scope key for the render-tree provider. Used by cross-scene tools
 * (inspector, debug plugin, tests) to enumerate or ensure layers.
 */
export const SceneRenderTreeProviderKey =
  new ServiceKey<SceneRenderTreeProvider>("sceneRenderTreeProvider");

/**
 * Scene-scope key for the active scene's render tree. Registered by the
 * renderer's `beforeEnter` hook; components resolve with `this.use()`.
 */
export const SceneRenderTreeKey = new ServiceKey<SceneRenderTree>(
  "sceneRenderTree",
  { scope: "scene" },
);
