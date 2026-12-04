import { Container, RenderLayer as PixiRenderLayer } from "pixi.js";
import type { ProcessSystem, Scene } from "@yagejs/core";
import { devWarn, isDev, makeSceneScopedQueue } from "@yagejs/core";
import type { LayerDef } from "./LayerDef.js";
import type {
  SceneRenderTree,
  SceneRenderTreeProvider,
  SceneWorldLayers,
  EnsureLayerOptions,
} from "./SceneRenderTree.js";
import { RenderLayerManager, layerDefToOptions } from "./RenderLayer.js";
import type { EffectQueueFactory, RenderLayer } from "./RenderLayer.js";
import type { EffectFactory } from "./effects/Effect.js";
import type { EffectHandle } from "./effects/EffectHandle.js";
import { EffectsHost } from "./effects/EffectsHost.js";
import { fanOutHandle } from "./effects/fanOutHandle.js";
import { attachMask, createMask } from "./masks/attachMask.js";
import type { SuspendableMask } from "./masks/attachMask.js";
import type { MaskFactory } from "./masks/MaskFactory.js";
import type { MaskHandle } from "./masks/MaskHandle.js";
import type { DisplayContainer, TextureResource } from "./public-types.js";
import type { LayerTargetFactory } from "./RenderTarget.js";
import type { CreateTextureOptions } from "./RendererPlugin.js";
import type { DrawContext } from "./DrawContext.js";

/** Bakes a texture the game owns, as `RendererPlugin.createTexture` does. */
export type TextureBaker = (
  draw: (g: DrawContext) => void,
  options?: CreateTextureOptions,
) => TextureResource;
import { registerTexture } from "./assets.js";
import { assertFiniteNumber } from "./internal/validate.js";

interface SceneEntry {
  root: DisplayContainer;
  /** Parent of the scene's `"canvas"` layers, when the provider has a canvas stage. */
  canvasRoot: DisplayContainer | undefined;
  manager: RenderLayerManager;
  tree: SceneRenderTreeImpl;
}

/** The world group of one scene: its effects host, mask and layers. */
class SceneWorldLayersImpl implements SceneWorldLayers {
  readonly fx: EffectsHost;
  private _mask: MaskHandle | undefined;

  constructor(
    private readonly manager: RenderLayerManager,
    queueFactory?: EffectQueueFactory,
  ) {
    this.fx = new EffectsHost(
      () => this.manager.worldGroup,
      "world",
      queueFactory,
    );
  }

  get layers(): readonly RenderLayer[] {
    return this.manager.worldLayers();
  }

  setMask(factory: MaskFactory): MaskHandle {
    this._mask?.remove();
    this._mask = attachMask(this.manager.worldGroup, factory);
    return this._mask;
  }

  clearMask(): void {
    this._mask?.remove();
    this._mask = undefined;
  }

  /** @internal — called by the provider before container teardown. */
  _destroyMask(): void {
    this.clearMask();
  }
}

class SceneRenderTreeImpl implements SceneRenderTree {
  readonly fx: EffectsHost;
  readonly world: SceneWorldLayersImpl;
  private _mask: SuspendableMask | undefined;
  /** The transition mask that has set `_mask` aside, if any. */
  private _transitionMask: MaskHandle | undefined;
  private readonly _offset = { x: 0, y: 0 };
  private readonly warnedOrders = new Map<string, Set<number>>();
  /**
   * Pixi render layer holding the nodes drawn after this scene's layers.
   * Built on the first `renderAboveEffects` call.
   */
  private _aboveLayer: PixiRenderLayer | undefined;
  /**
   * Lifted node → the listener that places it again after a re-parent.
   * Pixi drops a render-layer attachment in `removeChild`, which every
   * re-parent (`setLayer`, a sort group claiming a visual) goes through.
   */
  private readonly _aboveListeners = new WeakMap<
    DisplayContainer,
    () => void
  >();

  constructor(
    readonly root: DisplayContainer,
    private readonly manager: RenderLayerManager,
    queueFactory?: EffectQueueFactory,
    /**
     * The scene's canvas root, with the virtual-to-canvas scale that moves it
     * by a virtual offset.
     */
    private readonly canvas?: {
      readonly root: DisplayContainer;
      readonly fitScale: () => { readonly x: number; readonly y: number };
    },
    /** Bakes a texture the game owns; the renderer plugin passes its own. */
    private readonly bakeTexture?: TextureBaker,
  ) {
    this.fx = new EffectsHost(() => this.root, "scene", queueFactory);
    this.world = new SceneWorldLayersImpl(manager, queueFactory);
  }

