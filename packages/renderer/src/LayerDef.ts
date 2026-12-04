import type { Entity } from "@yagejs/core";
import type { LayerRenderTargetOptions } from "./RenderTarget.js";

/** Coordinate space a layer lives in. See `LayerDef.space`. */
export type LayerSpace = "world" | "screen" | "canvas";

/**
 * Coordinate space a created layer draws in: its `LayerDef.space`, or
 * `"texture"` for a layer declared with `renderTarget`, which draws in its
 * texture's pixels.
 */
export type RenderLayerSpace = LayerSpace | "texture";

/**
 * Which part of the scene's picture an on-screen layer belongs to. See
 * `LayerDef.group`.
 */
export type LayerGroup = "world" | "ui";

/**
 * What a layer's depth-key function reads for one child of the layer.
 *
 * `DisplaySystem` reuses one item for every child, so read its fields inside
 * the call and keep no reference to it.
 */
export interface SortItem {
  /** The child's x position in its layer, in pixels. */
  readonly x: number;
  /** The child's y position in its layer, in pixels. */
  readonly y: number;
  /**
   * The `sortOffset` of the component that draws the child; `0` for a child
   * no component owns.
   */
  readonly sortOffset: number;
  /**
   * The entity whose component draws the child. `undefined` for a container
   * added to the layer without a component.
   */
  readonly entity: Entity | undefined;
}

/**
 * Depth-key function applied to a layer's children before each render.
 * Receives one {@link SortItem} per child and returns the **paint order
 * key** — lower values render first (behind), higher values render on top.
 *
 * Default behaviour (no `sort`) is **insertion order** — entities render
 * in the order their visual containers were added. Use `ySort` for the
 * classic top-down 2D depth rule, or compose your own depth-key for
 * isometric / layered-depth setups. A key that reads another component
 * through `item.entity` costs a component lookup per child per frame.
 *
 * `DisplaySystem` writes the key to each child's Pixi `zIndex` after
 * transform sync, so on a sorted layer the key replaces any `zIndex` the
 * child's component sets.
 */
export type LayerSortFn = (item: SortItem) => number;

/**
 * Declarative layer definition attached to a Scene subclass via
 * `readonly layers = [...]`, or passed to `SceneRenderTree.ensureLayer` to
 * create a layer at runtime. The renderer augments `Scene` in core (via
 * `scene-augmentation.ts`) so this field is typed without core depending
 * on renderer.
 *
 * A layer either draws on screen ({@link OnScreenLayerDef}, with an
 * `order`) or into a texture ({@link RenderTargetLayerDef}, with a
 * `renderTarget` and no `order`).
 */
export type LayerDef = OnScreenLayerDef | RenderTargetLayerDef;

/**
 * A layer that draws on screen, at its `order` among the scene's layers.
 *
 * A layer's `space` controls whether cameras transform it:
 * - `"world"` (default) — cameras auto-bind the layer (unless spawned with
 *   `autoBind: false`), so it scrolls/zooms with the world.
 * - `"screen"` — cameras skip the layer on auto-bind, so it stays fixed
 *   to the viewport. Use for HUD, menus, dialogs, or any UI you want
 *   anchored to the screen.
 * - `"canvas"` — drawn in canvas pixels, outside the responsive fit and the
 *   letterbox clip, and never bound by a camera. Use for content in the
 *   letterbox bars.
 *
 * UI plugins auto-provision a screen-space `"ui"` layer when no layer is
 * explicitly declared, so a single `new UISurface(...)` keeps working with
 * zero layer wiring.
 */
