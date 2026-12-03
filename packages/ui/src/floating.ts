import { Container } from "pixi.js";
import { ServiceKey } from "@yagejs/core";
import type { ErrorBoundary } from "@yagejs/core";
import type { DisplayContainer, SceneRenderTree } from "@yagejs/renderer";
import type { UIElement } from "./types.js";
import { computePosition } from "./positioning.js";
import type { Dimensions, Placement, Rect } from "./positioning.js";
import { bindUIErrorBoundary, runUICallback } from "./error-boundary.js";
import { readElementRect } from "./focus/element-rect.js";
import { placeElement } from "./internal/element-transform.js";

/**
 * Per-floating-element config. All optional; the floating layer fills
 * sensible defaults (`computePosition` defaults: center placement, flip +
 * shift on). `maxWidth` caps content width; it always also clamps to the
 * space available at the resolved side so a bubble can't run off-screen.
 */
export interface FloatConfig {
  placement?: Placement | undefined;
  offset?: number | undefined;
  padding?: number | undefined;
  maxWidth?: number | undefined;
  flip?: boolean | undefined;
  shift?: boolean | undefined;
}

/**
 * One live floating element. The owner hands it content with
 * {@link FloatingHandle.setContent}; the overlay re-anchors it to
 * `getReference()` every frame and lays the content out shrink-to-content.
 */
export interface FloatingHandle {
  /**
   * The float's Pixi container. For a renderer that builds content outside
   * `@yagejs/ui` elements (the React layer portals into it); hand-built
   * content goes through {@link setContent}.
   */
  readonly container: DisplayContainer;
  /**
   * Show `element` as the float's content, laid out shrink-to-content. A
   * previous content element is destroyed. `release()` destroys the current
   * one, and so does the scene's exit if the float is still held.
   */
  setContent(element: UIElement): void;
  setReference(get: () => UIElement | null): void;
  setConfig(cfg: FloatConfig): void;
  /**
   * Supply how the float's content is laid out shrink-to-content for a given
   * `maxWidth` (`undefined` → natural width). Returns the stacked size. The
   * React side feeds reconciler roots through `layoutFloat`; the imperative
   * side lays out the node it parented in.
   *
   * `elements` returns the UI elements `fn` lays out. When one of them
   * reports a pending layout change (its Yoga node is dirty, as after a
   * `UIText` measures again because its font loaded), the next overlay update
   * lays the float out again without an {@link invalidateLayout} call.
   */
  setLayout(
    fn: (maxWidth: number | undefined) => Dimensions,
    elements?: () => readonly UIElement[],
  ): void;
  /**
   * Re-run content layout on the next overlay update.
   *
   * Call this after changing content the overlay cannot see change: a layout
   * callback whose elements were not passed to {@link setLayout}. Trigger
   * movement, viewport changes, config changes, reopening and a pending
   * layout change in the content's elements are detected automatically.
   */
  invalidateLayout(): void;
  /** Show/position (`true`) or hide (`false`) without releasing. */
  setActive(active: boolean): void;
  /** Restack above all current floats (call when (re)opening). */
  bringToFront(): void;
  release(): void;
}

interface Entry {
  container: DisplayContainer;
  /** The element handed to `setContent`, destroyed with the entry. */
  content: UIElement | undefined;
  getReference: () => UIElement | null;
  config: FloatConfig;
  layout: (maxWidth: number | undefined) => Dimensions;
  /** The elements `layout` lays out, read for a pending layout change. */
  elements: () => readonly UIElement[];
  active: boolean;
  z: number;
  dirty: boolean;
  referenceRect: Rect | null;
  viewportWidth: number;
  viewportHeight: number;
}

const OVERLAY_LAYER = "ui-overlay";
const OVERLAY_LAYER_ORDER = 1_000_000;
const EMPTY_SIZE: Dimensions = { width: 0, height: 0 };
const NO_ELEMENTS = (): readonly UIElement[] => [];

/**
 * Whether a shown element of the float has a layout change pending. Yoga
 * marks a node and its ancestors dirty when the node's content changes, and
 * `layoutFloat` clears the flag; hidden elements are skipped there, so they
 * are skipped here too.
 */
function contentNeedsLayout(elements: readonly UIElement[]): boolean {
  for (const element of elements) {
    if (element.displayObject.visible && element.yogaNode.isDirty()) {
      return true;
    }
  }
  return false;
}

/** Destroy an entry's content element, then its container. */
function disposeEntry(entry: Entry): void {
  const content = entry.content;
  entry.content = undefined;
  content?.destroy();
  entry.container.removeFromParent();
  entry.container.destroy({ children: true });
}

function sameRect(a: Rect | null, b: Rect): boolean {
  return (
    a !== null &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height
  );
}

/**
 * One screen-space, top-most overlay per scene that every floating element
 * (tooltip, popover, menu, …) parents into. Decoupled from any single
 * `UIRoot`: triggers are projected into the overlay's coordinate space via
 * `toLocal`, so world-space / camera-transformed triggers anchor correctly,
 * and z-order is managed across all roots. Positioning is delegated to the
 * pure `computePosition` engine (offset → flip → shift → size); content
 * layout is delegated to a per-handle `setLayout` callback so the overlay
 * knows nothing about React or specific node types.
 */
