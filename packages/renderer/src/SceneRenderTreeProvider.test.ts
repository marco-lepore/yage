import { describe, it, expect, vi, beforeEach } from "vitest";

const { MockContainer, MockRenderLayer } = vi.hoisted(() => {
  class MockContainer {
    children: MockContainer[] = [];
    position = {
      x: 0,
      y: 0,
      set(this: { x: number; y: number }, x: number, y: number) {
        this.x = x;
        this.y = y;
      },
    };
    scale = {
      x: 1,
      y: 1,
      set(this: { x: number; y: number }, x: number, y: number) {
        this.x = x;
        this.y = y;
      },
    };
    rotation = 0;
    visible = true;
    alpha = 1;
    _filterEffect = { filters: null as unknown };
    get filters(): unknown {
      return this._filterEffect.filters;
    }
    set filters(value: unknown) {
      this._filterEffect.filters = value;
    }
    parent: MockContainer | null = null;
    sortableChildren = false;
    isRenderGroup = false;
    zIndex = 0;
    label = "";
    eventMode = "passive";
    destroyed = false;
    /** The node `setMask` installed, as Pixi's `mask` reads it back. */
    mask: unknown = null;
    setMask(options: { mask: unknown }): void {
      this.mask = options.mask;
    }
    /** Set by `MockRenderLayer.attach`, mirroring Pixi's own field. */
    parentRenderLayer: MockRenderLayer | null = null;
    private listeners = new Map<string, Set<() => void>>();

    on(event: string, fn: () => void): void {
      let set = this.listeners.get(event);
      if (!set) {
        set = new Set();
        this.listeners.set(event, set);
      }
      set.add(fn);
    }

    off(event: string, fn: () => void): void {
      this.listeners.get(event)?.delete(fn);
    }

    emit(event: string): void {
      for (const fn of this.listeners.get(event) ?? []) fn();
    }

    addChild(child: MockContainer): MockContainer {
      child.removeFromParent();
      this.children.push(child);
      child.parent = this;
      child.emit("added");
      return child;
    }

    addChildAt(child: MockContainer, index: number): MockContainer {
      child.removeFromParent();
      this.children.splice(index, 0, child);
      child.parent = this;
      child.emit("added");
      return child;
    }

    removeChild(child: MockContainer): MockContainer {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parent = null;
        // Pixi drops a render-layer attachment on removeChild, so every
        // re-parent goes through a detach.
        child.parentRenderLayer?.detach(child);
      }
      return child;
    }

    removeFromParent(): MockContainer {
      this.parent?.removeChild(this);
      return this;
    }

    sortChildren(): void {
      this.children.sort((a, b) => a.zIndex - b.zIndex);
    }

    destroy(): void {
      this.destroyed = true;
    }
  }

  class MockRenderLayer extends MockContainer {
    renderLayerChildren: MockContainer[] = [];

    attach(child: MockContainer): MockContainer {
      if (!this.renderLayerChildren.includes(child)) {
        this.renderLayerChildren.push(child);
      }
      child.parentRenderLayer = this;
      return child;
    }

    detach(child: MockContainer): MockContainer {
      const idx = this.renderLayerChildren.indexOf(child);
      if (idx !== -1) this.renderLayerChildren.splice(idx, 1);
      child.parentRenderLayer = null;
      return child;
    }

    detachAll(): void {
      for (const child of this.renderLayerChildren) {
        child.parentRenderLayer = null;
      }
      this.renderLayerChildren.length = 0;
    }
  }

  return { MockContainer, MockRenderLayer };
});

vi.mock("pixi.js", () => ({
  Container: MockContainer,
  RenderLayer: MockRenderLayer,
  // `registerTexture` keeps its keys in Pixi's asset cache.
  Assets: {
    cache: Object.assign(new Map<string, unknown>(), {
      remove(this: Map<string, unknown>, key: string) {
        this.delete(key);
      },
    }),
  },
}));

import { ProcessSystem, Scene } from "@yagejs/core";
import type { LayerDef } from "./LayerDef.js";
import type { SceneRenderTree } from "./SceneRenderTree.js";
import type { EffectFactory } from "./effects/Effect.js";
import type { MaskFactory } from "./masks/MaskFactory.js";
import { SceneRenderTreeProviderImpl } from "./SceneRenderTreeProvider.js";
import type { LayerTargetFactory, RenderTargetHandle } from "./RenderTarget.js";
import { Assets } from "pixi.js";
import { registerTexture } from "./assets.js";
import type { TextureResource } from "./public-types.js";

function makeFakeScene(name: string, layers?: LayerDef[]): Scene {
  return { name, layers } as unknown as Scene;
}

