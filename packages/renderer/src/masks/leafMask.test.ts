import { describe, expect, it, vi } from "vitest";
import { Container, Graphics, Sprite, Texture } from "pixi.js";
import { attachMask, createMask } from "./attachMask.js";
import { rectMask } from "./rectMask.js";
import { graphicsMask } from "./graphicsMask.js";
import { textureMask } from "./textureMask.js";
import { registerTexture, unregisterTexture } from "../assets.js";
import { GraphicsComponent } from "../GraphicsComponent.js";
import { ContainerComponent } from "../ContainerComponent.js";

describe("leaf masks", () => {
  it("measures a translated leaf in its own pixels and applies placement just once in the Inspector", () => {
    const layer = new Container();
    layer.position.set(100, 200);
    const graphic = new GraphicsComponent().draw((g) =>
      g.rect(0, 0, 100, 80).fill(0xffffff),
    );
    const target = layer.addChild(graphic.renderObject);
    target.position.set(50, 25);
    let width = 20;
    const mask = graphic.setMask(
      graphicsMask((g) => g.clear().rect(0, 0, width, 15).fill(0xffffff)),
    );
    const space = (target.mask as Graphics).parent;
    space?.onRender?.({} as never);
    expect(target.children).toHaveLength(0);
    expect(graphic.localBounds).toEqual({ x: 0, y: 0, width: 20, height: 15 });
    expect(graphic.inspectRender().bounds).toEqual({
      x: 50,
      y: 25,
      width: 20,
      height: 15,
    });

    target.rotation = 0.4;
    target.scale.set(-2, 3);
    graphic.pivot = { x: 3, y: 5 };
    width = 12;
    mask.redraw();
    expect(graphic.localBounds).toEqual({
      x: -3,
      y: -5,
      width: 12,
      height: 15,
    });
    mask.setInverse(true);
    expect(graphic.localBounds).toEqual({
      x: -3,
      y: -5,
      width: 100,
      height: 80,
    });
    mask.setInverse(false);
    mask.remove();
    expect(graphic.localBounds).toEqual({
      x: -3,
      y: -5,
      width: 100,
      height: 80,
    });
    layer.destroy({ children: true });
  });

  it("measures a part through its own anchored texture mask before rendering", () => {
    const figure = new ContainerComponent();
    const part = figure.addDrawing({
      position: { x: 60, y: 40 },
      draw: (g) => g.rect(0, 0, 100, 80).fill(0xffffff),
    });
    registerTexture("part-mask", Texture.WHITE);
    try {
      part.setMask(
        textureMask("part-mask", {
          x: 10,
          y: 25,
          width: 40,
          height: 10,
          anchor: { x: 0.5, y: 0.5 },
        }),
      );
      expect(part.localBounds).toEqual({ x: 0, y: 20, width: 30, height: 10 });
      part.setMask(rectMask({ x: 120, y: 0, width: 5, height: 8 }));
      expect(part.localBounds).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    } finally {
      part.clearMask();
      unregisterTexture("part-mask", Texture.WHITE);
      figure.renderObject.destroy({ children: true });
    }
  });

  it.each([new Sprite(), new Graphics()])(
    "follows a leaf without giving it children",
    (target) => {
      const add = vi.spyOn(target, "addChild");
      const layer = new Container();
      const handle = attachMask(
        target,
        rectMask({ x: 1, y: 2, width: 4, height: 5 }),
      );
      layer.addChild(target);
      expect(add).not.toHaveBeenCalled();
      const node = target.mask as Graphics;
      const space = node.parent;
      expect(space?.parent).toBe(layer);
      target.position.set(13, 17);
      target.pivot.set(3, 2);
      target.rotation = 0.25;
      target.scale.set(-2, 3);
      space?.onRender?.({} as never);
      space?.updateLocalTransform();
      const pt = { x: 4, y: 7 };
      const expected = target.localTransform.apply(pt);
      const actual = space?.localTransform.apply(pt);
      expect(actual?.x).toBeCloseTo(expected.x);
      expect(actual?.y).toBeCloseTo(expected.y);
      const next = new Container();
      next.addChild(target);
      expect(layer.children).toHaveLength(0);
      expect(space?.parent).toBe(next);
      handle.remove();
      handle.remove();
      expect(node.destroyed).toBe(true);
      expect(space?.destroyed).toBe(true);
      expect(next.children).toHaveLength(1);
      layer.addChild(target);
      expect(layer.children).toHaveLength(1);
      layer.destroy({ children: true });
      next.destroy();
    },
  );
  it("preserves texture-local offsets and clears a suspended mask", () => {
    const parent = new Container();
    const target = parent.addChild(new Sprite());
    const node = new Sprite();
    node.position.set(3, 9);
    const h = createMask(
      target,
      () => ({ node, owned: true, attachToTarget: true, inverse: false }),
      undefined,
      true,
    );
    h.suspend();
    expect(parent.children).toHaveLength(1);
    h.resume();
    expect(node.position.x).toBe(3);
    expect(node.position.y).toBe(9);
    expect(parent.children).toHaveLength(2);
    h.suspend();
    h.remove();
    expect(node.destroyed).toBe(true);
    parent.destroy({ children: true });
  });
});
