import { describe, expect, it, vi } from "vitest";
import { ErrorBoundaryKey, Transform, Vec2 } from "@yagejs/core";
import { Graphics, Sprite, Text, Texture } from "pixi.js";
import { registerTexture, unregisterTexture } from "./assets.js";
import { ContainerComponent } from "./ContainerComponent.js";
import { DisplaySystem } from "./DisplaySystem.js";
import { GraphicsComponent } from "./GraphicsComponent.js";
import {
  createRendererTestContext,
  spawnEntityInScene,
} from "./test-helpers.js";

function setup() {
  const ctx = createRendererTestContext();
  const system = new DisplaySystem();
  system._setContext(ctx.context);
  system.onRegister?.(ctx.context);
  const entity = spawnEntityInScene(ctx.scene, "figure");
  entity.add(new Transform({ position: new Vec2(100, 50) }));
  return { ...ctx, system, entity };
}

describe("ContainerComponent", () => {
  it("puts one container on its layer and the Transform drives it", () => {
    const { entity, tree, system } = setup();
    const figure = entity.add(new ContainerComponent());
    figure.addDrawing({ draw: (g) => g.circle(0, 0, 4).fill(0xffffff) });

    expect(figure.renderObject.parent).toBe(tree.defaultLayer.container);
    system.update();
    expect(figure.renderObject.position.x).toBe(100);
    expect(figure.renderObject.position.y).toBe(50);
  });

  it("hosts several drawings, texts and sprites without Pixi warnings", () => {
    const { entity } = setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    registerTexture("container-test-tex", Texture.WHITE);
    try {
      const figure = entity.add(new ContainerComponent());
      const body = figure.addDrawing({
        draw: (g) => g.rect(-5, -5, 10, 10).fill(0xff0000),
      });
      const label = figure.addText({
        text: "POST",
        anchor: { x: 0.5, y: 0.5 },
      });
      const badge = figure.addSprite({
        texture: "container-test-tex",
        position: { x: 3, y: 4 },
      });

      const children = figure.renderObject.children;
      expect(children).toHaveLength(3);
      expect(children[0]).toBeInstanceOf(Graphics);
      expect(children[1]).toBeInstanceOf(Text);
      expect(children[2]).toBeInstanceOf(Sprite);
      expect(figure.parts).toEqual([body, label, badge]);
      expect(label.content).toBe("POST");
      expect(label.anchor).toEqual({ x: 0.5, y: 0.5 });
      expect(badge.position).toEqual({ x: 3, y: 4 });
      expect(warn).not.toHaveBeenCalled();
    } finally {
      unregisterTexture("container-test-tex");
      warn.mockRestore();
    }
  });

  it("sits beside a GraphicsComponent on the same entity", () => {
    const { entity } = setup();
    entity.add(new GraphicsComponent());
    expect(() => entity.add(new ContainerComponent())).not.toThrow();
  });

  it("gives each part its own pose and appearance", () => {
    const { entity } = setup();
    const figure = entity.add(new ContainerComponent());
    const part = figure.addDrawing({
      position: { x: 10, y: -4 },
      rotation: 0.5,
      scale: { x: -1, y: 2 },
      alpha: 0.25,
      visible: false,
      tint: 0x00ff00,
      pivot: { x: 2, y: 3 },
    });
    expect(part.position).toEqual({ x: 10, y: -4 });
    expect(part.rotation).toBe(0.5);
    expect(part.scale).toEqual({ x: -1, y: 2 });
    expect(part.alpha).toBe(0.25);
    expect(part.visible).toBe(false);
    expect(part.tint).toBe(0x00ff00);
    expect(part.pivot).toEqual({ x: 2, y: 3 });

    part.scale = 3;
    expect(part.scale).toEqual({ x: 3, y: 3 });
    part.position = { x: 0, y: 0 };
    expect(part.position).toEqual({ x: 0, y: 0 });
  });

  it("orders parts by zIndex, then by the order they were added", () => {
    const { entity } = setup();
    const figure = entity.add(new ContainerComponent());
    const back = figure.addDrawing();
    const front = figure.addDrawing();
    back.zIndex = 1;
    figure.renderObject.sortChildren();
    expect(figure.renderObject.children).toEqual([front._object, back._object]);
  });

  it("moves a group's parts with the group", () => {
    const { entity } = setup();
    const figure = entity.add(new ContainerComponent());
    const arm = figure.addGroup({ position: { x: 10, y: 0 } });
    const hand = arm.addDrawing({ position: { x: 5, y: 0 } });
    expect(arm.parts).toEqual([hand]);
    expect(hand._object.parent).toBe(arm._object);
    expect(arm._object.parent).toBe(figure.renderObject);
    arm.rotation = Math.PI;
    arm.alpha = 0.5;
    expect(hand._object.parent?.rotation).toBe(Math.PI);
  });

  it("redraws, restyles, retextures and changes text in place", () => {
    const { entity } = setup();
    const figure = entity.add(new ContainerComponent());
    const drawing = figure.addDrawing();
    drawing.draw((g) => g.rect(0, 0, 10, 20).fill(0xffffff));
    expect(drawing.localBounds).toMatchObject({ width: 10, height: 20 });
    drawing.draw((g) => g.clear().rect(0, 0, 4, 4).fill(0xffffff));
    expect(drawing.localBounds).toMatchObject({ width: 4, height: 4 });

    const text = figure.addText({ text: "a", style: { fontSize: 10 } });
    text.setText("bb");
    text.mergeStyle({ fill: 0xff0000 });
    expect(text.content).toBe("bb");
    expect((text._object as Text).style.fontSize).toBe(10);
  });

  it("throws an authored error for a non-finite value", () => {
    const { entity } = setup();
    const part = entity.add(new ContainerComponent()).addDrawing();
    expect(() => {
      part.rotation = Number.NaN;
    }).toThrow(/DrawingPart\.rotation/);
    expect(() => {
      part.position = { x: Infinity, y: 0 };
    }).toThrow(/position\.x/);
    expect(() => {
      part.tint = Number.NaN;
    }).toThrow(/DrawingPart\.tint: tint must be finite/);
    const figure = entity.get(ContainerComponent);
    expect(() => figure.addDrawing({ tint: Infinity })).toThrow(
      /DrawingPart\.constructor: tint must be finite/,
    );
    expect(() => figure.addText({ text: "x", resolution: Infinity })).toThrow(
      /TextPart\.constructor: resolution must be finite and > 0/,
    );
    expect(figure.parts).toEqual([part]);
  });

  it("destroys a part on request and refuses to use it afterwards", () => {
    const { entity } = setup();
    const figure = entity.add(new ContainerComponent());
    const keep = figure.addDrawing();
    const gone = figure.addDrawing();
    const object = gone._object;
    gone.destroy();
    expect(gone.destroyed).toBe(true);
    expect(object.destroyed).toBe(true);
    expect(figure.parts).toEqual([keep]);
    expect(figure.renderObject.children).toEqual([keep._object]);
    expect(() => gone.draw(() => {})).toThrow(/destroyed.*"figure"/);
    expect(() => gone.destroy()).not.toThrow();
  });

  it("destroys every part, nested groups included, with the entity", () => {
    const { entity, scene } = setup();
    const figure = entity.add(new ContainerComponent());
    const group = figure.addGroup();
    const inner = group.addDrawing();
    const text = figure.addText({ text: "x" });
    const container = figure.renderObject;
    entity.destroy();
    scene._flushDestroyQueue();
    expect(group.destroyed).toBe(true);
    expect(inner.destroyed).toBe(true);
    expect(text.destroyed).toBe(true);
    expect(inner._object.destroyed).toBe(true);
    expect(container.destroyed).toBe(true);
  });

  it("clear() empties the container and keeps it usable", () => {
    const { entity } = setup();
    const figure = entity.add(new ContainerComponent());
    const old = figure.addDrawing();
    figure.clear();
    expect(old.destroyed).toBe(true);
    expect(figure.parts).toEqual([]);
    figure.addDrawing();
    expect(figure.renderObject.children).toHaveLength(1);
  });

  it("fades, hides and sorts as one visual", () => {
    const { entity } = setup();
    const figure = entity.add(
      new ContainerComponent({ alpha: 0.5, zIndex: 2, pivot: { x: 4, y: 6 } }),
    );
    figure.addDrawing();
    expect(figure.renderObject.alpha).toBe(0.5);
    expect(figure.renderObject.zIndex).toBe(2);
    expect(figure.pivot).toEqual({ x: 4, y: 6 });
    figure.visible = false;
    expect(figure.renderObject.visible).toBe(false);
  });

  it("calls a part's pointer handler and records its throw against the entity", () => {
    const ctx = setup();
    const part = ctx.entity.add(new ContainerComponent()).addDrawing();
    const fn = vi.fn();
    const off = part.onPointer("tap", fn);
    expect(part._object.eventMode).toBe("static");
    part._object.emit("pointertap", {} as never);
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    part._object.emit("pointertap", {} as never);
    expect(fn).toHaveBeenCalledTimes(1);

    part.onPointer("down", () => {
      throw new Error("boom");
    });
    expect(() => part._object.emit("pointerdown", {} as never)).toThrow("boom");
    const errors = ctx.context.resolve(ErrorBoundaryKey).getCallbackErrors();
    expect(errors.at(-1)).toMatchObject({ entity: "figure" });
  });
});