describe("ensureLayer order", () => {
  it("creates missing layers, preserves host order, and warns once per expected order", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    const tree = provider.createForScene(
      makeFakeScene("test", [{ name: "host", order: 9 }]),
    );
    const created = tree.ensureLayer({
      name: "new",
      order: 10,
      space: "screen",
    });
    expect(tree.ensureLayer({ name: "new", order: 10 })).toBe(created);
    expect(warn).not.toHaveBeenCalled();
    const host = tree.ensureLayer({ name: "host", order: 20 });
    expect(host.order).toBe(9);
    expect(tree.ensureLayer({ name: "host", order: 20 })).toBe(host);
    expect(warn).toHaveBeenCalledTimes(1);
    tree.ensureLayer({ name: "host", order: 30 });
    expect(warn).toHaveBeenCalledTimes(2);
    provider.destroyAll();
    warn.mockRestore();
  });
});

function makeScene(name: string, transparentBelow = false): Scene {
  // `readonly transparentBelow` is a compile-time guard for game code, not
  // a runtime invariant; tests reach past it to spin up scenes with every
  // flag combination without boilerplate subclasses.
  class TestScene extends Scene {
    readonly name = name;
  }
  const scene = new TestScene();
  (scene as { transparentBelow: boolean }).transparentBelow = transparentBelow;
  return scene;
}

function visibleOf(
  provider: SceneRenderTreeProviderImpl,
  scene: Scene,
): boolean {
  const tree = provider.getTree(scene);
  if (!tree) throw new Error(`no tree for ${scene.name}`);
  return (tree.root as unknown as InstanceType<typeof MockContainer>).visible;
}

describe("SceneRenderTreeProvider — 'ui' layer name-shadow warning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("warns when a layer named 'ui' is declared without an explicit space", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    provider.createForScene(
      makeFakeScene("scene", [{ name: "ui", order: 1000 }]),
    );

    const matching = warn.mock.calls.filter((args) =>
      String(args[0]).includes("Layer 'ui' is the canonical UI layer name"),
    );
    expect(matching.length).toBe(1);
    warn.mockRestore();
  });

  it("does not warn when 'ui' is declared with space: 'screen'", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    provider.createForScene(
      makeFakeScene("scene", [{ name: "ui", order: 1000, space: "screen" }]),
    );

    const matching = warn.mock.calls.filter((args) =>
      String(args[0]).includes("Layer 'ui' is the canonical UI layer name"),
    );
    expect(matching.length).toBe(0);
    warn.mockRestore();
  });

  it("does not warn for layers with other names", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    provider.createForScene(
      makeFakeScene("scene", [
        { name: "background", order: -10 },
        { name: "world", order: 0 },
        { name: "hud", order: 100 },
      ]),
    );

    const matching = warn.mock.calls.filter((args) =>
      String(args[0]).includes("Layer 'ui' is the canonical UI layer name"),
    );
    expect(matching.length).toBe(0);
    warn.mockRestore();
  });
});

describe("SceneRenderTreeProvider — default layer configuration", () => {
  it("applies a declared { name: 'default', sort } to the pre-created layer", () => {
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    const sort = (c: { position: { y: number } }) => c.position.y;
    const tree = provider.createForScene(
      // A non-zero `order` is declared to prove it's ignored — "default" is
      // pinned to order 0 — while `space` / `isRenderGroup` pass through.
      makeFakeScene("scene", [
        {
          name: "default",
          order: 999,
          sort: sort as never,
          space: "screen",
          isRenderGroup: true,
        },
      ]),
    );

    const def = tree.defaultLayer;
    expect(def.sort).toBe(sort);
    expect(def.order).toBe(0);
    expect(def.space).toBe("screen");
    expect(
      (def.container as unknown as InstanceType<typeof MockContainer>)
        .sortableChildren,
    ).toBe(true);
    expect(
      (def.container as unknown as InstanceType<typeof MockContainer>)
        .isRenderGroup,
    ).toBe(true);
  });

  it("does not create a duplicate layer when 'default' is declared", () => {
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    const tree = provider.createForScene(
      makeFakeScene("scene", [{ name: "default", order: 0 }]),
    );
    expect(tree.getAll().filter((l) => l.name === "default")).toHaveLength(1);
  });
});