export interface OnScreenLayerDef {
  /**
   * Unique layer name within a scene. `"default"` is special — every
   * scene's render tree auto-creates a layer called `"default"` at order 0,
   * and any sprite/text/graphics with no explicit `layer` renders there.
   * Declaring `{ name: "default", order: 0, sort, space, isRenderGroup }`
   * configures that pre-created layer (e.g. `{ name: "default", order: 0,
   * sort: ySort }` to depth-sort the layer your entities are already on).
   * `order` is required, but the value declared for `"default"` is ignored
   * — `"default"` is the order-0 layer by definition.
   * Use any other name to add a separate custom layer.
   */
  name: string;
  /** Draw order within the scene. Lower values render first (behind higher values). */
  order: number;
  /**
   * Coordinate space the layer lives in. Default: `"world"`.
   *
   * - `"world"`: included in a camera's auto-bindings, so it scrolls and
   *   zooms with the camera. Use for gameplay layers (background, entities,
   *   foreground), parallax, and diegetic UI that should follow an entity.
   *   Naming the layer in a camera's `bindings` changes how it follows,
   *   not whether it does, unless the camera sets `autoBind: false`.
   * - `"screen"`: excluded from auto-bindings; stays fixed to the viewport.
   *   Use for HUD, menus, dialogs, and other screen-anchored UI. Cameras
   *   can still opt in explicitly by naming the layer in their `bindings`.
   * - `"canvas"`: drawn in canvas CSS pixels, outside the responsive-fit
   *   scale and the `letterbox` clip, so it reaches the letterbox bars. Use
   *   for branding or a scoreboard in the bars. Every canvas layer draws
   *   above every scene's world and screen layers. A scene's canvas layers
   *   follow its place on the scene stack, and `order` sorts them within
   *   the scene. No camera binds it; naming one in `bindings`
   *   throws. Scene-scope `fx` and `setMask` do not cover it.
   */
  space?: LayerSpace;
  /**
   * Whether the layer is part of the world picture or of the UI drawn over
   * it. `tree.world.fx` and `tree.world.setMask` cover the world group and
   * leave the UI group alone, so a color grade or a blur on the world keeps
   * the HUD sharp.
   *
   * The scene's layers split at one point in draw order: every layer at or
   * below the topmost world layer is in the world group, and every layer
   * above it is in the UI group. A world layer is one with
   * `group: "world"`, or one with `space: "world"` and no `group`. So a
   * screen-space backdrop below the world joins the world group, and a
   * screen-space HUD above it is UI, with no `group` set.
   *
   * - `"world"`: makes the layer a world layer whatever its `space`, so
   *   every layer below it joins the world group too. Use it for a
   *   screen-space layer that belongs to the picture above the gameplay
   *   layers, such as fog or a lighting overlay.
   * - `"ui"`: keeps the layer out of the world group. It must draw above
   *   every world layer: one at or below a world layer throws when it is
   *   created, naming both layers, and so does a world layer created later
   *   above it. Use it for a world-space layer that must stay crisp, such
   *   as floating damage numbers.
   *
   * A screen-space layer with no `group` that draws between world layers
   * is in the world group, and a development build warns once for it,
   * whether it was declared there or a world layer created later landed
   * above it: it may be a HUD that world effects now cover. Give it
   * `group: "world"` if it belongs to the world picture, or an order above
   * every world layer to keep it in the UI group. A `"canvas"` layer is in neither group and takes no
   * `group`. "World" names both a coordinate space and a group: `space`
   * decides whether cameras move the layer, `group` decides which effects
   * cover it.
   */
  group?: LayerGroup;
  /**
   * Depth-key function applied to the layer's children. When set,
   * `DisplaySystem` computes every child's key each frame and the layer
   * draws its children in key order. Default: unset (insertion order).
   *
   * Use `ySort` for the classic top-down depth rule. A visual's
   * `sortOffset` shifts its key (Godot's `y_sort_origin` pattern — key a
   * sprite at its apparent footprint instead of its anchor).
   *
   * On a layer without `sort`, a visual's `zIndex` orders it among its
   * siblings. On a sorted layer the key decides the order instead.
   */
  sort?: LayerSortFn;
  /**
   * Promote the layer's container to a Pixi v8 render group boundary so its
   * children render as a separate pass with their own uniform scope. Default:
   * `false`.
   *
   * Why this exists: when a filter is applied to anything inside a render
   * group, Pixi composes the filter's `uWorldTransformMatrix` from the active
   * render group's transform and leaves it on the global uniform stack until
   * the group ends. Sibling render passes that read `globalUniforms` directly —
   * notably `@pixi/tilemap`'s `TilemapPipe.execute` (which pulls
   * `_activeUniforms.at(-1)`) — pick up that polluted matrix and visibly drift.
   *
   * Set `isRenderGroup: true` on layers that contain filtered content AND on
   * any sibling layer whose contents must stay unaffected (e.g. a canopy
   * tilemap above filtered entities). Both layers then sit inside their own
   * uniform scope, and the filter's transform stays scoped to its source.
   */
  isRenderGroup?: boolean;
  /** Only a {@link RenderTargetLayerDef} draws into a texture. */
  renderTarget?: never;
}

/**
 * A layer that draws into a texture, not the screen. Visuals join the layer
 * with `layer: name` as on any layer and follow their entity's `Transform`,
 * in the texture's pixels, so several entities can draw into one texture.
 * Show the texture with a `SpriteComponent` on another layer, through the
 * `texture` key or `layer.renderTarget.texture`. Use it for a radar, a
 * security-camera screen, a minimap or a light buffer.
 *
 * Declare it on the scene, or create it at runtime from the entity that
 * needs it with `this.use(SceneRenderTreeKey).ensureLayer(def)`. Either way
 * the texture lives as long as the scene.
 *
 * The layer never draws on screen, so it takes no `order` and no `space`.
 * No camera binds it; a camera whose `bindings` names it throws. The
 * `"default"` layer cannot be one, and scene-scope `fx` and `setMask` do not
 * reach it. The layer's own `fx` and `setMask` apply inside the texture.
 * Render-target layers redraw in the order they were created, so a
 * render-target layer that shows another's texture is created after it.
 */
export interface RenderTargetLayerDef extends Omit<
  OnScreenLayerDef,
  "order" | "space" | "group" | "renderTarget"
> {
  /** The texture the layer draws into. */
  renderTarget: LayerRenderTargetOptions;
  /** A render-target layer never draws on screen, so it has no order. */
  order?: never;
  /** A render-target layer draws in its texture's pixels. */
  space?: never;
  /** A render-target layer draws into its texture, in neither group. */
  group?: never;
}
