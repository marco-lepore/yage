import { describe, expect, it, vi } from "vitest";
import { Container, Graphics, Sprite } from "pixi.js";
import { attachMask, createMask } from "./attachMask.js";
import { rectMask } from "./rectMask.js";

describe("leaf masks", () => {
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