export class FloatingOverlay {
  private layer: DisplayContainer | null = null;
  private readonly entries = new Set<Entry>();
  private readonly currentReferenceRect: Rect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  };
  private zSeq = 1;

  constructor(private readonly errorBoundary?: ErrorBoundary) {}

  /** Idempotently ensure the overlay layer exists in this scene's tree. */
  attach(tree: SceneRenderTree): void {
    if (this.layer) return;
    const layer = tree.ensureLayer(
      { name: OVERLAY_LAYER, order: OVERLAY_LAYER_ORDER },
      { space: "screen" },
    );
    layer.container.sortableChildren = true;
    this.layer = layer.container;
    // Parent any slots acquired before attach (order-independent).
    for (const e of this.entries) this.layer.addChild(e.container);
  }

  acquire(): FloatingHandle {
    const container = new Container();
    if (this.errorBoundary) {
      bindUIErrorBoundary(container, this.errorBoundary);
    }
    container.visible = false;
    const entry: Entry = {
      container,
      content: undefined,
      getReference: () => null,
      config: {},
      layout: () => EMPTY_SIZE,
      elements: NO_ELEMENTS,
      active: false,
      z: 0,
      dirty: true,
      referenceRect: null,
      viewportWidth: Number.NaN,
      viewportHeight: Number.NaN,
    };
    this.entries.add(entry);
    if (this.layer) this.layer.addChild(container);

    return {
      container,
      setContent: (element) => {
        if (entry.content && entry.content !== element) entry.content.destroy();
        entry.content = element;
        container.addChild(element.displayObject);
        entry.layout = (mw) => layoutFloat([element], mw);
        entry.elements = () => [element];
        entry.dirty = true;
      },
      setReference: (get) => {
        entry.getReference = get;
        entry.dirty = true;
      },
      setConfig: (cfg) => {
        entry.config = { ...cfg };
        entry.dirty = true;
      },
      setLayout: (fn, elements) => {
        entry.layout = fn;
        entry.elements = elements ?? NO_ELEMENTS;
        entry.dirty = true;
      },
      invalidateLayout: () => {
        entry.dirty = true;
      },
      setActive: (active) => {
        if (active && !entry.active) entry.dirty = true;
        entry.active = active;
        if (!active) container.visible = false;
      },
      bringToFront: () => {
        entry.z = this.zSeq++;
        container.zIndex = entry.z;
      },
      release: () => {
        this.entries.delete(entry);
        disposeEntry(entry);
      },
    };
  }

  /** Re-anchor every active float. Driven once per frame after UI layout. */
  update(viewport: { width: number; height: number }): void {
    if (!this.layer) return;
    for (const e of this.entries) {
      if (!e.active) continue;
      const ref = e.getReference();
      if (!ref) {
        e.container.visible = false;
        e.dirty = true;
        continue;
      }

      if (!this.readReferenceRect(ref, this.currentReferenceRect)) {
        e.container.visible = false;
        e.dirty = true;
        continue;
      }

      const triggerRect = this.currentReferenceRect;
      const inputsChanged =
        e.dirty ||
        contentNeedsLayout(e.elements()) ||
        !sameRect(e.referenceRect, triggerRect) ||
        e.viewportWidth !== viewport.width ||
        e.viewportHeight !== viewport.height;
      if (!inputsChanged) {
        e.container.visible = true;
        continue;
      }

      const cfg = e.config;
      // Natural size (shrink-to-content, capped only by an explicit
      // maxWidth), then re-cap to the space available at the resolved side
      // so a wide bubble wraps instead of running off-screen.
      let size = EMPTY_SIZE;
      runUICallback(e.container, "UI floating layout", () => {
        size = e.layout(cfg.maxWidth);
      });
      let pos = computePosition(triggerRect, size, viewport, cfg);
      const effMax = Math.min(cfg.maxWidth ?? Infinity, pos.available.width);
      if (size.width > effMax + 0.5) {
        runUICallback(e.container, "UI floating layout", () => {
          size = e.layout(effMax);
        });
        pos = computePosition(triggerRect, size, viewport, cfg);
      }

      e.container.position.set(pos.x, pos.y);
      e.container.visible = true;
      e.referenceRect ??= { x: 0, y: 0, width: 0, height: 0 };
      e.referenceRect.x = triggerRect.x;
      e.referenceRect.y = triggerRect.y;
      e.referenceRect.width = triggerRect.width;
      e.referenceRect.height = triggerRect.height;
      e.viewportWidth = viewport.width;
      e.viewportHeight = viewport.height;
      e.dirty = false;
    }
  }

  destroy(): void {
    for (const e of this.entries) disposeEntry(e);
    this.entries.clear();
    this.layer = null;
  }

  /** Trigger box projected into the overlay's coordinate space. */
  private readReferenceRect(ref: UIElement, out: Rect): boolean {
    const layer = this.layer;
    if (!layer) return false;
    return readElementRect(layer, ref, out);
  }
}

/**
 * Lay out a stack of UI nodes shrink-to-content (optionally capped by
 * `maxWidth`, which wraps text). Returns the stacked content size. Shared by
 * `attachTooltip` (a single node) and the React side (reconciler roots).
 */
export function layoutFloat(
  insts: readonly UIElement[],
  maxWidth: number | undefined,
): Dimensions {
  let totalH = 0;
  let maxW = 0;
  for (const inst of insts) {
    if (!inst.displayObject.visible) continue;
    inst.yogaNode.setMaxWidth(
      maxWidth === undefined || !Number.isFinite(maxWidth)
        ? undefined
        : maxWidth,
    );
    inst.yogaNode.calculateLayout(undefined, undefined);
    inst.applyLayout?.();
    const w = inst.yogaNode.getComputedWidth();
    const h = inst.yogaNode.getComputedHeight();
    placeElement(inst, 0, totalH);
    totalH += h;
    maxW = Math.max(maxW, w);
  }
  return { width: maxW, height: totalH };
}

/** Per-scene key, registered by `UIPlugin`'s scene hooks. */
export const FloatingOverlayKey = new ServiceKey<FloatingOverlay>(
  "floatingOverlay",
  { scope: "scene" },
);
