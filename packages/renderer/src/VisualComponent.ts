import {
  Component,
  Transform,
  devWarn,
  isDev,
  makeEntityScopedQueue,
  markPointerConsumeContainer,
  unmarkPointerConsumeContainer,
} from "@yagejs/core";
import { computeRenderFacet } from "./internal/renderFacet.js";
import type { RenderFacetSnapshot } from "./internal/renderFacet.js";
import { SceneRenderTreeKey } from "./SceneRenderTree.js";
import {
  SortGroupComponent,
  resolveRenderParent,
  setSortSource,
  sortOwnerOf,
} from "./SortGroupComponent.js";
import type { SortSource } from "./SortGroupComponent.js";
import { assertFiniteNumber } from "./internal/validate.js";
import { runAttributed } from "./internal/attribution.js";
import { EffectsHost } from "./effects/EffectsHost.js";
import { VisualModifierHost } from "./VisualModifiers.js";
import { attachMask, visualLocalBounds } from "./masks/attachMask.js";
import type { MaskFactory } from "./masks/MaskFactory.js";
import type { MaskHandle } from "./masks/MaskHandle.js";
import type {
  BlendMode,
  ColorValue,
  DestroyOptions,
  DisplayContainer,
} from "./public-types.js";

/**
 * Pixi event-mode + pointer-consume config shared by every visual
 * component's `interactive` option.
 */
export interface VisualInteractiveOptions {
  /**
   * Pixi event mode. Defaults to `"static"` when the option object is set
   * (interactive, no children-recurse cost). Pass `"dynamic"` for Pixi
   * behavior where event-mode propagates to children automatically.
   */
  eventMode?: "static" | "dynamic";
  /** When `true`, claim pointer events landing on this container. Default `false`. */
  consumeOnInteraction?: boolean;
}

/** The pointer events {@link VisualComponent.onPointer} listens for. */
export type VisualPointerEvent = "down" | "up" | "tap" | "over" | "out";

const PIXI_POINTER_EVENTS = {
  down: "pointerdown",
  up: "pointerup",
  tap: "pointertap",
  over: "pointerover",
  out: "pointerout",
} as const;

/** A visual's size and offset in its own pixels, before position, rotation and scale. */
export interface VisualBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Options shared by every visual component. */
export interface VisualComponentOptions {
  /** Render layer name. Default: "default". */
  layer?: string;
  /** Initial visibility. Default: true. */
  visible?: boolean;
  /** Tint color. */
  tint?: ColorValue;
  /** Alpha (opacity). Default: 1. */
  alpha?: number;
  /** Draw order among siblings. See {@link VisualComponent.zIndex}. Default: 0. */
  zIndex?: number;
  /**
   * Pixels added to the y position a depth sort reads. See
   * {@link VisualComponent.sortOffset}. Default: 0.
   */
  sortOffset?: number;
  /**
   * How this object's pixels combine with what is drawn beneath it.
   * Default: `"inherit"` — the mode of the nearest ancestor that sets one,
   * which is `"normal"` unless a parent changed it. Set it explicitly to
   * `"normal"` inside a group that uses another mode. See {@link BlendMode}
   * for the modes that need `import "pixi.js/advanced-blend-modes"`.
   */
  blendMode?: BlendMode;
  /**
   * Make the visual a pointer hit-test target. {@link VisualComponent.onPointer}
   * does this itself, so the option matters for its `eventMode` and
   * `consumeOnInteraction` settings.
   *
   * `consumeOnInteraction: true` additionally marks it as a UI-input surface
   * (via `@yagejs/core`'s consume registry), so a `pointerdown` landing on it
   * is auto-claimed by `@yagejs/input` — preventing the same press from also
   * firing gameplay action-map edges like `MouseLeft`. Default `false`: an
   * interactive visual still propagates the action, so a press can reach both
   * an `onPointer` handler and the action map.
   */
  interactive?: VisualInteractiveOptions;
  /**
   * Draw this visual after the scene's layers, outside every layer- and
   * scene-scope effect and mask. Default `false`. See
   * {@link VisualComponent.renderAboveEffects}.
   */
  renderAboveEffects?: boolean;
}

