import { beforeAll, describe, expect, it } from "vitest";
import {
  Container,
  EventBoundary,
  extensions,
  FederatedContainer,
} from "pixi.js";
import Yoga from "yoga-layout";
import { setYoga } from "./yoga-helpers.js";
import { UISurface } from "./UISurface.js";
import { Anchor } from "./types.js";

beforeAll(() => {
  setYoga(Yoga);
  // Pixi adds its pointer members to `Container` when a renderer is built;
  // with none here, install them for the hit test.
  extensions.mixin(Container, FederatedContainer);
});

/**
 * Two surfaces of the same size on one sortable layer, laid out the way
 * `UILayoutSystem` lays an anchored surface out. No frame is drawn, so Pixi
 * composes no transforms and both boxes cover the same point.
 */
function twoSurfaces(): {
  layer: Container;
  first: UISurface;
  second: UISurface;
} {
  const layer = new Container();
  layer.sortableChildren = true;
  const surfaces = [0, 1].map(() => {
    const surface = new UISurface({ width: 100, height: 40 });
    surface._box.setBox({ width: 800, height: 600, anchor: Anchor.TopLeft });
    surface._box.layout();
    layer.addChild(surface._box.displayObject as Container);
    return surface;
  });
  return { layer, first: surfaces[0]!, second: surfaces[1]! };
}

/** The surface whose root the hit chain at `(x, y)` crosses. */
function surfaceHitAt(
  layer: Container,
  surfaces: readonly UISurface[],
  x: number,
  y: number,
): UISurface | undefined {
  layer.sortChildren();
  let node: Container | null = new EventBoundary(layer).hitTest(x, y);
  while (node !== null) {
    const owner = surfaces.find((s) => s.root.displayObject === node);
    if (owner) return owner;
    node = node.parent;
  }
  return undefined;
}

describe("UISurface draw order", () => {
  it("draws and hit-tests a raised surface above one added after it", () => {
    const { layer, first, second } = twoSurfaces();
    expect(surfaceHitAt(layer, [first, second], 10, 10)).toBe(second);

    first.root.zIndex = 5;

    expect(first.root.zIndex).toBe(5);
    expect(surfaceHitAt(layer, [first, second], 10, 10)).toBe(first);
    // Sorted last, so drawn last: above the other surface.
    expect(layer.children.at(-1)).toBe(first._box.displayObject);
  });

  it("takes the zIndex it was built with", () => {
    const surface = new UISurface({ zIndex: 3 });
    expect(surface._box.displayObject.zIndex).toBe(3);
    expect(surface.root.zIndex).toBe(3);
  });
});