  /** Textures baked through {@link createTexture} and not yet destroyed. */
  private readonly bakes = new Set<TextureResource>();

  createTexture(
    draw: (g: DrawContext) => void,
    options?: CreateTextureOptions,
  ): TextureResource {
    if (!this.bakeTexture) {
      throw new Error(
        "SceneRenderTree.createTexture: this render tree has no renderer to " +
          "bake with. Install RendererPlugin.",
      );
    }
    const texture = this.bakeTexture(draw, options);
    this.bakes.add(texture);
    texture.once("destroy", () => this.bakes.delete(texture));
    return texture;
  }

  /** Destroy every texture this scene baked. Called at scene teardown. */
  _destroyBakes(): void {
    for (const texture of [...this.bakes]) texture.destroy();
  }

  private get canvasRoot(): DisplayContainer | undefined {
    return this.canvas?.root;
  }

  get alpha(): number {
    return this.root.alpha;
  }

  set alpha(value: number) {
    assertFiniteNumber("SceneRenderTree.alpha", "value", value);
    this.root.alpha = value;
    if (this.canvasRoot) this.canvasRoot.alpha = value;
  }

  get visible(): boolean {
    return this.root.visible;
  }

  set visible(value: boolean) {
    this.root.visible = value;
    if (this.canvasRoot) this.canvasRoot.visible = value;
  }

  get offset(): Readonly<{ x: number; y: number }> {
    return { x: this._offset.x, y: this._offset.y };
  }

  setOffset(x: number, y: number): void {
    assertFiniteNumber("SceneRenderTree.setOffset", "x", x);
    assertFiniteNumber("SceneRenderTree.setOffset", "y", y);
    this._offset.x = x;
    this._offset.y = y;
    this.root.position.set(x, y);
    this._applyCanvasOffset();
  }

  /**
   * Move the canvas root by the offset at the current fit scale. The
   * provider calls it again after every fit change.
   * @internal
   */
  _applyCanvasOffset(): void {
    if (!this.canvas) return;
    const scale = this.canvas.fitScale();
    this.canvas.root.position.set(
      this._offset.x * scale.x,
      this._offset.y * scale.y,
    );
  }

  get(name: string): RenderLayer {
    return this.manager.get(name);
  }

  tryGet(name: string): RenderLayer | undefined {
    return this.manager.tryGet(name);
  }

  getAll(): readonly RenderLayer[] {
    return this.manager.getAll();
  }

  get defaultLayer(): RenderLayer {
    return this.manager.defaultLayer;
  }

  ensureLayer(def: LayerDef, opts?: EnsureLayerOptions): RenderLayer {
    const existing = this.manager.tryGet(def.name);
    if (!existing) return this.manager.createFromDef(def, opts);
    if (isDev() && def.order !== undefined && existing.order !== def.order) {
      let orders = this.warnedOrders.get(def.name);
      if (!orders) {
        orders = new Set();
        this.warnedOrders.set(def.name, orders);
      }
      if (!orders.has(def.order)) {
        orders.add(def.order);
        devWarn(
          `SceneRenderTree.ensureLayer: layer "${def.name}" has order ${existing.order}; requested ${def.order}. The existing order is preserved.`,
        );
      }
    }
    return existing;
  }

  addLayerEffect<H extends EffectHandle>(
    factory: EffectFactory<H>,
    layers: readonly string[],
  ): H {
    if (layers.length === 0) {
      throw new Error(
        "SceneRenderTree.addLayerEffect: layers must name at least one layer, got [].",
      );
    }
    // Resolve every name before attaching anything, so an unknown name
    // leaves no half-applied effect behind.
    const targets: RenderLayer[] = [];
    for (const name of layers) {
      if (targets.some((t) => t.name === name)) {
        throw new Error(
          `SceneRenderTree.addLayerEffect: layer "${name}" is listed twice; ` +
            `each layer gets one filter pass.`,
        );
      }
      const layer = this.manager.tryGet(name);
      if (!layer) {
        const declared = this.manager
          .getAll()
          .map((l) => l.name)
          .join(", ");
        throw new Error(
          `SceneRenderTree.addLayerEffect: unknown layer "${name}". ` +
            `Declared layers: ${declared}.`,
        );
      }
      targets.push(layer);
    }
    return fanOutHandle(targets.map((layer) => layer.fx.addEffect(factory)));
  }