/**
 * Shared base for the renderer's visual components (Sprite,
 * AnimatedSprite, Graphics, Text, SplitText, NineSlice) and
 * `@yagejs/tilemap`'s `TilemapComponent`. Carries the render-layer field,
 * lazy effects host, mask lifecycle, scene-tree parenting, and the generic
 * visible/tint/alpha/interactive vocabulary — every underlying Pixi display
 * object supports all four directly on `Container`, so this operates on
 * `renderObject` rather than each subclass re-deriving the same three-liner.
 *
 * Subclasses provide `renderObject` (their concrete Pixi display object,
 * created in their own constructor) and call {@link applyVisualOptions} once
 * it exists — options can't be applied during `VisualComponent`'s own
 * constructor since `renderObject` isn't assigned yet at that point.
 */
export abstract class VisualComponent extends Component implements SortSource {
  /** Appended to `entity.add()`'s error for a second visual of one class. */
  static duplicateHint =
    "For several visual parts on one layer, draw them in one " +
    "ContainerComponent; for a visual on another layer, use a child entity.";

  /**
   * The Pixi object this component draws with. Game code does not write to
   * it: `DisplaySystem` writes its position, rotation and scale from the
   * entity's `Transform` every frame, and the component re-applies `visible`
   * and `alpha`. Change the visual through this component; a task that needs
   * this object is a missing component API. A development build warns once
   * per component when the object's position, rotation or scale was changed
   * by something other than the `Transform`; use `modifiers.addTransform()`
   * for a render-only offset.
   */
  abstract readonly renderObject: DisplayContainer;
  private _layerName: string;
  /**
   * Component-scope effects host. `.fx.addEffect(...)` attaches a filter to
   * this component's render object; the effect is torn down automatically
   * when the entity or component is destroyed. `.fx.findEffect(definition)`
   * recovers the handle for the first matching effect.
   */
  readonly fx: EffectsHost;
  /**
   * Render-only transform, opacity, and visibility contributions. Modifiers
   * combine with the component's live base values and are never serialized.
   */
  readonly modifiers: VisualModifierHost;
  private _mask: MaskHandle | undefined;
  /**
   * The visibility the game asked for. The Pixi flag is this AND the
   * component being effectively enabled, so hiding a sprite by hand survives
   * a `setActive(false)` / `setActive(true)` cycle.
   */
  private _userVisible = true;
  /** The alpha requested by the game, before transient opacity modifiers. */
  private _userAlpha = 1;
  /** See {@link renderAboveEffects}. */
  private _renderAboveEffects = false;
  /** See {@link zIndex}. */
  private _zIndex = 0;
  /** See {@link sortOffset}. */
  private _sortOffset = 0;
  /** Whether the ignored-`zIndex` development warning has fired. */
  private _warnedZIndex = false;
  /**
   * Development builds only: the pose (x, y, rotation, scaleX, scaleY) the
   * render object held after the last pose write, compared on the next one
   * to catch a write that bypassed the Transform.
   */
  private _lastPose: number[] | undefined;
  /**
   * Whether pose writes check for a change made outside the Transform: set in
   * development builds, cleared once the warning has fired.
   */
  private _watchPose = isDev();

  constructor(layer: string | undefined) {
    super();
    this._layerName = layer ?? "default";
    this.fx = new EffectsHost(
      () => this.renderObject,
      "component",
      () => makeEntityScopedQueue(this.entity),
    );
    this.modifiers = new VisualModifierHost(() => this.applyAppearance());
  }