describe("SceneRenderTreeProviderImpl", () => {
  let root: InstanceType<typeof MockContainer>;
  let provider: SceneRenderTreeProviderImpl;

  beforeEach(() => {
    root = new MockContainer();
    provider = new SceneRenderTreeProviderImpl(root as never);
  });

  describe("applyTransparentBelow", () => {
    it("leaves the topmost scene visible regardless of flag", () => {
      const a = makeScene("a", false);
      provider.createForScene(a);

      provider.applyTransparentBelow([a]);

      expect(visibleOf(provider, a)).toBe(true);
    });

    it("hides below scenes when the top scene has transparentBelow=false", () => {
      const below = makeScene("below");
      const top = makeScene("top", false);
      provider.createForScene(below);
      provider.createForScene(top);

      provider.applyTransparentBelow([below, top]);

      expect(visibleOf(provider, below)).toBe(false);
      expect(visibleOf(provider, top)).toBe(true);
    });

    it("keeps below scenes visible when the top scene is transparentBelow=true", () => {
      const below = makeScene("below");
      const top = makeScene("top", true);
      provider.createForScene(below);
      provider.createForScene(top);

      provider.applyTransparentBelow([below, top]);

      expect(visibleOf(provider, below)).toBe(true);
    });

    it("propagates the chain bottom-out — one opaque scene hides everything below", () => {
      const a = makeScene("a"); // bottom, default false
      const b = makeScene("b", false); // opaque
      const c = makeScene("c", true); // overlay
      const d = makeScene("d", true); // overlay, top
      provider.createForScene(a);
      provider.createForScene(b);
      provider.createForScene(c);
      provider.createForScene(d);

      provider.applyTransparentBelow([a, b, c, d]);

      // Walking top-down: d visible, c visible (d=true), b visible (c=true),
      // a HIDDEN (b=false).
      expect(visibleOf(provider, d)).toBe(true);
      expect(visibleOf(provider, c)).toBe(true);
      expect(visibleOf(provider, b)).toBe(true);
      expect(visibleOf(provider, a)).toBe(false);
    });

    it("re-shows a previously hidden below scene when the opaque cover is removed", () => {
      const below = makeScene("below");
      const top = makeScene("top", false);
      provider.createForScene(below);
      provider.createForScene(top);

      provider.applyTransparentBelow([below, top]);
      expect(visibleOf(provider, below)).toBe(false);

      provider.applyTransparentBelow([below]);
      expect(visibleOf(provider, below)).toBe(true);
    });

    it("leaves detached scene trees (not in stack) untouched", () => {
      const stacked = makeScene("stacked");
      const detached = makeScene("detached");
      provider.createForScene(stacked);
      provider.createForScene(detached);

      const detachedTree = provider.getTree(detached)!;
      (
        detachedTree.root as unknown as InstanceType<typeof MockContainer>
      ).visible = true;

      provider.applyTransparentBelow([stacked]);

      expect(
        (detachedTree.root as unknown as InstanceType<typeof MockContainer>)
          .visible,
      ).toBe(true);
    });
  });

  describe("resetVisibility", () => {
    it("re-shows every in-stack scene tree", () => {
      const a = makeScene("a");
      const b = makeScene("b", false);
      provider.createForScene(a);
      provider.createForScene(b);

      provider.applyTransparentBelow([a, b]);
      expect(visibleOf(provider, a)).toBe(false);

      provider.resetVisibility([a, b]);
      expect(visibleOf(provider, a)).toBe(true);
    });

    it("leaves detached scene trees (not in stack) untouched", () => {
      const stacked = makeScene("stacked");
      const detached = makeScene("detached");
      provider.createForScene(stacked);
      provider.createForScene(detached);

      // Mirror the contract on `applyTransparentBelow`: a detached scene's
      // root visibility is owned by whoever mounted it, so a transition
      // start mustn't silently re-show a deliberately hidden detached root.
      const detachedTree = provider.getTree(detached)!;
      (
        detachedTree.root as unknown as InstanceType<typeof MockContainer>
      ).visible = false;

      provider.resetVisibility([stacked]);

      expect(
        (detachedTree.root as unknown as InstanceType<typeof MockContainer>)
          .visible,
      ).toBe(false);
    });
  });
});

describe("addLayerEffect", () => {
  function setup(layers: LayerDef[]): {
    provider: SceneRenderTreeProviderImpl;
    tree: SceneRenderTree;
  } {
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
      new ProcessSystem(),
    );
    return {
      provider,
      tree: provider.createForScene(makeFakeScene("s", layers)),
    };
  }

  /** Minimal effect: one filter, intensity backed by a local number. */
  function testEffect(): EffectFactory {
    return () => {
      let intensity = 1;
      return {
        filter: { enabled: true } as never,
        getIntensity: () => intensity,
        setIntensity: (v: number) => {
          intensity = v;
        },
      };
    };
  }

  function filterCount(tree: SceneRenderTree, name: string): number {
    const { filters } = tree.get(name).container as unknown as {
      filters: unknown;
    };
    return Array.isArray(filters) ? filters.length : 0;
  }

  it("attaches one filter per listed layer and removes them all through one handle", () => {
    const { tree } = setup([
      { name: "bg", order: -10 },
      { name: "world", order: 0 },
      { name: "ui", order: 100, space: "screen" },
    ]);

    const handle = tree.addLayerEffect(testEffect(), ["bg", "world"]);

    expect(filterCount(tree, "bg")).toBe(1);
    expect(filterCount(tree, "world")).toBe(1);
    expect(filterCount(tree, "ui")).toBe(0);

    handle.remove();

    expect(filterCount(tree, "bg")).toBe(0);
    expect(filterCount(tree, "world")).toBe(0);
  });

  it("throws on an empty layer list", () => {
    const { tree } = setup([{ name: "world", order: 0 }]);

    expect(() => tree.addLayerEffect(testEffect(), [])).toThrow(
      "SceneRenderTree.addLayerEffect: layers must name at least one layer, got [].",
    );
  });

  it("throws on an unknown layer before attaching to any layer", () => {
    const { tree } = setup([{ name: "world", order: 0 }]);

    expect(() => tree.addLayerEffect(testEffect(), ["world", "nope"])).toThrow(
      'SceneRenderTree.addLayerEffect: unknown layer "nope". Declared layers: default, world.',
    );
    expect(filterCount(tree, "world")).toBe(0);
  });

  it("throws on a repeated layer name before attaching to any layer", () => {
    const { tree } = setup([{ name: "world", order: 0 }]);

    expect(() => tree.addLayerEffect(testEffect(), ["world", "world"])).toThrow(
      'SceneRenderTree.addLayerEffect: layer "world" is listed twice; each layer gets one filter pass.',
    );
    expect(filterCount(tree, "world")).toBe(0);
  });
});

