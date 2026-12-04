import { describe, it, expect, vi, beforeEach } from "vitest";

const { MockContainer } = vi.hoisted(() => {
  class MockContainer {
    children: MockContainer[] = [];
    position = { x: 0, y: 0 };
    scale = { x: 1, y: 1 };
    rotation = 0;
    visible = true;
    alpha = 1;
    parent: MockContainer | null = null;
    sortableChildren = false;
    isRenderGroup = false;
    zIndex = 0;
    label = "";
    eventMode = "passive";

    addChild(child: MockContainer): MockContainer {
      // As Pixi does, adding a child takes it from its previous parent.
      child.parent?.removeChild(child);
      this.children.push(child);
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

    sortChildren(): void {
      this.children.sort((a, b) => a.zIndex - b.zIndex);
    }
  }
  return { MockContainer };
});

vi.mock("pixi.js", () => ({
  Container: MockContainer,
}));

import { RenderLayer, RenderLayerManager } from "./RenderLayer.js";

describe("RenderLayer", () => {
  it("stores name, order, and container", () => {
    const container = { name: "test" } as never;
    const layer = new RenderLayer("bg", 5, container);
    expect(layer.name).toBe("bg");
    expect(layer.order).toBe(5);
    expect(layer.container).toBe(container);
  });

  it("flips sortableChildren when constructed with a sort fn", () => {
    const container = new MockContainer();
    const layer = new RenderLayer(
      "chars",
      0,
      container as never,
      "world",
      undefined,
      (item) => item.y,
    );
    expect(layer.sort).toBeDefined();
    expect(container.sortableChildren).toBe(true);
  });

  describe("setSort", () => {
    it("sets the sort fn and flips sortableChildren on", () => {
      const container = new MockContainer();
      const layer = new RenderLayer("chars", 0, container as never);
      expect(container.sortableChildren).toBe(false);

      const sort = (item: { y: number }) => item.y;
      layer.setSort(sort);

      expect(layer.sort).toBe(sort);
      expect(container.sortableChildren).toBe(true);
    });

    it("clears the sort fn and flips sortableChildren off", () => {
      const container = new MockContainer();
      const layer = new RenderLayer(
        "chars",
        0,
        container as never,
        "world",
        undefined,
        (item) => item.y,
      );
      expect(container.sortableChildren).toBe(true);

      layer.setSort(undefined);

      expect(layer.sort).toBeUndefined();
      expect(container.sortableChildren).toBe(false);
    });
  });
});

describe("RenderLayerManager", () => {
  let root: InstanceType<typeof MockContainer>;
  let manager: RenderLayerManager;

  beforeEach(() => {
    root = new MockContainer();
    manager = new RenderLayerManager(root as never);
  });

  it("creates a default layer at order 0", () => {
    const def = manager.defaultLayer;
    expect(def.name).toBe("default");
    expect(def.order).toBe(0);
  });

  it("applies defaultLayerOptions to the auto-created default layer", () => {
    const sort = (c: { position: { y: number } }) => c.position.y;
    const mgr = new RenderLayerManager(root as never, undefined, undefined, {
      sort: sort as never,
      isRenderGroup: true,
    });
    const def = mgr.defaultLayer;
    expect(def.sort).toBe(sort);
    expect(
      (def.container as unknown as InstanceType<typeof MockContainer>)
        .sortableChildren,
    ).toBe(true);
    expect(
      (def.container as unknown as InstanceType<typeof MockContainer>)
        .isRenderGroup,
    ).toBe(true);
  });

  it("default layer can be opted into a sort at runtime via setSort", () => {
    const def = manager.defaultLayer;
    expect(def.sort).toBeUndefined();
    const sort = (item: { y: number }) => item.y;
    def.setSort(sort);
    expect(def.sort).toBe(sort);
    expect(
      (def.container as unknown as InstanceType<typeof MockContainer>)
        .sortableChildren,
    ).toBe(true);
  });

  it("holds the world and UI group containers under the root", () => {
    expect(root.children).toEqual([manager.worldGroup, manager.uiGroup]);
  });

  it("puts the default layer in the world group", () => {
    expect(manager.worldGroup.children).toEqual([
      manager.defaultLayer.container,
    ]);
    expect(manager.defaultLayer.group).toBe("world");
  });

  it("creates named layers", () => {
    const ui = manager.create("ui", 100, { space: "screen" });
    expect(ui.name).toBe("ui");
    expect(ui.order).toBe(100);
    expect(manager.uiGroup.children).toContain(ui.container);
  });

  it("get() returns existing layer", () => {
    const ui = manager.create("ui", 100);
    expect(manager.get("ui")).toBe(ui);
  });

  it("get() throws for missing layer", () => {
    expect(() => manager.get("nope")).toThrow('RenderLayer "nope" not found.');
  });

  it("tryGet() returns undefined for missing layer", () => {
    expect(manager.tryGet("nope")).toBeUndefined();
  });

  it("tryGet() returns existing layer", () => {
    const bg = manager.create("bg", -10);
    expect(manager.tryGet("bg")).toBe(bg);
  });

  it("throws on duplicate name", () => {
    manager.create("fg", 10);
    expect(() => manager.create("fg", 20)).toThrow(
      'RenderLayer "fg" already exists.',
    );
  });

  it("getAll() returns layers sorted by order", () => {
    const fg = manager.create("fg", 10);
    const bg = manager.create("bg", -10);
    const all = manager.getAll();
    expect(all[0]).toBe(bg);
    expect(all[1]).toBe(manager.defaultLayer);
    expect(all[2]).toBe(fg);
  });

  it("createFromDef materializes a declarative LayerDef", () => {
    const layer = manager.createFromDef({
      name: "hud",
      order: 100,
    });
    expect(layer.name).toBe("hud");
    expect(layer.order).toBe(100);
  });

  it("createFromDef with `sort` flips sortableChildren on the container", () => {
    const layer = manager.createFromDef({
      name: "characters",
      order: 0,
      sort: (item) => item.y,
    });
    expect(layer.container.sortableChildren).toBe(true);
    expect(layer.sort).toBeDefined();
  });

  it("layers propagate order to container zIndex", () => {
    manager.create("fg", 10);
    manager.create("bg", -5);
    const bgLayer = manager.get("bg");
    const defLayer = manager.defaultLayer;
    const fgLayer = manager.get("fg");
    expect(
      (bgLayer.container as unknown as InstanceType<typeof MockContainer>)
        .zIndex,
    ).toBe(-5);
    expect(
      (defLayer.container as unknown as InstanceType<typeof MockContainer>)
        .zIndex,
    ).toBe(0);
    expect(
      (fgLayer.container as unknown as InstanceType<typeof MockContainer>)
        .zIndex,
    ).toBe(10);
  });

  it("applies default eventMode to created layers", () => {
    const mgr = new RenderLayerManager(root as never, "passive");
    const layer = mgr.create("fg", 10);
    expect(
      (layer.container as unknown as InstanceType<typeof MockContainer>)
        .eventMode,
    ).toBe("passive");
  });

  it("per-layer eventMode overrides default", () => {
    const mgr = new RenderLayerManager(root as never, "passive");
    const layer = mgr.create("ui", 100, { eventMode: "static" as never });
    expect(
      (layer.container as unknown as InstanceType<typeof MockContainer>)
        .eventMode,
    ).toBe("static");
  });

  describe("isRenderGroup", () => {
    it("defaults to false on a freshly created layer", () => {
      const layer = manager.create("plain", 10);
      expect(
        (layer.container as unknown as InstanceType<typeof MockContainer>)
          .isRenderGroup,
      ).toBe(false);
    });

    it("promotes the container when create() opts in", () => {
      const layer = manager.create("isolated", 10, { isRenderGroup: true });
      expect(
        (layer.container as unknown as InstanceType<typeof MockContainer>)
          .isRenderGroup,
      ).toBe(true);
    });

    it("createFromDef forwards isRenderGroup from the LayerDef", () => {
      const layer = manager.createFromDef({
        name: "canopy",
        order: 200,
        isRenderGroup: true,
      });
      expect(
        (layer.container as unknown as InstanceType<typeof MockContainer>)
          .isRenderGroup,
      ).toBe(true);
    });

    it("LayerDef.isRenderGroup overrides the runtime opts default", () => {
      // Opts say `false`; the def's explicit `true` wins because plugin-side
      // overrides shouldn't downgrade a scene's authoritative declaration.
      const layer = manager.createFromDef(
        { name: "filtered", order: 10, isRenderGroup: true },
        { isRenderGroup: false },
      );
      expect(
        (layer.container as unknown as InstanceType<typeof MockContainer>)
          .isRenderGroup,
      ).toBe(true);
    });
  });
});

describe("RenderLayerManager groups", () => {
  type Mock = InstanceType<typeof MockContainer>;

  function setup() {
    const root = new MockContainer();
    root.label = "scene:test";
    const canvasRoot = new MockContainer();
    const manager = new RenderLayerManager(
      root as never,
      undefined,
      undefined,
      undefined,
      canvasRoot as never,
    );
    return { root, manager };
  }

  function names(group: unknown): string[] {
    return (group as Mock).children.map((child) => child.label);
  }

  /** The on-screen layers in the order the renderer draws them. */
  function drawOrder(root: Mock): string[] {
    return root.children.flatMap((group) =>
      group.children.map((child) => child.label),
    );
  }

  it("leaves a screen HUD above the world in the UI group", () => {
    const { manager } = setup();
    manager.createDeclared([
      { name: "world", order: 10 },
      { name: "hud", order: 100, space: "screen" },
    ]);
    expect(names(manager.worldGroup)).toEqual(["default", "world"]);
    expect(names(manager.uiGroup)).toEqual(["hud"]);
    expect(manager.get("hud").group).toBe("ui");
    expect(manager.get("world").group).toBe("world");
  });

  it("puts a screen backdrop below the world into the world group without a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { manager } = setup();
      manager.createDeclared([
        { name: "backdrop", order: -100, space: "screen" },
        { name: "world", order: 10 },
      ]);
      expect(names(manager.worldGroup)).toEqual([
        "backdrop",
        "default",
        "world",
      ]);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("makes a screen layer with group world part of the world, below a HUD above it", () => {
    const { manager } = setup();
    manager.createDeclared([
      { name: "lighting", order: 900, space: "screen", group: "world" },
      { name: "hud", order: 1000, space: "screen" },
    ]);
    expect(manager.get("lighting").group).toBe("world");
    expect(manager.get("hud").group).toBe("ui");
  });

  it("keeps a world-space layer with group ui out of the world group", () => {
    const { manager } = setup();
    manager.createDeclared([
      { name: "world", order: 10 },
      { name: "damage", order: 50, group: "ui" },
    ]);
    expect(manager.get("damage").group).toBe("ui");
    expect(manager.get("damage").space).toBe("world");
    expect(names(manager.uiGroup)).toEqual(["damage"]);
  });

  it("moves a HUD into the world group when a world layer is created above it, warning once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { manager } = setup();
      manager.createDeclared([{ name: "hud", order: 100, space: "screen" }]);
      expect(manager.get("hud").group).toBe("ui");

      manager.create("sky", 200);
      manager.create("clouds", 300);

      expect(manager.get("hud").group).toBe("world");
      expect(names(manager.worldGroup)).toEqual([
        "default",
        "hud",
        "sky",
        "clouds",
      ]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toMatch(
        /RenderLayer "hud" \(order 100, space "screen"\) draws between world layers "default" \(order 0\) and "sky" \(order 200\)/,
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("warns once for a declared screen layer between world layers", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { manager } = setup();
      manager.createDeclared([
        { name: "hud", order: 100, space: "screen" },
        { name: "sky", order: 200 },
        { name: "clouds", order: 300 },
      ]);
      expect(manager.get("hud").group).toBe("world");
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toMatch(/RenderLayer "hud"/);
    } finally {
      warn.mockRestore();
    }
  });

  it("does not warn for a screen layer with group world between world layers", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { manager } = setup();
      manager.createDeclared([
        { name: "fog", order: 50, space: "screen", group: "world" },
        { name: "sky", order: 200 },
      ]);
      expect(manager.get("fog").group).toBe("world");
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("throws when a ui layer is declared at or below a world layer, naming both", () => {
    const { manager } = setup();
    expect(() =>
      manager.createDeclared([
        { name: "labels", order: 5, group: "ui" },
        { name: "world", order: 10 },
      ]),
    ).toThrow(
      'layer "labels" (order 5) has group "ui", but world layer "world" (order 10)',
    );
    // Nothing of the declaration was created.
    expect(manager.tryGet("labels")).toBeUndefined();
  });

  it("throws when a world layer is created later above a ui layer", () => {
    const { manager } = setup();
    manager.create("labels", 50, { group: "ui" });
    expect(() => manager.create("sky", 60)).toThrow(
      'RenderLayer "sky": layer "labels" (order 50) has group "ui", but world layer "sky" (order 60)',
    );
    expect(manager.tryGet("sky")).toBeUndefined();
    expect(manager.get("labels").group).toBe("ui");
  });

  it("throws for a group on a canvas or render-target layer, or an unknown group", () => {
    const { manager } = setup();
    expect(() =>
      manager.create("bars", 0, { space: "canvas", group: "ui" }),
    ).toThrow('RenderLayer "bars": a "canvas" layer draws outside');
    expect(() =>
      manager.create("radar", 0, {
        group: "world",
        renderTarget: { width: 8, height: 8 },
      }),
    ).toThrow('RenderLayer "radar": a render-target layer');
    expect(() => manager.create("odd", 0, { group: "hud" as never })).toThrow(
      'RenderLayer "odd": group must be "world" or "ui", got "hud".',
    );
  });

  it("leaves canvas layers in neither group", () => {
    const { manager } = setup();
    const bars = manager.create("bars", 0, { space: "canvas" });
    expect(bars.group).toBeUndefined();
  });

  it("draws the on-screen layers in getAll() order across both groups", () => {
    const { root, manager } = setup();
    manager.createDeclared([
      { name: "hud", order: 100, space: "screen" },
      { name: "backdrop", order: -100, space: "screen" },
      { name: "fg", order: 20 },
      { name: "pause", order: 200, space: "screen" },
      { name: "bg", order: -10 },
    ]);
    expect(drawOrder(root)).toEqual(
      manager.getAll().map((layer) => layer.name),
    );
  });

  it("lists the world group's layers in draw order", () => {
    const { manager } = setup();
    manager.createDeclared([
      { name: "hud", order: 100, space: "screen" },
      { name: "bg", order: -10 },
    ]);
    expect(manager.worldLayers().map((layer) => layer.name)).toEqual([
      "bg",
      "default",
    ]);
  });
});