  /**
   * Apply the shared visible/tint/alpha/interactive options to
   * `renderObject`. Call once from the subclass constructor, after the
   * concrete Pixi object is created.
   */
  protected applyVisualOptions(options: VisualComponentOptions): void {
    if (options.visible !== undefined) this.visible = options.visible;
    if (options.tint !== undefined) this.renderObject.tint = options.tint;
    if (options.alpha !== undefined) this.alpha = options.alpha;
    if (options.zIndex !== undefined) this.zIndex = options.zIndex;
    if (options.sortOffset !== undefined) {
      this.sortOffset = options.sortOffset;
    }
    if (options.blendMode !== undefined) {
      this.renderObject.blendMode = options.blendMode;
    }
    if (options.interactive) {
      this.renderObject.eventMode = options.interactive.eventMode ?? "static";
      if (options.interactive.consumeOnInteraction) {
        markPointerConsumeContainer(this.renderObject);
      }
    }
    if (options.renderAboveEffects !== undefined) {
      this.renderAboveEffects = options.renderAboveEffects;
    }
  }

  /**
   * Whether this visual draws after the scene's layers, outside every layer-
   * and scene-scope effect and mask, while keeping its logical parent
   * (position, alpha, visibility, camera). Screen-scope effects still cover
   * it, and hit testing follows the logical tree — a UI element drawn under
   * an escaped visual still receives the pointer first.
   *
   * Set while the visual is out of the display tree — in a subclass
   * constructor, or on a component not yet added — it records the flag and
   * applies it on add.
   */
  get renderAboveEffects(): boolean {
    return this._renderAboveEffects;
  }

  set renderAboveEffects(value: boolean) {
    if (value === this._renderAboveEffects) return;
    this._renderAboveEffects = value;
    // Out of the tree: `onAdd` applies the recorded flag when the object
    // reaches its layer.
    if (!this.renderObject.parent) return;
    const tree = this.use(SceneRenderTreeKey);
    if (value) tree.renderAboveEffects(this.renderObject);
    else tree.renderWithEffects(this.renderObject);
  }

  /** The layer this visual draws on. See {@link setLayer}. */
  get layerName(): string {
    return this._layerName;
  }

  /**
   * Draw this visual on another layer.
   *
   * Called before the component reaches the display tree — in a subclass
   * constructor, or on a component that has not been added yet — it records
   * the name and nothing else. Called afterwards it detaches the render
   * object and re-parents it through the same resolution `onAdd` uses, so a
   * `SortGroupComponent` on the new layer still claims it.
   *
   * The visual joins its new parent last among siblings of equal depth.
   * Passing its current layer leaves it in place unless `reinsert` is set.
   */
  setLayer(name: string, options?: { reinsert?: boolean }): void {
    if (name === this._layerName) {
      if (!options?.reinsert) return;
      const parent = this.renderObject.parent;
      if (!parent || parent.children.at(-1) === this.renderObject) return;
      // Pixi moves an existing child to the end without rechecking zIndex.
      parent.addChild(this.renderObject);
      if (parent.sortableChildren) parent.sortDirty = true;
      return;
    }
    this._layerName = name;
    // Nothing to move while the object is out of the tree: `onAdd` reads the
    // name when it puts the object in.
    if (!this.renderObject.parent) return;
    this.renderObject.removeFromParent();
    resolveRenderParent(
      this.entity,
      name,
      this.use(SceneRenderTreeKey),
    ).addChild(this.renderObject);
    // A sorted layer overwrote the Pixi zIndex with its depth key.
    this.renderObject.zIndex = this._zIndex;
    this.warnIfZIndexIgnored();
  }

  /**
   * Draw order among the visuals that share this visual's parent: higher
   * values draw on top, and equal values keep the order they were added in.
   * Default `0`. It orders visuals on a layer without `sort` and inside a
   * `SortGroupComponent` without `innerSort`.
   *
   * On a layer with `sort`, or in a group with `innerSort`, the depth key
   * decides the order, so a non-zero `zIndex` there logs one development
   * warning. Shift the key with {@link sortOffset}, or draw on another layer.
   */
  get zIndex(): number {
    return this._zIndex;
  }