describe("renderAboveEffects", () => {
  function setup(): {
    provider: SceneRenderTreeProviderImpl;
    stage: InstanceType<typeof MockContainer>;
    scene: Scene;
    tree: SceneRenderTree;
  } {
    const stage = new MockContainer();
    const provider = new SceneRenderTreeProviderImpl(stage as never);
    const scene = makeFakeScene("s", [{ name: "world", order: 0 }]);
    return { provider, stage, scene, tree: provider.createForScene(scene) };
  }

  function spawn(
    tree: SceneRenderTree,
    layer: string,
  ): InstanceType<typeof MockContainer> {
    const node = new MockContainer();
    (
      tree.get(layer).container as unknown as InstanceType<typeof MockContainer>
    ).addChild(node);
    return node;
  }

  function aboveLayer(
    stage: InstanceType<typeof MockContainer>,
  ): InstanceType<typeof MockRenderLayer> | undefined {
    return stage.children.find((c) => c instanceof MockRenderLayer) as
      | InstanceType<typeof MockRenderLayer>
      | undefined;
  }

  it("attaches the node to a render layer seated right after the scene root", () => {
    const { stage, tree } = setup();
    const node = spawn(tree, "world");

    tree.renderAboveEffects(node as never);

    const layer = aboveLayer(stage)!;
    expect(layer.renderLayerChildren).toEqual([node]);
    expect(stage.children.indexOf(layer)).toBe(
      stage.children.indexOf(tree.root as never) + 1,
    );
    expect(layer.label).toBe("scene:s:above");
  });

  it("keeps the attachment across a re-parent", () => {
    const { stage, tree } = setup();
    const node = spawn(tree, "world");
    tree.renderAboveEffects(node as never);

    // Pixi detaches on removeChild; a group or `setLayer` re-parent must not
    // silently drop the node out of the render layer.
    (
      tree.defaultLayer.container as unknown as InstanceType<
        typeof MockContainer
      >
    ).addChild(node);

    expect(aboveLayer(stage)!.renderLayerChildren).toEqual([node]);
  });

  it("detaches through renderWithEffects and ignores an unattached node", () => {
    const { stage, tree } = setup();
    const node = spawn(tree, "world");
    const other = spawn(tree, "world");

    tree.renderAboveEffects(node as never);
    tree.renderWithEffects(other as never);
    expect(aboveLayer(stage)!.renderLayerChildren).toEqual([node]);

    tree.renderWithEffects(node as never);
    expect(aboveLayer(stage)!.renderLayerChildren).toEqual([]);

    // Detached for good: a later re-parent does not resurrect the attachment.
    (
      tree.defaultLayer.container as unknown as InstanceType<
        typeof MockContainer
      >
    ).addChild(node);
    expect(aboveLayer(stage)!.renderLayerChildren).toEqual([]);
  });

  it("throws for a node outside this scene's tree", () => {
    const { tree } = setup();
    const orphan = new MockContainer();

    expect(() => tree.renderAboveEffects(orphan as never)).toThrow(
      /is not in the "scene:s" tree/,
    );
  });

  it("keeps the render layer next to the root after bringSceneToFront", () => {
    const { provider, stage, scene, tree } = setup();
    tree.renderAboveEffects(spawn(tree, "world") as never);
    provider.createForScene(makeFakeScene("other"));

    provider.bringSceneToFront(scene);

    const layer = aboveLayer(stage)!;
    expect(stage.children.indexOf(layer)).toBe(
      stage.children.indexOf(tree.root as never) + 1,
    );
    expect(stage.children.at(-1)).toBe(layer);
  });

  it("destroys the render layer with the scene", () => {
    const { provider, stage, scene, tree } = setup();
    tree.renderAboveEffects(spawn(tree, "world") as never);
    const layer = aboveLayer(stage)!;

    provider.destroyForScene(scene);

    expect(layer.destroyed).toBe(true);
    expect(layer.renderLayerChildren).toEqual([]);
    expect(stage.children).toEqual([]);
  });
});

