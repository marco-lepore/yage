import {
  System,
  Phase,
  QueryCacheKey,
  Transform,
  Vec2Buffer,
} from "@yagejs/core";
import type { EngineContext, QueryResult } from "@yagejs/core";
import { RendererKey } from "@yagejs/renderer";
import { Anchor } from "./types.js";
import { UISurface } from "./UISurface.js";
import { setViewport } from "./yoga-helpers.js";
import { anchorFractions } from "./internal/anchor.js";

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
  private virtualWidth = 0;
  private virtualHeight = 0;

  onRegister(context: EngineContext): void {
    const queryCache = context.resolve(QueryCacheKey);
    this.surfaceQuery = queryCache.register([UISurface]);

    const renderer = context.resolve(RendererKey);
    const size = renderer.virtualSize;
    this.virtualWidth = size.width;
    this.virtualHeight = size.height;

    setViewport(this.virtualWidth, this.virtualHeight);
  }

  update(): void {
    for (const entity of this.surfaceQuery) {
      const surface = entity.get(UISurface);
      if (!surface.enabled || !surface.visible) continue;
      const box = surface._box;
      if (this.onlyChanged && !box.yogaNode.isDirty()) continue;
      const anchor = surface._anchor;
      const offset = surface._offset;

      // "transform" pins the root panel to the entity's Transform, in the
      // layer's local space: the panel shrinks to its content and `anchor`
      // is the pivot on it. The layer's `space` is independent: on a
      // world-space layer that is diegetic UI that scales with the camera;
      // on a screen-space layer, pair it with a `ScreenFollow` that writes
      // projected coordinates each frame for a constant-size billboard.
      if (surface._positioning === "transform") {
        box.setBox(null);
        const { width, height } = box.layout();
        const source = entity
          .get(Transform)
          .getWorldPositionInto(this.positionScratch);
        let left = source.x + offset.x;
        let top = source.y + offset.y;
        if (anchor !== undefined) {
          const pivot = pivotOffsetFromAnchor(anchor, width, height);
          left += pivot.x;
          top += pivot.y;
        }
        box.displayObject.position.set(left, top);
        continue;
      }

      // "anchor" (default): the box is the viewport, so the root's
      // percentages and absolute position resolve against the screen, and
      // `anchor` aligns the root inside it.
      box.setBox({
        width: this.virtualWidth,
        height: this.virtualHeight,
        anchor: anchor ?? Anchor.TopLeft,
      });
      box.layout();
      box.displayObject.position.set(offset.x, offset.y);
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
  const at = anchorFractions(anchor);
  return { x: (vw - pw) * at.x, y: (vh - ph) * at.y };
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
  const at = anchorFractions(anchor);
  // `0 - …`, not `-…`: a left or top anchor gives 0, never -0.
  return { x: 0 - pw * at.x, y: 0 - ph * at.y };
}