  set zIndex(value: number) {
    assertFiniteNumber(`${this.constructor.name}.zIndex`, "value", value);
    this._zIndex = value;
    this.renderObject.zIndex = value;
    this.warnIfZIndexIgnored();
  }

  /**
   * Pixels added to this visual's y position when a layer's depth key reads
   * it: `ySort` keys the visual at `y + sortOffset`. Use it when the anchor is
   * not where the visual meets the ground, such as a tree anchored at its top
   * whose trunk base is 96 px lower. Default `0`.
   */
  get sortOffset(): number {
    return this._sortOffset;
  }

  set sortOffset(value: number) {
    assertFiniteNumber(`${this.constructor.name}.sortOffset`, "value", value);
    this._sortOffset = value;
  }

  /** Set the container's tint color. */
  set tint(color: ColorValue) {
    this.renderObject.tint = color;
  }

  /** Get the container's tint color. */
  get tint(): number {
    return this.renderObject.tint;
  }

  /** Set the container's alpha (opacity). A non-finite value throws. */
  set alpha(alpha: number) {
    assertFiniteNumber(`${this.constructor.name}.alpha`, "value", alpha);
    this._userAlpha = alpha;
    this.applyAppearance();
  }

  /** Get the requested alpha before transient opacity modifiers. */
  get alpha(): number {
    return this._userAlpha;
  }

  /** Set how the container combines with what is drawn beneath it. */
  set blendMode(mode: BlendMode) {
    this.renderObject.blendMode = mode;
  }

  /** Get the container's blend mode. */
  get blendMode(): BlendMode {
    return this.renderObject.blendMode;
  }

  /**
   * Set the container's visibility. Written while the entity is dormant, it
   * is remembered and applied when the entity is activated.
   */
  set visible(value: boolean) {
    this._userVisible = value;
    this.applyAppearance();
  }

  /** Get the requested visibility, whatever the entity's activeness. */
  get visible(): boolean {
    return this._userVisible;
  }

  /**
   * Attach a mask to this component's render object, replacing any existing
   * mask. Returns a handle for inverse toggling, redraw (graphicsMask), or
   * removal. The mask is torn down automatically when the component is
   * destroyed.
   */
  setMask(factory: MaskFactory): MaskHandle {
    this._mask?.remove();
    this._mask = attachMask(this.renderObject, factory, this);
    return this._mask;
  }

  /** Detach and destroy the current mask, if any. */
  clearMask(): void {
    this._mask?.remove();
    this._mask = undefined;
  }

  /** The currently attached mask handle, if any. */
  get mask(): MaskHandle | undefined {
    return this._mask;
  }

  /**
   * What this visual draws, in its own pixels: the box around its content
   * before the entity's position, rotation and scale apply. `x` and `y` are
   * the box's top-left corner relative to the entity's position, so a sprite
   * or split text anchored at its centre reports `x = -width / 2`, and a
   * graphics `pivot` of `(px, py)` moves the box by `(-px, -py)`. A hidden
   * visual reports its size too. Computed on each read.
   */
  get localBounds(): VisualBounds {
    const object = this.renderObject;
    const bounds = visualLocalBounds(object);
    return {
      x: bounds.x - object.pivot.x,
      y: bounds.y - object.pivot.y,
      width: bounds.width,
      height: bounds.height,
    };
  }

  /**
   * Call `fn` when a pointer event hits this visual: `"down"`, `"up"`,
   * `"tap"` (down then up on the visual), `"over"` or `"out"`. The visual
   * becomes a hit-test target if it is not one yet. A throw from `fn` is
   * recorded on the `ErrorBoundary` and names this visual's entity.
   *
   * Returns a function that removes the listener. Destroying the visual
   * removes it too, so pass the function to `addCleanup` only when the
   * listener should end first. Read the pointer's position from
   * `@yagejs/input`'s `InputManager`.
   */
  onPointer(event: VisualPointerEvent, fn: () => void): () => void {
    const target = this.renderObject;
    if (target.eventMode === "passive" || target.eventMode === undefined) {
      target.eventMode = "static";
    }
    const pixiEvent = PIXI_POINTER_EVENTS[event];
    const kind = `${this.constructor.name} ${event} pointer handler`;
    const listener = (): void => runAttributed(this, kind, fn);
    target.on(pixiEvent, listener);
    return () => {
      target.off(pixiEvent, listener);
    };
  }