  setMask(factory: MaskFactory): MaskHandle {
    this._mask?.remove();
    this._mask = createMask(
      this.root,
      factory,
      undefined,
      this._transitionMask === undefined,
    );
    return this._mask;
  }

  clearMask(): void {
    this._mask?.remove();
    this._mask = undefined;
  }

  setTransitionMask(factory: MaskFactory): MaskHandle {
    this._transitionMask?.remove();
    this._mask?.suspend();
    const mask = attachMask(this.root, factory);
    const handle: MaskHandle = {
      remove: () => {
        mask.remove();
        if (this._transitionMask !== handle) return;
        this._transitionMask = undefined;
        this._mask?.resume();
      },
      setInverse: (on) => {
        mask.setInverse(on);
      },
      get inverse() {
        return mask.inverse;
      },
      redraw: () => {
        mask.redraw();
      },
    };
    this._transitionMask = handle;
    return handle;
  }

  renderAboveEffects(node: DisplayContainer): void {
    if (this._aboveListeners.has(node)) return;
    if (!this.contains(node) && !this.drawsOutsideRoot(node)) {
      throw new Error(
        `SceneRenderTree.renderAboveEffects: node "${node.label}" is not in ` +
          `the "${this.root.label}" tree. Add it to a layer first.`,
      );
    }
    // Runs again after every re-parent, which drops the attachment first.
    const place = (): void => {
      if (!this.drawsOutsideRoot(node)) this.ensureAboveLayer().attach(node);
    };
    this._aboveListeners.set(node, place);
    node.on("added", place);
    place();
  }

  /**
   * Whether `node` sits on a canvas layer, which already draws after the
   * scene's layers and outside its effects and mask, or on a render-target
   * layer, which draws only into its texture.
   */
  private drawsOutsideRoot(node: DisplayContainer): boolean {
    if (this.canvasRoot && isUnder(node, this.canvasRoot)) return true;
    return this.manager
      .getAll()
      .some(
        (layer) => layer.space === "texture" && isUnder(node, layer.container),
      );
  }

  renderWithEffects(node: DisplayContainer): void {
    const place = this._aboveListeners.get(node);
    if (!place) return;
    this._aboveListeners.delete(node);
    node.off("added", place);
    if (node.parentRenderLayer === this._aboveLayer) {
      this._aboveLayer?.detach(node);
    }
  }

  /** @internal — called by the provider before container teardown. */
  _destroyMask(): void {
    const transition = this._transitionMask;
    this._transitionMask = undefined;
    transition?.remove();
    this._mask?.remove();
    this._mask = undefined;
  }

  /**
   * Re-seat the render layer immediately after the scene root. Called after
   * the provider moves the root among its siblings.
   * @internal
   */
  _placeAboveLayer(): void {
    const layer = this._aboveLayer;
    const parent = this.root.parent;
    if (!layer || !parent) return;
    layer.removeFromParent();
    parent.addChildAt(layer, parent.children.indexOf(this.root) + 1);
  }

  /** @internal — called by the provider after the root is destroyed. */
  _destroyAboveLayer(): void {
    if (!this._aboveLayer) return;
    this._aboveLayer.detachAll();
    this._aboveLayer.removeFromParent();
    this._aboveLayer.destroy();
    this._aboveLayer = undefined;
  }

  private ensureAboveLayer(): PixiRenderLayer {
    if (this._aboveLayer) return this._aboveLayer;
    const layer = new PixiRenderLayer({ sortableChildren: false });
    layer.label = `${this.root.label}:above`;
    this._aboveLayer = layer;
    this._placeAboveLayer();
    return layer;
  }

  /** Whether `node` sits somewhere under this scene's root. */
  private contains(node: DisplayContainer): boolean {
    return isUnder(node, this.root);
  }
}

/** Whether `node` sits somewhere under `ancestor`. */
function isUnder(node: DisplayContainer, ancestor: DisplayContainer): boolean {
  for (let current = node.parent; current != null; current = current.parent) {
    if (current === ancestor) return true;
  }
  return false;
}