describe("canvas layers", () => {
  function setup(layers: LayerDef[]) {
    const stage = new MockContainer();
    const canvasStage = new MockContainer();
    const provider = new SceneRenderTreeProviderImpl(
      stage as never,
      undefined,
      canvasStage as never,
    );
    const scene = makeFakeScene("branded", layers);
    const tree = provider.createForScene(scene);
    return { stage, canvasStage, provider, scene, tree };
  }

  const BARS: LayerDef = { name: "bars", order: 5, space: "canvas" };

  it("parents a canvas layer on the scene's canvas root, outside the scene root", () => {
    const { stage, canvasStage, tree } = setup([
      { name: "world", order: 0 },
      BARS,
    ]);
    const bars = tree.get("bars");
    const canvasRoot = canvasStage.children[0]!;

    expect(bars.space).toBe("canvas");
    expect(bars.container.parent).toBe(canvasRoot);
    expect(tree.root.children).not.toContain(bars.container);
    expect(tree.get("world").container.parent).toBe(tree.root);
    expect(stage.children).toEqual([tree.root]);
  });

  it("orders canvas layers among themselves by order", () => {
    const { canvasStage, tree } = setup([
      BARS,
      { name: "score", order: 1, space: "canvas" },
    ]);
    const canvasRoot = canvasStage.children[0]!;
    expect(canvasRoot.children).toEqual([
      tree.get("score").container,
      tree.get("bars").container,
    ]);
  });

  it("hides, shows and reorders the canvas root with the scene", () => {
    const stage = new MockContainer();
    const canvasStage = new MockContainer();
    const provider = new SceneRenderTreeProviderImpl(
      stage as never,
      undefined,
      canvasStage as never,
    );
    const below = makeFakeScene("below", [BARS]);
    const above = makeFakeScene("above", [BARS]);
    (above as unknown as { transparentBelow: boolean }).transparentBelow =
      false;
    provider.createForScene(below);
    provider.createForScene(above);
    const [belowCanvas, aboveCanvas] = canvasStage.children;

    provider.applyTransparentBelow([below, above]);
    expect(belowCanvas!.visible).toBe(false);
    expect(aboveCanvas!.visible).toBe(true);

    provider.resetVisibility([below, above]);
    expect(belowCanvas!.visible).toBe(true);

    provider.bringSceneToFront(below);
    expect(canvasStage.children.at(-1)).toBe(belowCanvas);
  });

  it("destroys the canvas root with the scene", () => {
    const { canvasStage, provider, scene } = setup([BARS]);
    const canvasRoot = canvasStage.children[0]!;

    provider.destroyForScene(scene);

    expect(canvasRoot.destroyed).toBe(true);
    expect(canvasStage.children).toEqual([]);
  });

  it("leaves a canvas-layer node out of renderAboveEffects", () => {
    const { stage, tree } = setup([BARS]);
    const node = new MockContainer();
    tree.get("bars").container.addChild(node as never);

    tree.renderAboveEffects(node as never);

    expect(stage.children).toEqual([tree.root]);
    expect(node.parentRenderLayer).toBeNull();
  });

  it("refuses a canvas layer in a tree without a canvas root", () => {
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    expect(() =>
      provider.createForScene(makeFakeScene("plain", [BARS])),
    ).toThrow(
      'RenderLayer "bars": this render tree has no canvas root, so it cannot hold a "canvas" layer.',
    );
  });
});

describe("transition masks", () => {
  /** A mask factory whose node the test can find on the root. */
  function maskOf(label: string): {
    node: InstanceType<typeof MockContainer>;
    factory: MaskFactory;
  } {
    const node = new MockContainer();
    node.label = label;
    return {
      node,
      factory: () => ({
        node: node as never,
        owned: true,
        attachToTarget: true,
        inverse: false,
      }),
    };
  }

  function setup() {
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    const scene = makeFakeScene("masked");
    const tree = provider.createForScene(scene);
    const root = tree.root as unknown as InstanceType<typeof MockContainer>;
    return { provider, scene, tree, root };
  }

  it("sets the scene's own mask aside and puts it back on remove", () => {
    const { tree, root } = setup();
    const own = maskOf("own");
    const reveal = maskOf("reveal");
    tree.setMask(own.factory);

    const handle = tree.setTransitionMask(reveal.factory);
    expect(root.mask).toBe(reveal.node);
    expect(root.children).not.toContain(own.node);
    expect(own.node.destroyed).toBe(false);

    handle.remove();
    expect(root.mask).toBe(own.node);
    expect(root.children).toContain(own.node);
    expect(reveal.node.destroyed).toBe(true);
  });

  it("holds a mask set during the transition until the transition mask goes", () => {
    const { tree, root } = setup();
    const reveal = maskOf("reveal");
    const own = maskOf("own");
    const handle = tree.setTransitionMask(reveal.factory);

    tree.setMask(own.factory);
    expect(root.mask).toBe(reveal.node);

    handle.remove();
    expect(root.mask).toBe(own.node);
  });

  it("destroys both masks with the scene", () => {
    const { provider, scene, tree } = setup();
    const own = maskOf("own");
    const reveal = maskOf("reveal");
    tree.setMask(own.factory);
    tree.setTransitionMask(reveal.factory);

    provider.destroyForScene(scene);

    expect(own.node.destroyed).toBe(true);
    expect(reveal.node.destroyed).toBe(true);
  });
});