  /**
   * Draw this visual while its entity is inactive. `DisplaySystem` draws only
   * active entities, so a tool that shows dormant ones, such as a level
   * editor's preview, calls this once per frame after the renderer's own
   * pass. It places the visual at the pose its entity's `Transform` composes,
   * with the visual's transform modifiers, and shows it when `shown` is
   * `true` and the component's own `enabled` and `visible` allow it.
   *
   * Throws for an active entity: `DisplaySystem` already draws it, and the
   * two would fight over the pose.
   */
  drawInactive(shown: boolean): void {
    if (this.entity.isActive) {
      throw new Error(
        `${this.constructor.name}.drawInactive: entity "${this.entity.name}" ` +
          `is active, and DisplaySystem already draws it.`,
      );
    }
    const transform = this.entity.get(Transform);
    const position = transform.worldPosition;
    const scale = transform.worldScale;
    this._writePose(
      position.x,
      position.y,
      transform.worldRotation,
      scale.x,
      scale.y,
    );
    this._applyTransformModifiers();
    this.renderObject.visible =
      shown && this.enabled && this.visible && this.modifiers.visible;
  }

  /**
   * Place the render object at a world pose. `DisplaySystem` calls it every
   * frame for an enabled visual; {@link drawInactive} for a dormant one.
   * @internal
   */
  _writePose(
    x: number,
    y: number,
    rotation: number,
    scaleX: number,
    scaleY: number,
  ): void {
    const object = this.renderObject;
    if (this._watchPose) this.warnIfPoseChangedOutside();
    object.position.set(x, y);
    object.rotation = rotation;
    object.scale.set(scaleX, scaleY);
    if (this._watchPose) this.recordPose();
  }

  /**
   * Add the transform modifiers' offsets to the pose {@link _writePose}
   * wrote. `DisplaySystem` calls it after depth sorting, so a shake never
   * changes a depth key.
   * @internal
   */
  _applyTransformModifiers(): void {
    const modifiers = this.modifiers;
    if (!modifiers.hasTransformModifiers) return;
    const object = this.renderObject;
    object.position.x += modifiers.positionOffset.x;
    object.position.y += modifiers.positionOffset.y;
    object.rotation += modifiers.rotationOffset;
    object.scale.x *= modifiers.scaleFactor.x;
    object.scale.y *= modifiers.scaleFactor.y;
    if (this._watchPose) this.recordPose();
  }

  /**
   * Derived render facet for the Inspector — world-space `bounds` and the
   * component's own (local, non-inherited) `visible` flag, computed on
   * demand from the live render object. See {@link computeRenderFacet} for
   * the bounds coordinate space.
   */
  inspectRender(): RenderFacetSnapshot {
    return computeRenderFacet(this.renderObject);
  }

  onAdd(): void {
    const tree = this.use(SceneRenderTreeKey);
    resolveRenderParent(this.entity, this._layerName, tree).addChild(
      this.renderObject,
    );
    setSortSource(this.renderObject, this);
    this.warnIfZIndexIgnored();
    if (this._renderAboveEffects) tree.renderAboveEffects(this.renderObject);
    // Start the overwritten-pose check from the pose the object has now, so a
    // write made during setup, before the first pose write, is caught too.
    if (this._watchPose) this.recordPose();
    // A component is never effectively enabled during `onAdd` — `onEnable`
    // runs right after, and only for an active entity. Start hidden so a
    // component added to a dormant entity doesn't inherit Pixi's
    // visible-by-default and show before it should.
    this.renderObject.visible = false;
  }

