import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

const { mocks } = vi.hoisted(() => {
  class MockContainer {
    children: MockContainer[] = [];
    position = {
      x: 0,
      y: 0,
      set(ax: number, ay: number) {
        this.x = ax;
        this.y = ay;
      },
    };
    scale = { x: 1, y: 1 };
    pivot = {
      x: 0,
      y: 0,
      set(ax: number, ay: number = ax) {
        this.x = ax;
        this.y = ay;
      },
    };
    rotation = 0;
    visible = true;
    alpha = 1;
    parent: MockContainer | null = null;
    sortableChildren = false;
    zIndex = 0;
    label = "";
    destroyed = false;
    eventMode = "auto";
    cursor = "default";
    mask: MockContainer | null = null;
    private _listeners = new Map<string, Set<(...args: unknown[]) => void>>();

    addChild(child: MockContainer): MockContainer {
      this.children.push(child);
      child.parent = this;
      return child;
    }

    addChildAt(child: MockContainer, index: number): MockContainer {
      this.children.splice(index, 0, child);
      child.parent = this;
      return child;
    }

    removeChild(child: MockContainer): MockContainer {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parent = null;
      }
      return child;
    }

    removeFromParent(): void {
      this.parent?.removeChild(this);
    }

    sortChildren(): void {
      this.children.sort((a, b) => a.zIndex - b.zIndex);
    }

    on(event: string, fn: (...args: unknown[]) => void): this {
      if (!this._listeners.has(event)) this._listeners.set(event, new Set());
      this._listeners.get(event)!.add(fn);
      return this;
    }

    destroy(): void {
      this.destroyed = true;
      this.removeFromParent();
    }
  }

  class MockGraphics extends MockContainer {
    clear(): MockGraphics {
      return this;
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    rect(...args: unknown[]): MockGraphics {
      return this;
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    roundRect(...args: unknown[]): MockGraphics {
      return this;
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    fill(...args: unknown[]): MockGraphics {
      return this;
    }
  }

  class MockText extends MockContainer {
    text: string;
    style: Record<string, unknown>;
    width: number;
    height: number;
    anchor = {
      x: 0,
      y: 0,
      set(ax: number, ay: number) {
        this.x = ax;
        this.y = ay;
      },
    };

    constructor(opts?: { text?: string; style?: Record<string, unknown> }) {
      super();
      this.text = opts?.text ?? "";
      this.style = opts?.style ?? {};
      this.width = 50;
      this.height = 14;
    }
  }

  class MockRectangle {
    constructor(
      public x = 0,
      public y = 0,
      public width = 0,
      public height = 0,
    ) {}
  }

  return { mocks: { MockContainer, MockGraphics, MockText, MockRectangle } };
});

vi.mock("pixi.js", () => ({
  Container: mocks.MockContainer,
  Graphics: mocks.MockGraphics,
  Text: mocks.MockText,
  Rectangle: mocks.MockRectangle,
}));

import Yoga from "yoga-layout";
import { setYoga } from "./yoga-helpers.js";
import { UISurface } from "./UISurface.js";
import { EventBusKey, Transform, Vec2 } from "@yagejs/core";
import { SceneRenderTreeKey } from "@yagejs/renderer";
import { UIFocusRelayoutSystem, UILayoutSystem } from "./UILayoutSystem.js";
import { Anchor } from "./types.js";
import type { UISurfaceOptions } from "./types.js";
import { createUITestContext, spawnEntityInScene } from "./test-helpers.js";

beforeAll(() => {
  setYoga(Yoga);
});

/**
 * Where a surface's root panel sits in its layer: the position of the box it
 * hangs in plus its own position inside that box.
 */
function placedAt(surface: UISurface): { x: number; y: number } {
  const box = surface._box.displayObject.position;
  const root = surface.root.displayObject.position;
  return { x: box.x + root.x, y: box.y + root.y };
}

describe("UILayoutSystem", () => {
  let system: UILayoutSystem;

  beforeEach(() => {
    vi.clearAllMocks();
    system = new UILayoutSystem();
  });

  function setup() {
    const ctx = createUITestContext();
    system._setContext(ctx.context);
    system.onRegister!(ctx.context);
    return ctx;
  }

  describe("when a font face loads", () => {
    it("re-measures a surface's text even while its entity is dormant", () => {
      const { scene, context } = setup();
      const entity = spawnEntityInScene(scene);
      entity.setActive(false);
      const surface = entity.add(new UISurface({ anchor: Anchor.TopLeft }));
      const label = surface.text("Ready", { fontFamily: "Inter" });
      entity.setActive(true);
      system.update(16);
      expect(label.yogaNode.getComputedWidth()).toBe(50);

      entity.setActive(false);
      // The loaded face is wider than the fallback the layout measured.
      (label.displayObject as unknown as { width: number }).width = 90;
      context
        .resolve(EventBusKey)
        .emit("fonts:loaded", { families: ["inter"] });
      expect(label.yogaNode.isDirty()).toBe(true);

      entity.setActive(true);
      system.update(16);
      expect(label.yogaNode.getComputedWidth()).toBe(90);
    });

    it("reaches each surface once with both layout systems registered", () => {
      const ctx = setup();
      const relayout = new UIFocusRelayoutSystem();
      relayout._setContext(ctx.context);
      relayout.onRegister!(ctx.context);
      const entity = spawnEntityInScene(ctx.scene);
      const surface = entity.add(new UISurface({ anchor: Anchor.TopLeft }));
      const label = surface.text("Ready", { fontFamily: "Inter" });
      const fontsLoaded = vi.spyOn(label, "_fontsLoaded");

      ctx.context
        .resolve(EventBusKey)
        .emit("fonts:loaded", { families: ["inter"] });
      expect(fontsLoaded).toHaveBeenCalledTimes(1);
    });

    it("stops reaching a surface once it is removed", () => {
      const { scene, context } = setup();
      const entity = spawnEntityInScene(scene);
      const surface = entity.add(new UISurface({ anchor: Anchor.TopLeft }));
      const label = surface.text("Ready", { fontFamily: "Inter" });
      const fontsLoaded = vi.spyOn(label, "_fontsLoaded");
      entity.remove(UISurface);
      context
        .resolve(EventBusKey)
        .emit("fonts:loaded", { families: ["inter"] });
      expect(fontsLoaded).not.toHaveBeenCalled();
    });
  });

  describe("the viewport as the root's box (800 x 600 here)", () => {
    it("resolves the root panel's percentage size against the viewport", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const surface = entity.add(
        new UISurface({ anchor: Anchor.BottomCenter, width: "100%" }),
      );
      surface.button("A", { width: 100, height: 30 });

      system.update(16);

      expect(surface.root.yogaNode.getComputedWidth()).toBe(800);
      expect(placedAt(surface)).toEqual({ x: 0, y: 570 });
    });

    it("places an absolute root panel against the viewport", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const surface = entity.add(
        new UISurface({
          position: "absolute",
          top: 10,
          right: 10,
          width: 50,
          height: 20,
        }),
      );

      system.update(16);

      expect(placedAt(surface)).toEqual({ x: 740, y: 10 });
    });

    it("applies the root panel's margin inside the viewport", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const surface = entity.add(
        new UISurface({
          anchor: Anchor.TopRight,
          margin: { top: 8, right: 12 },
          width: 100,
          height: 30,
        }),
      );

      system.update(16);

      expect(placedAt(surface)).toEqual({ x: 688, y: 8 });
    });
  });

  describe("anchor resolution", () => {
    it("positions panel at TopLeft (0,0)", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const panel = entity.add(new UISurface({ anchor: Anchor.TopLeft }));
      panel.button("A", { width: 100, height: 30 });

      system.update(16);

      expect(placedAt(panel).x).toBe(0);
      expect(placedAt(panel).y).toBe(0);
    });

    it("positions panel at Center", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const panel = entity.add(new UISurface({ anchor: Anchor.Center }));
      panel.button("A", { width: 100, height: 30 });

      system.update(16);

      // Panel size = 100x30, virtual = 800x600
      // x = (800 - 100) / 2 = 350
      // y = (600 - 30) / 2 = 285
      expect(placedAt(panel).x).toBe(350);
      expect(placedAt(panel).y).toBe(285);
    });

    it("positions panel at BottomRight", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const panel = entity.add(new UISurface({ anchor: Anchor.BottomRight }));
      panel.button("A", { width: 100, height: 30 });

      system.update(16);

      expect(placedAt(panel).x).toBe(700); // 800 - 100
      expect(placedAt(panel).y).toBe(570); // 600 - 30
    });

    it("positions panel at TopCenter", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const panel = entity.add(new UISurface({ anchor: Anchor.TopCenter }));
      panel.button("A", { width: 100, height: 30 });

      system.update(16);

      expect(placedAt(panel).x).toBe(350);
      expect(placedAt(panel).y).toBe(0);
    });

    it("positions panel at BottomCenter", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const panel = entity.add(new UISurface({ anchor: Anchor.BottomCenter }));
      panel.button("A", { width: 100, height: 30 });

      system.update(16);

      expect(placedAt(panel).x).toBe(350);
      expect(placedAt(panel).y).toBe(570);
    });

    it("positions panel at CenterLeft", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const panel = entity.add(new UISurface({ anchor: Anchor.CenterLeft }));
      panel.button("A", { width: 100, height: 30 });

      system.update(16);

      expect(placedAt(panel).x).toBe(0);
      expect(placedAt(panel).y).toBe(285);
    });

    it("positions panel at CenterRight", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const panel = entity.add(new UISurface({ anchor: Anchor.CenterRight }));
      panel.button("A", { width: 100, height: 30 });

      system.update(16);

      expect(placedAt(panel).x).toBe(700);
      expect(placedAt(panel).y).toBe(285);
    });

    it("positions panel at TopRight", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const panel = entity.add(new UISurface({ anchor: Anchor.TopRight }));
      panel.button("A", { width: 100, height: 30 });

      system.update(16);

      expect(placedAt(panel).x).toBe(700);
      expect(placedAt(panel).y).toBe(0);
    });

    it("positions panel at BottomLeft", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      const panel = entity.add(new UISurface({ anchor: Anchor.BottomLeft }));
      panel.button("A", { width: 100, height: 30 });

      system.update(16);

      expect(placedAt(panel).x).toBe(0);
      expect(placedAt(panel).y).toBe(570);
    });
  });

  it("applies offset to anchor position", () => {
    const { scene } = setup();
    const entity = spawnEntityInScene(scene);
    const panel = entity.add(
      new UISurface({ anchor: Anchor.TopLeft, offset: { x: 10, y: 20 } }),
    );
    panel.button("A", { width: 100, height: 30 });

    system.update(16);

    expect(placedAt(panel).x).toBe(10);
    expect(placedAt(panel).y).toBe(20);
  });

  it("uses offset as position when no anchor specified", () => {
    const { scene } = setup();
    const entity = spawnEntityInScene(scene);
    const panel = entity.add(new UISurface({ offset: { x: 50, y: 100 } }));
    panel.button("A", { width: 100, height: 30 });

    system.update(16);

    expect(placedAt(panel).x).toBe(50);
    expect(placedAt(panel).y).toBe(100);
  });

  it("skips disabled panels", () => {
    const { scene } = setup();
    const entity = spawnEntityInScene(scene);
    const panel = entity.add(new UISurface({ anchor: Anchor.Center }));
    panel.button("A", { width: 100, height: 30 });
    panel.enabled = false;

    system.update(16);

    // Position should remain at default (0, 0)
    expect(placedAt(panel).x).toBe(0);
    expect(placedAt(panel).y).toBe(0);
  });

  it("skips hidden panels", () => {
    const { scene } = setup();
    const entity = spawnEntityInScene(scene);
    const panel = entity.add(
      new UISurface({ anchor: Anchor.Center, visible: false }),
    );
    panel.button("A", { width: 100, height: 30 });

    system.update(16);

    expect(placedAt(panel).x).toBe(0);
    expect(placedAt(panel).y).toBe(0);
  });

  it("handles multiple panels", () => {
    const { scene } = setup();
    const e1 = spawnEntityInScene(scene, "e1");
    const p1 = e1.add(new UISurface({ anchor: Anchor.TopLeft }));
    p1.button("A", { width: 100, height: 30 });

    const e2 = spawnEntityInScene(scene, "e2");
    const p2 = e2.add(new UISurface({ anchor: Anchor.BottomRight }));
    p2.button("B", { width: 80, height: 25 });

    system.update(16);

    expect(placedAt(p1).x).toBe(0);
    expect(placedAt(p1).y).toBe(0);
    expect(placedAt(p2).x).toBe(720); // 800 - 80
    expect(placedAt(p2).y).toBe(575); // 600 - 25
  });

  describe("the pass after focus", () => {
    function relayout(ctx: ReturnType<typeof setup>): UIFocusRelayoutSystem {
      const pass = new UIFocusRelayoutSystem();
      pass._setContext(ctx.context);
      pass.onRegister!(ctx.context);
      return pass;
    }

    it("places a dialog a callback showed after the frame's layout", () => {
      const ctx = setup();
      const surface = spawnEntityInScene(ctx.scene).add(
        new UISurface({ anchor: Anchor.TopLeft, direction: "column" }),
      );
      surface.button("Open", { width: 100, height: 30 });
      const dialog = surface.panel({ direction: "column", padding: 10 });
      const confirm = dialog.button("Yes", { width: 80, height: 20 });
      dialog.visible = false;
      system.update(16);

      dialog.visible = true;
      expect(confirm.displayObject.position.x).toBe(0);
      relayout(ctx).update(16);

      expect(dialog.displayObject.position.y).toBe(30);
      expect(confirm.displayObject.position.x).toBe(10);
    });

    it("leaves a surface nothing changed alone", () => {
      const ctx = setup();
      const surface = spawnEntityInScene(ctx.scene).add(
        new UISurface({ anchor: Anchor.TopLeft }),
      );
      surface.button("A", { width: 100, height: 30 });
      system.update(16);
      const applyLayout = vi.spyOn(surface.root, "applyLayout");

      relayout(ctx).update(16);

      expect(applyLayout).not.toHaveBeenCalled();
    });
  });

  describe("root transform", () => {
    const roots: {
      name: string;
      options: UISurfaceOptions;
      at?: Vec2;
      relayout?: boolean;
      pivot: { x: number; y: number };
      position: { x: number; y: number };
    }[] = [
      {
        // The corner stays at (350, 285); the pivot is the panel's centre.
        name: "an anchored root",
        options: { anchor: Anchor.Center, transformOrigin: 0.5 },
        pivot: { x: 50, y: 15 },
        position: { x: 400, y: 300 },
      },
      {
        name: "a transform-positioned root",
        options: {
          positioning: "transform",
          anchor: Anchor.Center,
          transformOrigin: 0.5,
        },
        at: new Vec2(500, 300),
        pivot: { x: 50, y: 15 },
        position: { x: 500, y: 300 },
      },
      {
        name: "a transform-positioned root with no anchor",
        options: { positioning: "transform", transformOrigin: 0.5 },
        at: new Vec2(500, 300),
        pivot: { x: 50, y: 15 },
        position: { x: 550, y: 315 },
      },
      {
        name: "a root in the pass after focus",
        options: { offset: { x: 10, y: 20 }, transformOrigin: 1 },
        relayout: true,
        pivot: { x: 100, y: 30 },
        position: { x: 110, y: 50 },
      },
    ];

    it.each(roots)(
      "places $name about its transform origin",
      ({ options, at, relayout, pivot, position }) => {
        const ctx = setup();
        let pass = system;
        if (relayout) {
          pass = new UIFocusRelayoutSystem();
          pass._setContext(ctx.context);
          pass.onRegister!(ctx.context);
        }
        const entity = spawnEntityInScene(ctx.scene);
        if (at) entity.add(new Transform({ position: at }));
        const panel = entity.add(new UISurface(options));
        panel.button("A", { width: 100, height: 30 });

        pass.update(16);

        expect(panel.root.displayObject.pivot).toMatchObject(pivot);
        expect(placedAt(panel)).toMatchObject(position);
      },
    );
  });

  describe("transform positioning", () => {
    it("anchors panel's center at the entity Transform (Anchor.Center)", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      entity.add(new Transform({ position: new Vec2(500, 300) }));
      const panel = entity.add(
        new UISurface({ positioning: "transform", anchor: Anchor.Center }),
      );
      panel.button("A", { width: 100, height: 30 });

      system.update(16);

      // Panel 100×30, center pivot → top-left = (500 - 50, 300 - 15) = (450, 285)
      expect(placedAt(panel).x).toBe(450);
      expect(placedAt(panel).y).toBe(285);
    });

    it("anchors panel's bottom-center at the Transform (health-bar primitive)", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      entity.add(new Transform({ position: new Vec2(200, 150) }));
      const panel = entity.add(
        new UISurface({
          positioning: "transform",
          anchor: Anchor.BottomCenter,
        }),
      );
      panel.button("A", { width: 60, height: 8 });

      system.update(16);

      // Panel 60×8, bottom-center pivot → top-left = (200 - 30, 150 - 8) = (170, 142)
      expect(placedAt(panel).x).toBe(170);
      expect(placedAt(panel).y).toBe(142);
    });

    it("adds offset on top of the Transform-anchored position", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      entity.add(new Transform({ position: new Vec2(100, 100) }));
      const panel = entity.add(
        new UISurface({
          positioning: "transform",
          anchor: Anchor.BottomCenter,
          offset: { x: 0, y: -8 },
        }),
      );
      panel.button("A", { width: 40, height: 6 });

      system.update(16);

      // (100 - 20, 100 - 6) + (0, -8) = (80, 86)
      expect(placedAt(panel).x).toBe(80);
      expect(placedAt(panel).y).toBe(86);
    });

    it("uses offset alone when no anchor is specified", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);
      entity.add(new Transform({ position: new Vec2(50, 75) }));
      const panel = entity.add(
        new UISurface({ positioning: "transform", offset: { x: 5, y: 5 } }),
      );
      panel.button("A", { width: 30, height: 10 });

      system.update(16);

      expect(placedAt(panel).x).toBe(55);
      expect(placedAt(panel).y).toBe(80);
    });

    it("follows parent Transform via Entity.addChild composition", () => {
      const { scene } = setup();
      const parent = spawnEntityInScene(scene, "parent");
      parent.add(new Transform({ position: new Vec2(400, 200) }));
      const child = spawnEntityInScene(scene, "child-raw");
      // Transform before addChild so `addChild` can _markDirty it.
      child.add(new Transform({ position: new Vec2(0, -24) }));
      parent.addChild("ui", child);
      const panel = child.add(
        new UISurface({
          positioning: "transform",
          anchor: Anchor.BottomCenter,
        }),
      );
      panel.button("A", { width: 40, height: 6 });

      system.update(16);

      // parent world = (400, 200); child world = (400, 176)
      // bottom-center pivot → (400 - 20, 176 - 6) = (380, 170)
      expect(placedAt(panel).x).toBe(380);
      expect(placedAt(panel).y).toBe(170);
    });

    it("throws at add time when positioning: 'transform' and no Transform", () => {
      const { scene } = setup();
      const entity = spawnEntityInScene(scene);

      expect(() =>
        entity.add(
          new UISurface({ positioning: "transform", anchor: Anchor.Center }),
        ),
      ).toThrow(/requires a Transform/);
    });

    it("positioning: 'anchor' on a world-space layer still resolves against the viewport (explicit opt-out)", () => {
      const { scene } = setup();
      const tree = scene.tryResolveScoped(SceneRenderTreeKey)!;
      tree.ensureLayer({ name: "world-ui", order: 500 });
      const entity = spawnEntityInScene(scene);
      const panel = entity.add(
        new UISurface({ layer: "world-ui", anchor: Anchor.Center }),
      );
      panel.button("A", { width: 100, height: 30 });

      system.update(16);

      // Default positioning is "anchor" — viewport math applies
      // regardless of the layer's `space`.
      expect(placedAt(panel).x).toBe(350);
      expect(placedAt(panel).y).toBe(285);
    });
  });
});
