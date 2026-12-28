import { createMockEntity } from "@yagejs/core";
import {
  ContainerComponent,
  GraphicsComponent,
  RendererKey,
  RendererPlugin,
  SceneRenderTreeKey,
  SceneRenderTreeProviderImpl,
  TextPart,
} from "@yagejs/renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CoachController, type CoachStep } from "../index.js";
import { CoachView, type CoachViewOptions } from "./CoachView.js";

// Real renderer parts and layers. Only the canvas font measurement needs a browser.
function setup(options: CoachViewOptions = {}) {
  const { entity, scene, context } = createMockEntity();
  const tree = new SceneRenderTreeProviderImpl(
    new ContainerComponent().renderObject,
  ).createForScene(scene);
  scene.registerScoped(SceneRenderTreeKey, tree);
  const viewport = { x: 0, y: 0, width: 390, height: 844 };
  const renderer = new RendererPlugin(viewport);
  vi.spyOn(renderer, "visibleVirtualRect", "get").mockReturnValue(viewport);
  context.register(RendererKey, renderer);
  vi.spyOn(TextPart.prototype, "localBounds", "get").mockReturnValue({
    x: 0,
    y: 0,
    width: 100,
    height: 20,
  });
  const presenter = new CoachView(options);
  const controller = entity.add(
    new CoachController({ input: null, presenter }),
  );
  const overlay = scene.findEntity("coach-overlay");
  if (!overlay) throw new Error("Missing coach overlay");
  return { controller, presenter, overlay, viewport, tree };
}

const step: CoachStep = {
  id: "drag",
  text: { text: "Drag", touch: "Two fingers" },
  target: () => ({ x: 150, y: 400, width: 90, height: 50 }),
  gesture: () => ({
    kind: "drag",
    from: { x: 195, y: 425 },
    to: { x: 195, y: 700 },
  }),
  cardNear: () => ({ x: 150, y: 400, width: 90, height: 50 }),
  avoid: () => [{ x: 20, y: 470, width: 350, height: 80 }],
  blocking: true,
};

afterEach(() => vi.restoreAllMocks());

describe("CoachView", () => {
  it("draws above inventory and below virtual controls by default", () => {
    const { tree } = setup();
    const inventory = tree.ensureLayer({
      name: "inventory-overlay",
      order: 1070,
      space: "screen",
    });
    const controls = tree.ensureLayer({
      name: "virtual-controls",
      order: 1080,
      space: "screen",
    });
    const coach = tree.get("coach");
    expect(coach.order).toBeGreaterThan(inventory.order);
    expect(coach.order).toBeLessThan(controls.order);
  });

  it("keeps a safe card clear of the gesture, respects viewport changes, and cleans up", () => {
    const { controller, presenter, tree, overlay, viewport } = setup({
      insets: () => ({ top: 20, left: 16, bottom: 0, right: 0 }),
    });
    expect(tree.get("coach").space).toBe("screen");
    controller.session.show(step);
    const card = presenter.cardRect;
    if (!card) throw new Error("Missing card");
    expect(card.y + card.height).toBeLessThan(400);
    expect(card.x).toBeGreaterThanOrEqual(28);
    viewport.x = 40;
    viewport.width = 260;
    viewport.height = 200;
    controller.update(0.1);
    expect(presenter.cardRect).toMatchObject({ x: 68, width: 220 });
    controller.session.hide();
    expect(overlay.get(ContainerComponent).visible).toBe(false);
    expect(presenter.cardRect).toBeNull();
    controller.enabled = false;
    expect(overlay.isDestroyed).toBe(true);
    controller.enabled = true;
    controller.session.show(step);
    expect(presenter.cardRect).not.toBeNull();
  });

  it("supports custom drawing, static gestures, measured headers and cached labels", () => {
    const drawHand = vi.fn();
    const drawCard = vi.fn(() => true);
    const { controller, presenter } = setup({
      drawHand,
      drawCard,
      reducedMotion: () => true,
      theme: { headerHeight: 16, padding: 10, maxWidth: 260, handScale: 1.5 },
    });
    controller.session.show(step);
    const card = presenter.cardRect;
    expect(card).toMatchObject({ width: 260, height: 56 });
    controller.session.nudge();
    controller.update(0.1);
    expect(presenter.cardRect).toEqual(card);
    expect(drawCard).toHaveBeenCalledOnce();
    expect(drawHand).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ at: { x: 195, y: 425 }, reducedMotion: true }),
    );
    controller.session.setInputKind("touch");
    controller.update(0);
    expect(drawCard).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ lines: ["Drag", "Two fingers"] }),
    );
    expect(presenter.cardRect?.height).toBe(82);
  });

  it("leaves an edge target open even with a transparent dim and removes the blocker on escape", () => {
    const { controller, overlay } = setup();
    controller.session.show({
      ...step,
      dim: 0,
      target: () => ({ x: -10, y: 30, width: 50, height: 40 }),
      escape: { releaseAfter: 1 },
    });
    const blocker = overlay.get(GraphicsComponent);
    expect(blocker.visible).toBe(true);
    expect(blocker.renderObject.containsPoint({ x: 0, y: 40 })).toBe(false);
    expect(blocker.renderObject.containsPoint({ x: 100, y: 40 })).toBe(true);
    for (const x of [0, 47, 48, 49])
      for (const y of [21, 22, 23, 77, 78]) {
        expect(blocker.renderObject.containsPoint({ x, y })).toBe(
          controller.session.blocksAt(x, y),
        );
      }
    controller.update(1);
    expect(blocker.visible).toBe(false);
    expect(overlay.get(ContainerComponent).visible).toBe(true);
  });

  it("rejects invalid theme values at construction", () => {
    expect(() => new CoachView({ theme: { fontSize: NaN } })).toThrow(
      /fontSize/,
    );
    expect(() => new CoachView({ theme: { dimAlpha: 1.1 } })).toThrow(
      /dimAlpha/,
    );
    expect(
      () => new CoachView({ theme: { maxWidth: 24, padding: 12 } }),
    ).toThrow(/maxWidth/);
  });
});