/**
 * Materializes a per-scene render tree with one root container per scene,
 * added as a direct child of the renderer plugin's `_worldRoot` container
 * (which itself sits under `app.stage`, but holds the fit transform — see
 * `RendererPlugin._worldRoot` for the rationale). Each scene also gets a
 * canvas root under `_canvasRoot` for its `"canvas"` layers, created,
 * reordered, shown and destroyed with the scene root. Registered under
 * `SceneRenderTreeProviderKey` by the renderer plugin.
 *
 * ```
 * app.stage                  // identity
 *  ├── _worldRoot           // fit transform lives here
 *  │    ├── scene A root    // tree.fx, tree.setMask
 *  │    │    ├── world group  // tree.world.fx, tree.world.setMask
 *  │    │    │    ├── layer "bg" (order -10)
 *  │    │    │    └── layer "world" (order 0)
 *  │    │    └── ui group
 *  │    │         └── layer "hud" (order 100, space "screen")
 *  │    └── scene B root
 *  │         └── ...
 *  └── _canvasRoot          // canvas pixels, no fit, no letterbox clip
 *       ├── scene A canvas root
 *       │    └── layer "bars" (space "canvas")
 *       └── scene B canvas root
 * ```
 *
 * A scene that uses `renderAboveEffects` also owns a Pixi `RenderLayer`
 * placed immediately after its root, so the nodes attached to it draw after
 * the scene's layers and outside the scene root's filters and mask.
 */
export class SceneRenderTreeProviderImpl implements SceneRenderTreeProvider {
  private entries = new Map<Scene, SceneEntry>();

  constructor(
    private readonly stage: DisplayContainer,
    private readonly processSystem?: ProcessSystem,
    /**
     * Parent of every scene's canvas root: a sibling above `stage`, outside
     * the fit transform. Without one a scene cannot hold a `"canvas"` layer.
     */
    private readonly canvasStage?: DisplayContainer,
    /**
     * Builds the texture of a layer declared with `renderTarget`. Without one
     * a scene cannot hold a render-target layer.
     */
    private readonly renderTargets?: LayerTargetFactory,
    /**
     * Bakes the textures a scene creates through its render tree. Without
     * one, `SceneRenderTree.createTexture` throws.
     */
    private readonly bakeTexture?: TextureBaker,
  ) {}

  createForScene(scene: Scene): SceneRenderTree {
    if (this.entries.has(scene)) {
      throw new Error(
        `Scene "${scene.name}" already has a render tree attached.`,
      );
    }

    const root = new Container();
    root.label = `scene:${scene.name}`;
    let canvasRoot: DisplayContainer | undefined;
    if (this.canvasStage) {
      canvasRoot = new Container();
      canvasRoot.label = `scene:${scene.name}:canvas`;
    }

    // Bind the queue factory to (processSystem, scene) so every layer- and
    // scene-scope effect created on this tree pauses and time-scales with
    // the owning scene, matching component-scope behavior.
    const ps = this.processSystem;
    const queueFactory: EffectQueueFactory | undefined = ps
      ? () => makeSceneScopedQueue(ps, scene)
      : undefined;

    // A declared `{ name: "default", ... }` configures the pre-created
    // default layer (order 0) rather than being skipped: the manager bakes
    // its `sort`/`space`/`isRenderGroup` into the layer it builds in its
    // ctor. `order` stays 0 — "default" is the order-0 layer by definition.
    const layers = scene.layers ?? [];
    const defaultDef = layers.find((def) => def.name === "default");
    const manager = new RenderLayerManager(
      root,
      "passive",
      queueFactory,
      defaultDef ? layerDefToOptions(defaultDef) : undefined,
      canvasRoot,
      this.renderTargets,
    );

    // Checks every declaration before any layer allocates a texture or
    // registers a key, and before the roots join the stage.
    manager.createDeclared(layers, warnUiLayerShadow);
    this.stage.addChild(root);
    if (canvasRoot) this.canvasStage?.addChild(canvasRoot);

    const tree = new SceneRenderTreeImpl(
      root,
      manager,
      queueFactory,
      canvasRoot && { root: canvasRoot, fitScale: () => this.stage.scale },
      this.bakeTexture,
    );
    this.entries.set(scene, { root, canvasRoot, manager, tree });
    return tree;
  }