describe("render-target layers", () => {
  /** Records each target built and the order of teardown steps. */
  function setup() {
    const steps: string[] = [];
    const built: { source: unknown; handle: RenderTargetHandle }[] = [];
    const factory: LayerTargetFactory = (source) => {
      const texture = { label: `texture:${built.length}` };
      const handle = {
        texture,
        destroy: () => steps.push(`destroy ${texture.label}`),
      } as unknown as RenderTargetHandle;
      built.push({ source, handle });
      return handle;
    };
    const stage = new MockContainer();
    const provider = new SceneRenderTreeProviderImpl(
      stage as never,
      undefined,
      undefined,
      factory,
    );
    return { steps, built, stage, provider };
  }

  const RADAR: LayerDef = {
    name: "radar",
    renderTarget: { width: 64, height: 32, texture: "radar-feed" },
  };

  beforeEach(() => {
    (Assets.cache as unknown as Map<string, unknown>).clear();
  });

  it("keeps the layer out of the scene's display tree and draws it into its target", () => {
    const { built, provider } = setup();
    const tree = provider.createForScene(
      makeFakeScene("radar", [{ name: "world", order: 1 }, RADAR]),
    );
    const radar = tree.get("radar");

    expect(built).toHaveLength(1);
    expect(built[0]!.source).toBe(radar.container);
    expect(radar.renderTarget).toBe(built[0]!.handle);
    expect(
      (radar.container as unknown as InstanceType<typeof MockContainer>).parent,
    ).toBeNull();
    expect(tree.root.children).toEqual([
      tree.get("default").container,
      tree.get("world").container,
    ]);
    expect(tree.get("world").renderTarget).toBeUndefined();
  });

  it("registers the texture key while the scene lives and releases it on exit", () => {
    const { steps, built, provider } = setup();
    const scene = makeFakeScene("radar", [RADAR]);
    const tree = provider.createForScene(scene);
    const container = tree.get("radar").container as unknown as InstanceType<
      typeof MockContainer
    >;
    const destroyContainer = container.destroy.bind(container);
    container.destroy = () => {
      steps.push("destroy container");
      destroyContainer();
    };
    expect(Assets.cache.get("radar-feed")).toBe(built[0]!.handle.texture);

    provider.destroyForScene(scene);

    expect(Assets.cache.has("radar-feed")).toBe(false);
    expect(steps).toEqual(["destroy texture:0", "destroy container"]);
    expect(container.destroyed).toBe(true);
  });

  it("gives the key back to the earlier scene when the later one exits first", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const { built, provider } = setup();
      provider.createForScene(makeFakeScene("first", [RADAR]));
      const second = makeFakeScene("second", [RADAR]);
      provider.createForScene(second);
      expect(Assets.cache.get("radar-feed")).toBe(built[1]!.handle.texture);

      provider.destroyForScene(second);

      expect(Assets.cache.get("radar-feed")).toBe(built[0]!.handle.texture);
      // Sharing a layer key between live scenes is supported, so taking it
      // over is not reported as a collision.
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps a later scene's texture under the key when the earlier scene exits", () => {
    const { built, provider } = setup();
    const first = makeFakeScene("first", [RADAR]);
    provider.createForScene(first);
    provider.createForScene(makeFakeScene("second", [RADAR]));

    provider.destroyForScene(first);

    expect(Assets.cache.get("radar-feed")).toBe(built[1]!.handle.texture);
  });

  it("leaves a render-target node out of renderAboveEffects", () => {
    const { stage, provider } = setup();
    const tree = provider.createForScene(makeFakeScene("radar", [RADAR]));
    const node = new MockContainer();
    tree.get("radar").container.addChild(node as never);

    tree.renderAboveEffects(node as never);

    expect(stage.children).toEqual([tree.root]);
    expect(node.parentRenderLayer).toBeNull();
  });

  it("lifts a visual moved off a render-target layer, and leaves it on one", () => {
    const { stage, provider } = setup();
    const tree = provider.createForScene(
      makeFakeScene("radar", [{ name: "world", order: 1 }, RADAR]),
    );
    const radar = tree.get("radar").container as unknown as InstanceType<
      typeof MockContainer
    >;
    const world = tree.get("world").container as unknown as InstanceType<
      typeof MockContainer
    >;
    const node = new MockContainer();
    radar.addChild(node);
    tree.renderAboveEffects(node as never);
    expect(node.parentRenderLayer).toBeNull();

    world.addChild(node);
    expect(node.parentRenderLayer).toBe(stage.children[1]);

    radar.addChild(node);
    expect(node.parentRenderLayer).toBeNull();
  });

  it("checks every declared layer before allocating or attaching anything", () => {
    const { built, stage, provider } = setup();
    (Assets.cache as unknown as Map<string, unknown>).set("hero.png", {});
    const scene = makeFakeScene("radar", [
      RADAR,
      {
        name: "map",
        renderTarget: { width: 8, height: 8, texture: "hero.png" },
      },
    ]);

    expect(() => provider.createForScene(scene)).toThrow(
      'RenderLayer "map".renderTarget.texture "hero.png": the key is already used by a loaded asset',
    );
    expect(built).toEqual([]);
    expect(stage.children).toEqual([]);
    expect(Assets.cache.has("radar-feed")).toBe(false);
    expect(provider.getTree(scene)).toBeUndefined();
  });

  it("creates one at runtime through ensureLayer, owned by the scene", () => {
    const { built, provider } = setup();
    const scene = makeFakeScene("radar");
    const tree = provider.createForScene(scene);

    const radar = tree.ensureLayer(RADAR);
    expect(radar.space).toBe("texture");
    expect(radar.renderTarget).toBe(built[0]!.handle);
    expect(Assets.cache.get("radar-feed")).toBe(built[0]!.handle.texture);
    // A second entity asking for the same layer gets the same texture.
    expect(tree.ensureLayer(RADAR)).toBe(radar);
    expect(built).toHaveLength(1);

    provider.destroyForScene(scene);
    expect(Assets.cache.has("radar-feed")).toBe(false);
  });

  it("refuses a runtime layer whose key another layer of the scene registers", () => {
    const { provider } = setup();
    const tree = provider.createForScene(makeFakeScene("radar", [RADAR]));
    expect(() => tree.ensureLayer({ ...RADAR, name: "copy" })).toThrow(
      'RenderLayer "copy": another layer of this scene already registers its texture as "radar-feed".',
    );
  });

  it("refuses two layers of one scene that register the same texture key", () => {
    const { provider } = setup();
    expect(() =>
      provider.createForScene(
        makeFakeScene("radar", [RADAR, { ...RADAR, name: "copy" }]),
      ),
    ).toThrow(
      'RenderLayer "copy": another layer of this scene already registers its texture as "radar-feed".',
    );
  });

  it("refuses a render target with a non-positive size", () => {
    const { provider } = setup();
    expect(() =>
      provider.createForScene(
        makeFakeScene("radar", [
          { name: "radar", renderTarget: { width: 0, height: 8 } },
        ]),
      ),
    ).toThrow(
      'RenderLayer "radar".renderTarget: width must be finite and > 0, got 0.',
    );
  });

  it("refuses a render target on the default layer, with a space, or without a factory", () => {
    const { provider } = setup();
    const target = { width: 8, height: 8 };
    expect(() =>
      provider.createForScene(
        makeFakeScene("a", [{ name: "default", renderTarget: target }]),
      ),
    ).toThrow(
      'RenderLayer "default": the default layer cannot draw into a texture. Declare the render target on a layer of its own.',
    );
    // A declaration cannot name a space; a caller's ensureLayer options can.
    const tree = provider.createForScene(makeFakeScene("b"));
    expect(() =>
      tree.ensureLayer(
        { name: "radar", renderTarget: target },
        {
          space: "screen",
        },
      ),
    ).toThrow(
      'RenderLayer "radar": a render-target layer draws only into its texture, so it takes no space, got "screen".',
    );
    expect(() =>
      new SceneRenderTreeProviderImpl(
        new MockContainer() as never,
      ).createForScene(makeFakeScene("c", [RADAR])),
    ).toThrow(
      'RenderLayer "radar": this render tree cannot draw a layer into a texture.',
    );
  });
});

