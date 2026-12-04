import { Container } from "pixi.js";
import { ServiceKey } from "@yagejs/core";
import type { EngineEvents, ErrorBoundary, EventBus } from "@yagejs/core";
import type { DisplayContainer, SceneRenderTree } from "@yagejs/renderer";
import type { UIContainerElement, UIElement } from "./types.js";
import { fontsLoaded } from "./internal/fonts.js";
import { UIColumnRoot } from "./internal/column-root.js";
import { computePosition } from "./positioning.js";
import type { Dimensions, Placement, Rect } from "./positioning.js";
import { bindUIErrorBoundary, runUICallback } from "./error-boundary.js";
import { readElementRect } from "./focus/element-rect.js";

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
 * {@link FloatingHandle.setContent}, or builds it in
 * {@link FloatingHandle.content}; the overlay re-anchors it to
 * `getReference()` every frame and lays the content out shrink-to-content.
 */
export interface FloatingHandle {
  /** The float's Pixi container, which the overlay positions. */
  readonly container: DisplayContainer;
  /**
   * The UI container that holds the float's content. Its children are
   * stacked in a column, each at its natural width. A renderer that builds
   * the content itself adds its elements here (the React layer portals into
   * it); the float lays out again whenever one is added, removed, reordered,
   * hidden or changes size. {@link setContent} replaces everything in it.
   */
  readonly content: UIContainerElement;
  /**
   * Show `element` as the float's content, laid out shrink-to-content. The
   * elements already in {@link content} are destroyed. `release()` destroys
   * the content, and so does the scene's exit if the float is still held.
   */
  setContent(element: UIElement): void;
  setReference(get: () => UIElement | null): void;
  setConfig(cfg: FloatConfig): void;
  /** Show/position (`true`) or hide (`false`) without releasing. */
  setActive(active: boolean): void;
  /** Restack above all current floats (call when (re)opening). */
  bringToFront(): void;
  release(): void;
}

interface Entry {
  container: DisplayContainer;
  /** Holds the content; destroyed with the entry, its elements with it. */
  column: UIColumnRoot;
  getReference: () => UIElement | null;
  config: FloatConfig;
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

/**
 * Call a game-supplied getter under the UI error boundary above `owner`, so a
 * throw is recorded against it before it propagates.
 */
function readUICallback<T>(
  owner: DisplayContainer,
  kind: string,
  read: () => T,
  initial: T,
): T {
  let value = initial;
  runUICallback(owner, kind, () => {
    value = read();
  });
  return value;
}

/** Destroy an entry's content, then its container. */
function disposeEntry(entry: Entry): void {
  entry.column.destroy();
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
 * pure `computePosition` engine (offset → flip → shift → size); content is
 * the UI elements in each handle's `content` container, so the overlay knows
 * nothing about React.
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

  /** Removes the `fonts:loaded` listener; `undefined` without an event bus. */
  private readonly stopFontWatch: (() => void) | undefined;

  /**
   * `events` is the engine's event bus. With it, the overlay tells every
   * float's content when a font face loads, for as long as the overlay lives,
   * whether or not its scene is active.
   */
  constructor(
    private readonly errorBoundary?: ErrorBoundary,
    events?: EventBus<EngineEvents>,
  ) {
    this.stopFontWatch = events?.on("fonts:loaded", ({ families }) =>
      this._fontsLoaded(families),
    );
  }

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
    const column = new UIColumnRoot({ capChildren: true });
    container.addChild(column.displayObject);
    const entry: Entry = {
      container,
      column,
      getReference: () => null,
      config: {},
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
      content: column,
      setContent: (element) => {
        for (const child of [...column.children]) {
          if (child === element) continue;
          column.removeElement(child);
          child.destroy();
        }
        column.addElement(element);
      },
      setReference: (get) => {
        entry.getReference = get;
        entry.dirty = true;
      },
      setConfig: (cfg) => {
        entry.config = { ...cfg };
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
      const ref = readUICallback(
        e.container,
        "UI floating reference",
        e.getReference,
        null,
      );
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
      // Adding, removing, reordering or hiding content marks the column
      // dirty, and so does a change inside an element (new text, a font that
      // loaded); laying it out clears the flag.
      const inputsChanged =
        e.dirty ||
        e.column.yogaNode.isDirty() ||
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
        size = e.column.layout(cfg.maxWidth);
      });
      let pos = computePosition(triggerRect, size, viewport, cfg);
      const effMax = Math.min(cfg.maxWidth ?? Infinity, pos.available.width);
      if (size.width > effMax + 0.5) {
        runUICallback(e.container, "UI floating layout", () => {
          size = e.column.layout(effMax);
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

  /**
   * Tell the content of every float that faces of `families` finished
   * loading, so its texts measure again.
   * @internal
   */
  _fontsLoaded(families: readonly string[]): void {
    for (const e of this.entries) fontsLoaded(e.column, families);
  }

  destroy(): void {
    this.stopFontWatch?.();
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

/** Per-scene key, registered by `UIPlugin`'s scene hooks. */
export const FloatingOverlayKey = new ServiceKey<FloatingOverlay>(
  "floatingOverlay",
  { scope: "scene" },
);