  destroyForScene(scene: Scene): void {
    const entry = this.entries.get(scene);
    if (!entry) return;
    // Tear down effect stacks AND masks while containers are still alive so
    // user-assigned external filters survive the EffectStack teardown and
    // owned mask Graphics aren't destroyed twice (once via remove(), once
    // via root.destroy({ children: true })).
    entry.tree.fx.destroy();
    entry.tree._destroyMask();
    entry.tree.world.fx.destroy();
    entry.tree.world._destroyMask();
    entry.manager.destroyEffects();
    entry.manager.destroyMasks();
    const released = entry.manager.destroyRenderTargets();
    entry.root.removeFromParent();
    entry.root.destroy({ children: true });
    entry.canvasRoot?.removeFromParent();
    entry.canvasRoot?.destroy({ children: true });
    entry.tree._destroyAboveLayer();
    entry.manager.destroy();
    this.entries.delete(scene);
    // A key another live scene registered too goes back to the latest of them.
    for (const key of released) {
      const heir = [...this.entries.values()]
        .reverse()
        .map((other) => other.manager.textureFor(key))
        .find((texture) => texture !== undefined);
      if (heir) registerTexture(key, heir);
    }
    // The scene's containers are destroyed above, so nothing it drew can
    // draw its bakes any more.
    entry.tree._destroyBakes();
  }

  /**
   * Move every scene's canvas layers by its offset at the current fit scale,
   * after the fit changes. Called by the renderer plugin.
   */
  reapplyOffsets(): void {
    for (const entry of this.entries.values()) entry.tree._applyCanvasOffset();
  }

  getTree(scene: Scene): SceneRenderTree | undefined {
    return this.entries.get(scene)?.tree;
  }

  *allTrees(): IterableIterator<[Scene, SceneRenderTree]> {
    for (const [scene, entry] of this.entries) {
      yield [scene, entry.tree];
    }
  }

  bringSceneToFront(scene: Scene): void {
    const entry = this.entries.get(scene);
    if (!entry) return;
    const parent = entry.root.parent;
    if (parent) {
      parent.removeChild(entry.root);
      parent.addChild(entry.root);
      entry.tree._placeAboveLayer();
    }
    const canvasParent = entry.canvasRoot?.parent;
    if (entry.canvasRoot && canvasParent) {
      canvasParent.removeChild(entry.canvasRoot);
      canvasParent.addChild(entry.canvasRoot);
    }
  }

  /**
   * Hide below-stack scene trees whose top neighbour has
   * `transparentBelow = false`. The topmost scene is always visible; below
   * neighbours stay visible only while every scene above them is
   * `transparentBelow = true`. Detached scenes (mounted via
   * `_mountDetached`, e.g. the debug overlay) are not in the stack and
   * their visibility is left alone.
   * @internal
   */
  applyTransparentBelow(stack: readonly Scene[]): void {
    let visible = true;
    for (let i = stack.length - 1; i >= 0; i--) {
      const scene = stack[i]!;
      const entry = this.entries.get(scene);
      if (entry) entry.tree.visible = visible;
      if (!scene.transparentBelow) visible = false;
    }
  }

  /**
   * Restore in-stack scene roots to visible. Used while a scene transition
   * runs so both the outgoing and incoming scenes can render even when the
   * new topmost scene has `transparentBelow = false`; the visibility chain
   * is reapplied when the transition ends. Detached scenes (mounted via
   * `_mountDetached`, e.g. the debug overlay) are left alone — same
   * contract as `applyTransparentBelow`, so callers can hide a detached
   * root without it being silently un-hidden on every transition start.
   * @internal
   */
  resetVisibility(stack: readonly Scene[]): void {
    for (const scene of stack) {
      const entry = this.entries.get(scene);
      if (entry) entry.tree.visible = true;
    }
  }

  /** Destroy every tracked scene's tree. Used on renderer shutdown. */
  destroyAll(): void {
    for (const scene of [...this.entries.keys()]) {
      this.destroyForScene(scene);
    }
  }
}

// String-duplicated from @yagejs/ui's `UI_DEFAULT_LAYER` ("ui") to avoid a
// reverse import (renderer is below ui in the dep graph). Kept in sync via
// the dev warning + a co-located test that pins the literal.
const UI_DEFAULT_LAYER_NAME = "ui";
const warnedShadowScenes = new WeakSet<LayerDef>();

function warnUiLayerShadow(def: LayerDef): void {
  if (def.name !== UI_DEFAULT_LAYER_NAME) return;
  if (def.space !== undefined) return;
  if (warnedShadowScenes.has(def)) return;
  warnedShadowScenes.add(def);
  devWarn(
    `Layer 'ui' is the canonical UI layer name; declaring it without ` +
      `space: 'screen' replaces the auto-screen-space layer with a ` +
      `world-space one. Add \`space: 'screen'\` or rename the layer.`,
  );
}