describe("scene alpha, visibility and offset", () => {
  function setup() {
    const stage = new MockContainer();
    const canvasStage = new MockContainer();
    const provider = new SceneRenderTreeProviderImpl(
      stage as never,
      undefined,
      canvasStage as never,
    );
    const tree = provider.createForScene(
      makeFakeScene("scene", [{ name: "bars", order: 0, space: "canvas" }]),
    );
    const canvasRoot = canvasStage.children[0]!;
    return { stage, tree, canvasRoot, provider };
  }

  it("fades the scene root and its canvas root together", () => {
    const { tree, canvasRoot } = setup();
    tree.alpha = 0.25;
    expect(tree.alpha).toBe(0.25);
    expect(
      (tree.root as unknown as InstanceType<typeof MockContainer>).alpha,
    ).toBe(0.25);
    expect(canvasRoot.alpha).toBe(0.25);
    expect(() => {
      tree.alpha = NaN;
    }).toThrow("SceneRenderTree.alpha: value must be finite, got NaN.");
  });

  it("hides the scene root and its canvas root together", () => {
    const { tree, canvasRoot } = setup();
    tree.visible = false;
    expect(tree.visible).toBe(false);
    expect(canvasRoot.visible).toBe(false);
  });

  it("offsets the scene in virtual pixels and the canvas root in canvas pixels", () => {
    const { stage, tree, canvasRoot } = setup();
    stage.scale.set(2, 2);

    tree.setOffset(30, -10);

    expect(tree.offset).toEqual({ x: 30, y: -10 });
    expect(
      (tree.root as unknown as InstanceType<typeof MockContainer>).position,
    ).toMatchObject({
      x: 30,
      y: -10,
    });
    expect(canvasRoot.position).toMatchObject({ x: 60, y: -20 });
    expect(() => tree.setOffset(Infinity, 0)).toThrow(
      "SceneRenderTree.setOffset: x must be finite, got Infinity.",
    );
  });

  it("keeps the canvas layers on a held offset when the fit scale changes", () => {
    const { stage, tree, canvasRoot, provider } = setup();
    stage.scale.set(2, 2);
    tree.setOffset(30, -10);

    stage.scale.set(3, 3);
    provider.reapplyOffsets();

    expect(canvasRoot.position).toMatchObject({ x: 90, y: -30 });
    expect(tree.offset).toEqual({ x: 30, y: -10 });
  });
});

