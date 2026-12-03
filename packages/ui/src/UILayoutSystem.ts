import {
  EventBusKey,
  System,
  Phase,
  QueryCacheKey,
  Transform,
  Vec2Buffer,
} from "@yagejs/core";
import type { EngineContext, QueryResult } from "@yagejs/core";
import { RendererKey } from "@yagejs/renderer";
import { Direction } from "yoga-layout";
import { Anchor } from "./types.js";
import { UISurface } from "./UISurface.js";
import { setViewport } from "./yoga-helpers.js";
import { placeElement } from "./internal/element-transform.js";
import { fontsLoaded } from "./internal/fonts.js";

/**
 * Resolves anchor positions and runs Yoga layout for all UISurface components.
 * Runs in LateUpdate (after game logic, before render).
 */
export class UILayoutSystem extends System {
  private readonly positionScratch = new Vec2Buffer();
  readonly phase = Phase.LateUpdate;
  readonly priority: number = 200;
  /** Whether a surface whose layout nothing changed is skipped. */
  protected readonly onlyChanged: boolean = false;

  private surfaceQuery!: QueryResult;
  private stopFontWatch: (() => void) | undefined;
  private virtualWidth = 0;
  private virtualHeight = 0;

  onRegister(context: EngineContext): void {
    const queryCache = context.resolve(QueryCacheKey);
    this.surfaceQuery = queryCache.register([UISurface]);
    // A face that loads changes the size of the texts that name it.
    this.stopFontWatch = context
      .resolve(EventBusKey)
      .on("fonts:loaded", ({ families }) => {
        for (const entity of this.surfaceQuery) {
          fontsLoaded(entity.get(UISurface).root, families);
        }
      });

    const renderer = context.resolve(RendererKey);
    const size = renderer.virtualSize;
    this.virtualWidth = size.width;
    this.virtualHeight = size.height;

    setViewport(this.virtualWidth, this.virtualHeight);
  }

  onUnregister(): void {
    this.stopFontWatch?.();
    this.stopFontWatch = undefined;
  }

  update(): void {
    for (const entity of this.surfaceQuery) {
      const surface = entity.get(UISurface);
      if (!surface.enabled || !surface.visible) continue;
      if (this.onlyChanged && !surface.root.yogaNode.isDirty()) continue;

      const node = surface.root;

      // 1. Run Yoga layout (NaN = shrink-to-content; explicit sizes still work)
      node.yogaNode.calculateLayout(undefined, undefined, Direction.LTR);

      // 2. Apply computed positions to Pixi display objects
      node.applyLayout();

      // 3. Read computed size
      const pw = node.yogaNode.getComputedWidth();
      const ph = node.yogaNode.getComputedHeight();

      // 4. Place the root panel. Two modes:
      //    - "anchor" (default) resolves `anchor` against the viewport.
      //    - "transform" reads `entity.get(Transform).worldPosition` in
      //      the layer's local coord space and uses `anchor` as a pivot
      //      on the panel itself.
      //    The layer's `space` is independent: a `"transform"`-positioned
      //    panel on a world-space layer pins to world coords (diegetic UI
      //    that scales with the camera); on a screen-space layer it pins
      //    to screen coords (pair with a `ScreenFollow` component that
      //    writes projected coords each frame for constant-size
      //    billboards).
      const anchor = surface._anchor;

      let left = 0;
      let top = 0;
      if (surface._positioning === "transform") {
        const source = entity
          .get(Transform)
          .getWorldPositionInto(this.positionScratch);
        left = source.x;
        top = source.y;
        if (anchor !== undefined) {
          const pivot = pivotOffsetFromAnchor(anchor, pw, ph);
          left += pivot.x;
          top += pivot.y;
        }
      } else if (anchor !== undefined) {
        const pos = resolveAnchor(
          anchor,
          this.virtualWidth,
          this.virtualHeight,
          pw,
          ph,
        );
        left = pos.x;
        top = pos.y;
      }
      placeElement(
        surface.root,
        left + surface._offset.x,
        top + surface._offset.y,
      );
    }
  }
}

/**
 * Lays out again, after `UIFocusSystem`, every surface a focus callback
 * changed. A confirm press that shows a dialog or a step that swaps a label
 * runs after the frame's layout, so without this pass the frame is drawn with
 * the new content at the old positions. A surface nothing touched is skipped.
 */
export class UIFocusRelayoutSystem extends UILayoutSystem {
  override readonly priority: number = 203;

  protected override readonly onlyChanged: boolean = true;
}

/**
 * Screen-space anchor resolution: compute the top-left position for a panel
 * of size (`pw`, `ph`) within a viewport of size (`vw`, `vh`) such that the
 * named corner of the panel aligns with the named corner of the viewport.
 */
export function resolveAnchor(
  anchor: Anchor,
  vw: number,
  vh: number,
  pw: number,
  ph: number,
): { x: number; y: number } {
  let x = 0;
  let y = 0;

  // Horizontal
  switch (anchor) {
    case Anchor.TopLeft:
    case Anchor.CenterLeft:
    case Anchor.BottomLeft:
      x = 0;
      break;
    case Anchor.TopCenter:
    case Anchor.Center:
    case Anchor.BottomCenter:
      x = (vw - pw) / 2;
      break;
    case Anchor.TopRight:
    case Anchor.CenterRight:
    case Anchor.BottomRight:
      x = vw - pw;
      break;
  }

  // Vertical
  switch (anchor) {
    case Anchor.TopLeft:
    case Anchor.TopCenter:
    case Anchor.TopRight:
      y = 0;
      break;
    case Anchor.CenterLeft:
    case Anchor.Center:
    case Anchor.CenterRight:
      y = (vh - ph) / 2;
      break;
    case Anchor.BottomLeft:
    case Anchor.BottomCenter:
    case Anchor.BottomRight:
      y = vh - ph;
      break;
  }

  return { x, y };
}

/**
 * World-space pivot offset: compute the offset to add to a Transform
 * position so that the named corner of the panel sits at the Transform.
 *
 * `Anchor.Center` returns `(-pw/2, -ph/2)` (panel center at Transform).
 * `Anchor.BottomCenter` returns `(-pw/2, -ph)` (panel's bottom-center at
 * Transform — the natural "hovers above this entity" primitive for
 * health bars / nameplates).
 */
export function pivotOffsetFromAnchor(
  anchor: Anchor,
  pw: number,
  ph: number,
): { x: number; y: number } {
  let x = 0;
  let y = 0;

  switch (anchor) {
    case Anchor.TopLeft:
    case Anchor.CenterLeft:
    case Anchor.BottomLeft:
      x = 0;
      break;
    case Anchor.TopCenter:
    case Anchor.Center:
    case Anchor.BottomCenter:
      x = -pw / 2;
      break;
    case Anchor.TopRight:
    case Anchor.CenterRight:
    case Anchor.BottomRight:
      x = -pw;
      break;
  }

  switch (anchor) {
    case Anchor.TopLeft:
    case Anchor.TopCenter:
    case Anchor.TopRight:
      y = 0;
      break;
    case Anchor.CenterLeft:
    case Anchor.Center:
    case Anchor.CenterRight:
      y = -ph / 2;
      break;
    case Anchor.BottomLeft:
    case Anchor.BottomCenter:
    case Anchor.BottomRight:
      y = -ph;
      break;
  }

  return { x, y };
}