  onEnable(): void {
    this.applyAppearance();
  }

  onDisable(): void {
    this.renderObject.visible = false;
  }

  onDestroy(): void {
    setSortSource(this.renderObject, undefined);
    unmarkPointerConsumeContainer(this.renderObject);
    this.modifiers._destroy();
    this.fx.destroy();
    this._mask?.remove();
    this.renderObject.removeFromParent();
    this.renderObject.destroy(this.destroyOptions());
  }

  /**
   * Pixi destroy options passed to `renderObject.destroy()`. Default:
   * `undefined` (Pixi's own defaults). Override for a component whose
   * destroy must cascade to children (SplitText's per-segment display
   * objects).
   */
  protected destroyOptions(): DestroyOptions | undefined {
    return undefined;
  }

  /** Apply the final alpha after transient modifiers. */
  protected applyEffectiveAlpha(alpha: number): void {
    this.renderObject.alpha = alpha;
  }

  /** Warn once when the parent re-keys its children, which ignores `zIndex`. */
  private warnIfZIndexIgnored(): void {
    if (this._zIndex === 0 || this._warnedZIndex) return;
    const parent = this.renderObject.parent;
    if (!parent) return;
    const group = sortOwnerOf(parent);
    let where: string | undefined;
    if (group instanceof SortGroupComponent) {
      if (group.innerSort) where = "a SortGroupComponent with innerSort";
    } else {
      const layer = this.use(SceneRenderTreeKey)
        .getAll()
        .find((candidate) => candidate.container === parent);
      if (layer?.sort) where = `layer "${layer.name}", which has a sort`;
    }
    if (where === undefined) return;
    this._warnedZIndex = true;
    devWarn(
      `${this.constructor.name} on entity "${this.entity.name}": zIndex ` +
        `${this._zIndex} has no effect inside ${where}, because the depth ` +
        `key orders the children every frame. Shift the key with ` +
        `sortOffset, or draw on a layer without sort.`,
    );
  }

  /** Development builds: remember the pose the render object now holds. */
  private recordPose(): void {
    const object = this.renderObject;
    const pose = (this._lastPose ??= [0, 0, 0, 1, 1]);
    pose[0] = object.position.x;
    pose[1] = object.position.y;
    pose[2] = object.rotation;
    pose[3] = object.scale.x;
    pose[4] = object.scale.y;
  }

  /**
   * Development builds: warn once when the render object's pose differs from
   * the one the last pose write left, because something outside the Transform
   * wrote it and this write is about to discard that change.
   */
  private warnIfPoseChangedOutside(): void {
    const pose = this._lastPose;
    if (!pose) return;
    const object = this.renderObject;
    const changed: string[] = [];
    if (object.position.x !== pose[0] || object.position.y !== pose[1]) {
      changed.push("position");
    }
    if (object.rotation !== pose[2]) changed.push("rotation");
    if (object.scale.x !== pose[3] || object.scale.y !== pose[4]) {
      changed.push("scale");
    }
    if (changed.length === 0) return;
    this._watchPose = false;
    this._lastPose = undefined;
    devWarn(
      `${this.constructor.name} on entity "${this.entity.name}": its render ` +
        `object's ${changed.join(", ")} changed outside the entity's ` +
        `Transform, and DisplaySystem overwrites the render object's pose ` +
        `from the Transform every frame, so the change is lost. Move, rotate ` +
        `or scale the entity's Transform, or add a render-only offset with ` +
        `modifiers.addTransform(). Setting width or height on the render ` +
        `object changes its scale too.`,
    );
  }

  private applyAppearance(): void {
    this.applyEffectiveAlpha(this._userAlpha * this.modifiers.opacityFactor);
    this.renderObject.visible =
      this._userVisible && this.effectiveEnabled && this.modifiers.visible;
  }
}