describe("scene-owned textures", () => {
  /** A texture that records what the scene's root looked like when destroyed. */
  function bake(label: string, rootOf: () => { destroyed: boolean }) {
    const handlers: Array<() => void> = [];
    const record = { label, destroyCalls: [] as unknown[], rootGone: false };
    const texture = {
      once(event: string, fn: () => void) {
        if (event === "destroy") handlers.push(fn);
      },
      destroy(options?: unknown) {
        record.destroyCalls.push(options);
        record.rootGone = rootOf().destroyed;
        for (const fn of handlers.splice(0)) fn();
      },
    };
    return { texture: texture as unknown as TextureResource, record };
  }

  beforeEach(() => {
    (Assets.cache as unknown as Map<string, unknown>).clear();
  });

  it("destroys an owned texture when the scene exits, after its render tree", () => {
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    const scene = makeFakeScene("fight");
    const tree = provider.createForScene(scene);
    const root = tree.root as unknown as { destroyed: boolean };
    const { texture, record } = bake("stroke", () => root);
    provider.adoptTexture(scene, texture);

    provider.destroyForScene(scene);

    expect(record.destroyCalls).toEqual([true]);
    expect(record.rootGone).toBe(true);
  });

  it("unregisters a key that still holds the texture, and leaves a later owner's key", () => {
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    const first = makeFakeScene("fight");
    const second = makeFakeScene("fight");
    const firstRoot = provider.createForScene(first).root as never;
    const secondRoot = provider.createForScene(second).root as never;
    const old = bake("old", () => firstRoot);
    const own = bake("own", () => firstRoot);
    const next = bake("next", () => secondRoot);
    provider.adoptTexture(first, old.texture);
    provider.adoptTexture(first, own.texture);
    provider.adoptTexture(second, next.texture);
    registerTexture("fight.stroke", old.texture);
    registerTexture("fight.stroke", next.texture);
    registerTexture("fight.badge", own.texture);

    provider.destroyForScene(first);

    expect(Assets.cache.get("fight.stroke")).toBe(next.texture);
    expect(Assets.cache.has("fight.badge")).toBe(false);
    expect(next.record.destroyCalls).toEqual([]);
  });

  it("does not destroy a texture the game destroyed first", () => {
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    const scene = makeFakeScene("fight");
    const root = provider.createForScene(scene).root as never;
    const { texture, record } = bake("stroke", () => root);
    provider.adoptTexture(scene, texture);
    texture.destroy();

    provider.destroyForScene(scene);

    expect(record.destroyCalls).toEqual([undefined]);
  });

  it("unregisters an owned texture's keys when the game destroys it first", () => {
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    const scene = makeFakeScene("fight");
    const root = provider.createForScene(scene).root as never;
    const own = bake("own", () => root);
    const other = bake("other", () => root);
    provider.adoptTexture(scene, own.texture);
    registerTexture("fight.badge", own.texture);
    registerTexture("fight.stroke", own.texture);
    registerTexture("fight.stroke", other.texture);

    own.texture.destroy();

    expect(Assets.cache.has("fight.badge")).toBe(false);
    expect(Assets.cache.get("fight.stroke")).toBe(other.texture);
  });

  it("refuses an owner without a render tree, naming the scene", () => {
    const provider = new SceneRenderTreeProviderImpl(
      new MockContainer() as never,
    );
    const scene = makeFakeScene("gone");
    expect(() => provider.assertCanOwn(scene)).toThrow(
      'RendererPlugin.createTexture: owner scene "gone" is not on the scene stack',
    );
  });
});
