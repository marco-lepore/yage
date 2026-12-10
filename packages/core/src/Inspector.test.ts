import { describe, it, expect, vi } from "vitest";
import { Inspector } from "./Inspector.js";
import type { InspectorFacetContributor } from "./Inspector.js";
import { Scene } from "./Scene.js";
import { Component } from "./Component.js";
import { Transform } from "./Transform.js";
import { Vec2 } from "./Vec2.js";
import { SceneManager } from "./SceneManager.js";
import { GameLoop } from "./GameLoop.js";
import { SystemScheduler } from "./SystemScheduler.js";
import { System } from "./System.js";
import { Phase } from "./types.js";
import { ErrorBoundary } from "./ErrorBoundary.js";
import { Logger, LogLevel } from "./Logger.js";
import { QueryCache } from "./QueryCache.js";
import { EventBus } from "./EventBus.js";
import type { EngineEvents } from "./EventBus.js";
import { defineEvent } from "./EventToken.js";
import {
  markPointerConsumeContainer,
  unmarkPointerConsumeContainer,
} from "./ui-consume-registry.js";
import {
  EngineContext,
  ServiceKey,
  QueryCacheKey,
  EventBusKey,
  ErrorBoundaryKey,
  InspectorKey,
  SceneManagerKey,
} from "./EngineContext.js";
import { _resetEntityIdCounter } from "./Entity.js";
import { RendererAdapterKey, type RendererAdapter } from "./RendererAdapter.js";
import { InspectorPlugin } from "./InspectorPlugin.js";
import { createTestEngine, TestHostPlugin } from "./test-utils.js";

const SystemSchedulerKey = new ServiceKey<SystemScheduler>("systemScheduler");

class TestScene extends Scene {
  readonly name: string;
  constructor(name: string) {
    super();
    this.name = name;
  }
}

class Health extends Component {
  constructor(public hp = 100) {
    super();
  }
}

interface FakeUIElement {
  yogaNode: {
    getComputedLayout(): {
      left: number;
      top: number;
      width: number;
      height: number;
    };
  };
  displayObject?: {
    toGlobal(point: { x: number; y: number }): { x: number; y: number };
  };
  children: FakeUIElement[];
}

/** Classes whose names the snapshot reports as a node's `type`. */
const fakeElementClasses = {
  UIButton: class UIButton {
    readonly uiElement = true;
  },
  UIPanel: class UIPanel {
    readonly uiElement = true;
  },
};

/**
 * A UI element whose container sits at `origin` in canvas pixels, draws at
 * `scale` (`scaleY` on the y axis when given) and turns `rotation` radians
 * about that origin. `layout` stays parent-relative, as Yoga reports it, so a
 * test can see the two disagree.
 */
function fakeUIElement(opts: {
  layout: { left: number; top: number; width: number; height: number };
  origin?: { x: number; y: number };
  scale?: number;
  scaleY?: number;
  rotation?: number;
  children?: FakeUIElement[];
  type?: keyof typeof fakeElementClasses;
}): FakeUIElement {
  const origin = opts.origin;
  const scaleX = opts.scale ?? 1;
  const scaleY = opts.scaleY ?? scaleX;
  const cos = Math.cos(opts.rotation ?? 0);
  const sin = Math.sin(opts.rotation ?? 0);
  const shape = {
    yogaNode: { getComputedLayout: () => opts.layout },
    ...(origin
      ? {
          displayObject: {
            toGlobal: (point: { x: number; y: number }) => ({
              x: origin.x + point.x * scaleX * cos - point.y * scaleY * sin,
              y: origin.y + point.x * scaleX * sin + point.y * scaleY * cos,
            }),
          },
        }
      : {}),
    children: opts.children ?? [],
  };
  const typed = opts.type ? new fakeElementClasses[opts.type]() : {};
  return Object.assign(typed, shape) as FakeUIElement;
}

/** A canvas twice virtual size, offset by a 40 x 20 letterbox bar. */
const letterboxAdapter = {
  canvasToVirtual: (x: number, y: number) => ({
    x: (x - 40) / 2,
    y: (y - 20) / 2,
  }),
} as unknown as RendererAdapter;

class TestSystem extends System {
  readonly phase = Phase.Update;
  update(): void {
    /* noop */
  }
}

function setup() {
  _resetEntityIdCounter();
  const ctx = new EngineContext();
  const logger = new Logger({ level: LogLevel.Debug });
  const loop = new GameLoop();
  const boundary = new ErrorBoundary(logger);
  const scheduler = new SystemScheduler();
  const queryCache = new QueryCache();
  const bus = new EventBus<EngineEvents>();

  ctx.register(QueryCacheKey, queryCache);
  ctx.register(EventBusKey, bus);
  ctx.register(ErrorBoundaryKey, boundary);
  ctx.register(SystemSchedulerKey, scheduler);

  const scenes = new SceneManager();
  ctx.register(SceneManagerKey, scenes);
  scenes._setContext(ctx);

  const engine = { context: ctx, scenes, loop, logger, events: bus };
  const inspector = new Inspector(engine);
  loop.setCallbacks({
    earlyUpdate() {},
    fixedUpdate() {},
    update() {},
    lateUpdate() {},
    render() {},
    endOfFrame: () => inspector._completeFrame(),
  });
  loop.start();

  return { inspector, engine, scenes, scheduler, boundary, ctx, bus };
}

describe("Inspector", () => {
  it("snapshot returns engine state", async () => {
    const { inspector, scenes, scheduler } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    scene.spawn("player");
    scheduler.add(new TestSystem());

    const snap = inspector.snapshot();
    expect(snap.frame).toBe(0);
    expect(snap.sceneStack).toHaveLength(1);
    expect(snap.entityCount).toBe(1);
    expect(snap.systemCount).toBe(1);
  });

  it("snapshots the UI tree of a component named UISurface with a root element", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const entity = scene.spawn("hud");

    // Local stand-in mirroring @yagejs/ui's UISurface shape. Core imports
    // nothing from ui — the Inspector matches by class name plus a `root`
    // field, so this name+field match breaks silently if either string drifts.
    const rootElement = {
      yogaNode: {
        getComputedLayout: () => ({ left: 1, top: 2, width: 30, height: 40 }),
      },
      children: [],
    };
    class UISurface extends Component {
      readonly root = rootElement;
    }
    entity.add(new UISurface());

    const ui = inspector.snapshot().scenes[0]?.ui;
    expect(ui).not.toBeNull();
    expect(ui?.root.id).toBe(`entity-${entity.id}:UISurface:0`);
    expect(ui?.root.layout).toEqual({ x: 1, y: 2, width: 30, height: 40 });
  });

  it("uses the scene id once for a snapshot with multiple UI roots", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);

    class UISurface extends Component {
      readonly root = { children: [] };
    }
    scene.spawn("hud-a").add(new UISurface());
    scene.spawn("hud-b").add(new UISurface());

    const snapshot = inspector.snapshot();
    const sceneSnapshot = snapshot.scenes[0];
    if (!sceneSnapshot) throw new Error("Expected one scene snapshot.");
    expect(sceneSnapshot.ui?.root.id).toBe(`${sceneSnapshot.id}:ui`);
    expect(sceneSnapshot.ui?.root.children).toHaveLength(2);
  });

  it("snapshots the name a child holds under its parent", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const parent = scene.spawn("fighter");
    const named = parent.spawnChild("weapon");
    const unnamed = parent.spawnChild();

    const entities = inspector.snapshot().scenes[0]?.entities ?? [];
    const byId = (entity: { id: number }) =>
      entities.find((snapshot) => snapshot.id === String(entity.id));

    expect(byId(named)).toMatchObject({
      parent: String(parent.id),
      childName: "weapon",
    });
    expect(byId(unnamed)?.parent).toBe(String(parent.id));
    expect(byId(unnamed)).not.toHaveProperty("childName");
    expect(byId(parent)).not.toHaveProperty("childName");
  });

  it("reports UI bounds in virtual space while layout stays parent-relative", async () => {
    const { inspector, scenes, ctx } = setup();
    ctx.register(RendererAdapterKey, letterboxAdapter);
    const scene = new TestScene("game");
    await scenes.push(scene);

    // A surface anchored away from the top-left: Yoga still reports (0, 0)
    // for the root, because the anchor moves the container instead.
    const button = fakeUIElement({
      layout: { left: 20, top: 10, width: 60, height: 30 },
      origin: { x: 440, y: 320 },
      scale: 2,
    });
    const rootElement = fakeUIElement({
      layout: { left: 0, top: 0, width: 200, height: 100 },
      origin: { x: 400, y: 300 },
      scale: 2,
      children: [button],
    });
    class UISurface extends Component {
      readonly root = rootElement;
    }
    scene.spawn("hud").add(new UISurface());

    const root = inspector.snapshot().scenes[0]?.ui?.root;
    if (!root) throw new Error("Expected a UI snapshot.");
    expect(root.layout).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    expect(root.bounds).toEqual({ x: 180, y: 140, width: 200, height: 100 });

    const child = root.children[0];
    expect(child?.layout).toEqual({ x: 20, y: 10, width: 60, height: 30 });
    expect(child?.bounds).toEqual({ x: 200, y: 150, width: 60, height: 30 });
  });

  it("reports the box around all four corners of a rotated element", async () => {
    const { inspector, scenes, ctx } = setup();
    ctx.register(RendererAdapterKey, letterboxAdapter);
    const scene = new TestScene("game");
    await scenes.push(scene);

    // A 60 x 30 box turned a quarter about its canvas origin (440, 320) at
    // scale 2 covers canvas x 380..440 and y 320..440. The two corners the
    // box is laid out from alone would span no width at all.
    const rootElement = fakeUIElement({
      layout: { left: 0, top: 0, width: 60, height: 30 },
      origin: { x: 440, y: 320 },
      scale: 2,
      rotation: Math.PI / 2,
    });
    class UISurface extends Component {
      readonly root = rootElement;
    }
    scene.spawn("hud").add(new UISurface());

    const root = inspector.snapshot().scenes[0]?.ui?.root;
    expect(root?.bounds).toEqual({ x: 170, y: 150, width: 30, height: 60 });
  });

  it("keeps a child's UI bounds inside its parent's", async () => {
    const { inspector, scenes, ctx } = setup();
    ctx.register(RendererAdapterKey, letterboxAdapter);
    const scene = new TestScene("game");
    await scenes.push(scene);

    const child = fakeUIElement({
      layout: { left: 20, top: 10, width: 60, height: 30 },
      origin: { x: 440, y: 320 },
      scale: 2,
    });
    class UISurface extends Component {
      readonly root = fakeUIElement({
        layout: { left: 0, top: 0, width: 200, height: 100 },
        origin: { x: 400, y: 300 },
        scale: 2,
        children: [child],
      });
    }
    scene.spawn("hud").add(new UISurface());

    const root = inspector.snapshot().scenes[0]?.ui?.root;
    const parent = root?.bounds;
    const inner = root?.children[0]?.bounds;
    if (!parent || !inner) throw new Error("Expected bounds on both nodes.");
    expect(inner.x).toBeGreaterThanOrEqual(parent.x);
    expect(inner.y).toBeGreaterThanOrEqual(parent.y);
    expect(inner.x + inner.width).toBeLessThanOrEqual(parent.x + parent.width);
    expect(inner.y + inner.height).toBeLessThanOrEqual(
      parent.y + parent.height,
    );
  });

  it("reports the same UI bounds however deeply the element is nested", async () => {
    const buttonBounds = async (wrapped: boolean) => {
      const { inspector, scenes, ctx } = setup();
      ctx.register(RendererAdapterKey, letterboxAdapter);
      const scene = new TestScene("game");
      await scenes.push(scene);

      const button = fakeUIElement({
        layout: { left: 20, top: 10, width: 60, height: 30 },
        origin: { x: 440, y: 320 },
        scale: 2,
      });
      // The wrapper adds a layout level without moving anything on screen.
      const wrapper = fakeUIElement({
        layout: { left: 5, top: 5, width: 100, height: 50 },
        origin: { x: 410, y: 310 },
        scale: 2,
        children: [button],
      });
      class UISurface extends Component {
        readonly root = fakeUIElement({
          layout: { left: 0, top: 0, width: 200, height: 100 },
          origin: { x: 400, y: 300 },
          scale: 2,
          children: wrapped ? [wrapper] : [button],
        });
      }
      scene.spawn("hud").add(new UISurface());

      const root = inspector.snapshot().scenes[0]?.ui?.root;
      const node = wrapped ? root?.children[0]?.children[0] : root?.children[0];
      return node?.bounds;
    };

    expect(await buttonBounds(true)).toEqual(await buttonBounds(false));
  });

  it("reports the same UI bounds at any canvas size", async () => {
    // One box, two canvas fits. Mapping it out of the renderer and back into
    // virtual space leaves float noise in the last digits, and the noise
    // differs per fit: unrounded, this element reads 23.999999999999996 tall
    // at one size and 24.000000000000004 at the other. The snapshot is
    // advertised as stable for diffing, and every user-interface node carries
    // bounds, so that difference would read as a move that never happened.
    const boundsAtScale = async (scale: number) => {
      const { inspector, scenes, ctx } = setup();
      ctx.register(RendererAdapterKey, {
        canvasToVirtual: (x: number, y: number) => ({
          x: (x - 37) / scale,
          y: (y - 23) / scale,
        }),
      } as unknown as RendererAdapter);
      const scene = new TestScene("game");
      await scenes.push(scene);

      class UISurface extends Component {
        readonly root = fakeUIElement({
          layout: { left: 0, top: 0, width: 160, height: 24 },
          origin: { x: 37 + 23 * scale, y: 23 + 17 * scale },
          scale,
        });
      }
      scene.spawn("hud").add(new UISurface());

      return inspector.snapshot().scenes[0]?.ui?.root.bounds;
    };

    const box = { x: 23, y: 17, width: 160, height: 24 };
    expect(await boundsAtScale(993 / 1280)).toEqual(box);
    expect(await boundsAtScale(877 / 1280)).toEqual(box);
  });

  it("reports null UI bounds without a registered renderer adapter", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);

    class UISurface extends Component {
      readonly root = fakeUIElement({
        layout: { left: 0, top: 0, width: 200, height: 100 },
        origin: { x: 400, y: 300 },
      });
    }
    scene.spawn("hud").add(new UISurface());

    expect(inspector.snapshot().scenes[0]?.ui?.root.bounds).toBeNull();
  });

  it("reports null UI bounds for an element without a display object", async () => {
    const { inspector, scenes, ctx } = setup();
    ctx.register(RendererAdapterKey, letterboxAdapter);
    const scene = new TestScene("game");
    await scenes.push(scene);

    class UISurface extends Component {
      readonly root = fakeUIElement({
        layout: { left: 0, top: 0, width: 200, height: 100 },
      });
    }
    scene.spawn("hud").add(new UISurface());

    expect(inspector.snapshot().scenes[0]?.ui?.root.bounds).toBeNull();
  });

  it("fills a UI node's state from the element, and reports null without one", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);

    const box = { left: 0, top: 0, width: 60, height: 30 };
    // `_inspectState` is matched structurally, the way `@yagejs/ui` elements
    // report focus, hover and disabled state to a test.
    const interactive = Object.assign(fakeUIElement({ layout: box }), {
      _inspectState: () => ({ focused: true, disabled: false }),
    });
    const plain = fakeUIElement({ layout: box });
    class UISurface extends Component {
      readonly root = fakeUIElement({
        layout: { left: 0, top: 0, width: 200, height: 100 },
        children: [interactive, plain],
      });
    }
    scene.spawn("hud").add(new UISurface());

    const root = inspector.snapshot().scenes[0]?.ui?.root;
    expect(root?.state).toBeNull();
    expect(root?.children[0]?.state).toEqual({
      focused: true,
      disabled: false,
    });
    expect(root?.children[1]?.state).toBeNull();
  });

  it("registers and resolves inspector extensions by namespace", () => {
    const { inspector } = setup();
    const inventory = {
      listItems: () => ["boots", "key"],
    };

    inspector.addExtension("inventory", inventory);

    expect(inspector.getExtension("inventory")).toBe(inventory);
  });

  it("removes inspector extensions", () => {
    const { inspector } = setup();

    inspector.addExtension("inventory", { listItems: () => [] });
    inspector.removeExtension("inventory");

    expect(inspector.getExtension("inventory")).toBeUndefined();
  });

  it("rejects duplicate inspector extension namespaces", () => {
    const { inspector } = setup();

    inspector.addExtension("inventory", { listItems: () => [] });

    expect(() =>
      inspector.addExtension("inventory", { grantItem: () => {} }),
    ).toThrow(
      'Inspector.addExtension(): namespace "inventory" is already registered.',
    );
  });

  it("getEntity finds entity", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("player");
    e.tags.add("hero");
    e.add(new Transform({ position: new Vec2(10, 20) }));

    const snap = inspector.getEntity("player");
    expect(snap).toBeDefined();
    expect(snap?.name).toBe("player");
    expect(snap?.tags).toContain("hero");
    expect(snap?.position).toEqual({ x: 10, y: 20 });
    expect(snap?.components).toContain("Transform");
  });

  it("getEntity returns undefined for missing", async () => {
    const { inspector, scenes } = setup();
    await scenes.push(new TestScene("game"));
    expect(inspector.getEntity("nope")).toBeUndefined();
  });

  it("getEntity returns undefined with no active scene", async () => {
    const { inspector } = setup();
    expect(inspector.getEntity("anything")).toBeUndefined();
  });

  it("getEntity resolves one of several same-named entities by id", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    for (let i = 0; i < 3; i++) {
      scene
        .spawn("lantern")
        .add(new Transform({ position: new Vec2(i * 10, i * 20) }));
    }

    const third = inspector.getEntities()[2];
    expect(third).toBeDefined();
    const snap = inspector.getEntity(third!.id);
    expect(snap?.position).toEqual({ x: 20, y: 40 });
    // The name form still answers with the first match.
    expect(inspector.getEntity("lantern")?.position).toEqual({ x: 0, y: 0 });
  });

  it("getComponentData reads a specific same-named entity by id", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    for (const hp of [10, 20, 30]) {
      scene.spawn("lantern").add(new Health(hp));
    }

    const second = inspector.getEntities()[1];
    expect(second).toBeDefined();
    const byId = inspector.getComponentData(second!.id, "Health") as Record<
      string,
      unknown
    >;
    expect(byId["hp"]).toBe(20);
    const byName = inspector.getComponentData("lantern", "Health") as Record<
      string,
      unknown
    >;
    expect(byName["hp"]).toBe(10);
  });

  it("hasComponent and getEntityPosition accept an entity id", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("turret");
    e.add(new Health(5));
    e.add(new Transform({ position: new Vec2(7, 9) }));

    expect(inspector.hasComponent(e.id, "Health")).toBe(true);
    expect(inspector.hasComponent(e.id, "Sprite")).toBe(false);
    expect(inspector.getEntityPosition(e.id)).toEqual({ x: 7, y: 9 });

    const unknownId = e.id + 1000;
    expect(inspector.hasComponent(unknownId, "Health")).toBe(false);
    expect(inspector.getEntityPosition(unknownId)).toBeUndefined();
    expect(inspector.getEntity(unknownId)).toBeUndefined();
  });

  it("resolves an entity id spelled as a string", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    scene.spawn("player").add(new Health(42));

    const world = inspector.snapshot();
    const idString = world.scenes[0]?.entities[0]?.id;
    expect(typeof idString).toBe("string");
    expect(inspector.getComponentData(idString!, "Health")).toEqual(
      inspector.getComponentData(Number(idString), "Health"),
    );
  });

  it("a name wins over an entity id with the same spelling", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const target = scene.spawn("target");
    target.add(new Health(1));
    const impostor = scene.spawn(String(target.id));
    impostor.add(new Health(2));

    const data = inspector.getComponentData(
      String(target.id),
      "Health",
    ) as Record<string, unknown>;
    expect(data["hp"]).toBe(2);
    expect(inspector.getEntity(String(target.id))?.name).toBe(
      String(target.id),
    );
    expect(inspector.getEntity(target.id)?.name).toBe("target");
  });

  it("an entity id reaches a dormant entity that its name does not", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("ghost");
    e.setActive(false);

    expect(inspector.getEntity("ghost")).toBeUndefined();
    expect(inspector.getEntity(e.id)?.active).toBe(false);
  });

  it("an entity id reaches a scene below the active one", async () => {
    const { inspector, scenes } = setup();
    const base = new TestScene("base");
    await scenes.push(base);
    const marker = base.spawn("base-marker");
    await scenes.push(new TestScene("overlay"));

    expect(inspector.getEntity("base-marker")).toBeUndefined();
    expect(inspector.getEntity(marker.id)?.name).toBe("base-marker");
  });

  it("a destroyed entity does not resolve by id", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("doomed");
    const id = e.id;
    e.destroy();
    expect(inspector.getEntity(id)).toBeUndefined();

    scene._flushDestroyQueue();
    expect(inspector.getEntity(id)).toBeUndefined();
  });

  it("getEntityPosition returns position", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("ball");
    e.add(new Transform({ position: new Vec2(100, 200) }));

    const pos = inspector.getEntityPosition("ball");
    expect(pos).toEqual({ x: 100, y: 200 });
  });

  it("getEntityPosition returns undefined for entity without transform", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("noTransform");
    e.add(new Health(50)); // Has a component, but not Transform
    expect(inspector.getEntityPosition("noTransform")).toBeUndefined();
  });

  it("getEntityPosition returns undefined when no scene", async () => {
    const { inspector } = setup();
    expect(inspector.getEntityPosition("anything")).toBeUndefined();
  });

  it("hasComponent checks by class name", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("player");
    e.add(new Health(50));

    expect(inspector.hasComponent("player", "Health")).toBe(true);
    expect(inspector.hasComponent("player", "Transform")).toBe(false);
    expect(inspector.hasComponent("nobody", "Health")).toBe(false);
  });

  it("hasComponent returns false when no scene", async () => {
    const { inspector } = setup();
    expect(inspector.hasComponent("any", "any")).toBe(false);
  });

  it("getComponentData returns serialized data", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("player");
    e.add(new Health(75));

    const data = inspector.getComponentData("player", "Health") as Record<
      string,
      unknown
    >;
    expect(data).toBeDefined();
    expect(data["hp"]).toBe(75);
    expect(data["enabled"]).toBe(true);
  });

  it("getComponentData returns undefined for missing component class", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("player");
    e.add(new Health(100)); // Has Health but not Transform
    expect(inspector.getComponentData("player", "Transform")).toBeUndefined();
    expect(inspector.getComponentData("nobody", "Health")).toBeUndefined();
  });

  it("getComponentData returns undefined for entity with no components", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    scene.spawn("empty");
    expect(inspector.getComponentData("empty", "Health")).toBeUndefined();
  });

  it("getComponentData returns undefined when no scene", async () => {
    const { inspector } = setup();
    expect(inspector.getComponentData("any", "any")).toBeUndefined();
  });

  it("getEntities returns all entity snapshots", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    scene.spawn("a");
    scene.spawn("b");
    const entities = inspector.getEntities();
    expect(entities).toHaveLength(2);
    expect(entities.map((e) => e.name)).toContain("a");
    expect(entities.map((e) => e.name)).toContain("b");
  });

  it("getEntities skips destroyed entities", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    scene.spawn("alive");
    const doomed = scene.spawn("doomed");
    doomed.destroy();
    const entities = inspector.getEntities();
    expect(entities).toHaveLength(1);
    expect(entities[0]?.name).toBe("alive");
  });

  it("getEntities returns empty when no scene", async () => {
    const { inspector } = setup();
    expect(inspector.getEntities()).toEqual([]);
  });

  it("getEntities lists only the active scene by default", async () => {
    const { inspector, scenes } = setup();
    const game = new TestScene("game");
    const pause = new TestScene("pause");
    await scenes.push(game);
    game.spawn("player");
    await scenes.push(pause);
    pause.spawn("menu");

    expect(inspector.getEntities().map((e) => e.name)).toEqual(["menu"]);
  });

  it("getEntities with allScenes lists every scene bottom to top", async () => {
    const { inspector, scenes } = setup();
    const game = new TestScene("game");
    const pause = new TestScene("pause");
    await scenes.push(game);
    game.spawn("player");
    const doomed = game.spawn("doomed");
    await scenes.push(pause);
    pause.spawn("menu");
    doomed.destroy();

    const entities = inspector.getEntities({ allScenes: true });
    const [gameId, pauseId] = inspector.getSceneStack().map((s) => s.id);
    expect(entities.map((e) => [e.name, e.sceneId])).toEqual([
      ["player", gameId],
      ["menu", pauseId],
    ]);
  });

  it("getEntities with allScenes returns empty when no scene", () => {
    const { inspector } = setup();
    expect(inspector.getEntities({ allScenes: true })).toEqual([]);
  });

  it("getEntity reports the scene of an entity found by id", async () => {
    const { inspector, scenes } = setup();
    const game = new TestScene("game");
    await scenes.push(game);
    const player = game.spawn("player");
    await scenes.push(new TestScene("pause"));

    const gameId = inspector.getSceneStack()[0]?.id;
    expect(inspector.getEntity(player.id)?.sceneId).toBe(gameId);
  });

  it("getSceneStack returns stack info", async () => {
    const { inspector, scenes } = setup();
    const game = new TestScene("game");
    const hud = new TestScene("hud");
    await scenes.push(game);
    game.spawn("player");
    await scenes.push(hud);

    const stack = inspector.getSceneStack();
    expect(stack).toHaveLength(2);
    expect(stack[0]?.name).toBe("game");
    expect(stack[0]?.entityCount).toBe(1);
    expect(stack[0]?.paused).toBe(true);
    expect(stack[1]?.name).toBe("hud");
  });

  it("getSystems returns system info", async () => {
    const { inspector, scheduler } = setup();
    const sys = new TestSystem();
    scheduler.add(sys);
    const systems = inspector.getSystems();
    expect(systems).toHaveLength(1);
    expect(systems[0]?.name).toBe("TestSystem");
    expect(systems[0]?.phase).toBe(Phase.Update);
    expect(systems[0]?.enabled).toBe(true);
  });

  it("getSystems returns empty when no scheduler", async () => {
    _resetEntityIdCounter();
    const ctx = new EngineContext();
    ctx.register(QueryCacheKey, new QueryCache());
    ctx.register(EventBusKey, new EventBus<EngineEvents>());
    const scenes = new SceneManager();
    ctx.register(SceneManagerKey, scenes);
    scenes._setContext(ctx);
    const engine = {
      context: ctx,
      scenes,
      loop: new GameLoop(),
      logger: new Logger(),
    };
    const inspector = new Inspector(engine);
    expect(inspector.getSystems()).toEqual([]);
  });

  it("getErrors returns recorded system/component/callback failures", async () => {
    const { inspector, boundary } = setup();
    const sys = new TestSystem();
    expect(() =>
      boundary.wrapSystem(sys, () => {
        throw new Error("sys-fail");
      }),
    ).toThrow("sys-fail");

    const comp = new Health();
    comp.entity = { name: "enemy" } as never;
    expect(() =>
      boundary.wrapComponent(comp, () => {
        throw new Error("comp-fail");
      }),
    ).toThrow("comp-fail");

    expect(() =>
      boundary.wrapCallback(
        () => {
          throw new Error("callback-fail");
        },
        { kind: "Test callback", entity: "player" },
      ),
    ).toThrow("callback-fail");

    const errors = inspector.getErrors();
    expect(errors.callbackErrors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "System TestSystem",
          error: "sys-fail",
        }),
        expect.objectContaining({
          kind: "Component Health",
          entity: "enemy",
          error: "comp-fail",
        }),
        expect.objectContaining({
          kind: "Test callback",
          entity: "player",
          error: "callback-fail",
        }),
      ]),
    );
  });

  it("getErrors uses 'unknown' for a component without an entity", async () => {
    const { inspector, boundary } = setup();
    const comp = new Health();
    // Don't set comp.entity — it should fall back to "unknown"
    expect(() =>
      boundary.wrapComponent(comp, () => {
        throw new Error("no-entity-error");
      }),
    ).toThrow("no-entity-error");
    const errors = inspector.getErrors();
    expect(errors.callbackErrors).toHaveLength(1);
    expect(errors.callbackErrors[0]?.entity).toBe("unknown");
  });

  it("getComponentData filters out function own-properties", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("player");
    const comp = new Health(50);
    // Add a function as an own property to exercise the typeof !== "function" branch
    (comp as unknown as Record<string, unknown>)["customMethod"] = () => {};
    e.add(comp);
    const data = inspector.getComponentData("player", "Health") as Record<
      string,
      unknown
    >;
    expect(data).toBeDefined();
    expect(data["hp"]).toBe(50);
    // Function properties should be excluded
    expect(data["customMethod"]).toBeUndefined();
  });

  it("getEntityPosition returns undefined for missing entity", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    expect(inspector.getEntityPosition("nonexistent")).toBeUndefined();
  });

  it("getErrors returns empty when no boundary", async () => {
    _resetEntityIdCounter();
    const ctx = new EngineContext();
    ctx.register(QueryCacheKey, new QueryCache());
    ctx.register(EventBusKey, new EventBus<EngineEvents>());
    const scenes = new SceneManager();
    ctx.register(SceneManagerKey, scenes);
    scenes._setContext(ctx);
    const engine = {
      context: ctx,
      scenes,
      loop: new GameLoop(),
      logger: new Logger(),
    };
    const inspector = new Inspector(engine);
    const errors = inspector.getErrors();
    expect(errors.callbackErrors).toEqual([]);
  });

  it("snapshot uses the engine frame while a controller is attached", async () => {
    const { inspector, scenes, engine } = setup();
    await scenes.push(new TestScene("game"));

    inspector.attachTimeController({
      isFrozen: true,
      freeze() {},
      thaw() {},
      stepFrames() {},
      setDelta() {},
    });
    for (let i = 0; i < 42; i++) engine.loop.tick(16);

    const snap = inspector.snapshot();
    expect(snap.frame).toBe(42);
  });

  it("records bus events only while the event log is enabled", () => {
    const { inspector, bus, engine } = setup();

    bus.emit("engine:started", undefined);
    expect(inspector.events.getLog()).toEqual([]);

    inspector.attachTimeController({
      isFrozen: true,
      freeze() {},
      thaw() {},
      stepFrames() {},
      setDelta() {},
    });
    for (let i = 0; i < 7; i++) engine.loop.tick(16);
    inspector.setEventLogEnabled(true);

    bus.emit("engine:started", undefined);

    expect(inspector.events.getLog()).toEqual([
      {
        frame: 7,
        source: "bus",
        type: "engine:started",
        payload: null,
      },
    ]);
  });

  it("logs a live engine object in a payload as a ref", async () => {
    const { inspector, scenes } = setup();
    inspector.setEventLogEnabled(true);
    const scene = new TestScene("game");
    await scenes.push(scene);
    const entity = scene.spawn("player");
    entity.add(new Health(80));

    const log = inspector.events.getLog();
    expect(
      log.find((entry) => entry.type === "entity:created")?.payload,
    ).toEqual({ entity: { id: entity.id, name: "player" } });
    expect(
      log.find(
        (entry) =>
          entry.type === "component:added" &&
          (entry.payload as { component: { component: string } }).component
            .component === "Health",
      )?.payload,
    ).toEqual({
      entity: { id: entity.id, name: "player" },
      component: { component: "Health" },
    });
    // The entity ref is what keeps its scene and the scene's internals out.
    expect(JSON.stringify(log)).not.toContain("_scene");
  });

  it("clones plain payload data and names any other class instance", async () => {
    const { inspector, scenes } = setup();
    inspector.setEventLogEnabled(true);
    const scene = new TestScene("game");
    await scenes.push(scene);
    inspector.attachSceneEventObserver(scene);
    const entity = scene.spawn("player");

    class Loot {
      constructor(readonly rarity: string) {}
    }
    const hit = defineEvent<Record<string, unknown>>("enemy:hit");
    entity.emit(hit, {
      at: new Vec2(12, -3),
      damage: { amount: 7, crit: true, tags: ["fire"] },
      drop: new Loot("rare"),
      slots: new Map(),
    });

    expect(
      inspector.events.getLog().find((entry) => entry.type === "enemy:hit"),
    ).toMatchObject({
      source: "entity",
      targetId: String(entity.id),
      payload: {
        at: { x: 12, y: -3 },
        damage: { amount: 7, crit: true, tags: ["fire"] },
        drop: { _type: "Loot" },
        slots: { _type: "Map" },
      },
    });
  });

  it("logs scene.emit as a scene event with no target", async () => {
    const { inspector, scenes, engine } = setup();
    inspector.attachTimeController({
      isFrozen: true,
      freeze() {},
      thaw() {},
      stepFrames() {},
      setDelta() {},
    });
    for (let i = 0; i < 3; i++) engine.loop.tick(16);
    inspector.setEventLogEnabled(true);
    const scene = new TestScene("game");
    await scenes.push(scene);
    inspector.attachSceneEventObserver(scene);

    const log = defineEvent<{ n: number }>("scene:log");
    scene.emit(log, { n: 1 });

    const entry = inspector.events.getLog().find((e) => e.type === "scene:log");
    expect(entry).toEqual({
      frame: 3,
      source: "scene",
      type: "scene:log",
      payload: { n: 1 },
    });
    expect(inspector.snapshotScene("game").events).toContainEqual(entry);
  });

  it("waitFor matches a scene emit by source", async () => {
    const { inspector, scenes } = setup();
    inspector.setEventLogEnabled(true);
    const scene = new TestScene("game");
    await scenes.push(scene);
    inspector.attachSceneEventObserver(scene);

    const log = defineEvent("scene:wait");
    scene.emit(log);

    await expect(
      inspector.events.waitFor("scene:wait", { source: "scene" }),
    ).resolves.toMatchObject({ source: "scene", type: "scene:wait" });

    const asEntity = inspector.events.waitFor("scene:wait", {
      source: "entity",
    });
    const pending = new Promise((resolve) =>
      setTimeout(() => resolve("pending"), 5),
    );
    await expect(Promise.race([asEntity, pending])).resolves.toBe("pending");
  });

  it("events.setEnabled/isEnabled mirror the internal toggle", () => {
    const { inspector } = setup();
    expect(inspector.events.isEnabled()).toBe(false);

    inspector.events.setEnabled(true);
    expect(inspector.events.isEnabled()).toBe(true);

    inspector.events.setEnabled(false);
    expect(inspector.events.isEnabled()).toBe(false);
  });

  it("getSceneStack entries carry the same id snapshotScene() accepts", async () => {
    const { inspector, scenes } = setup();
    await scenes.push(new TestScene("game"));

    const [entry] = inspector.getSceneStack();
    expect(entry?.id).toBeDefined();
    expect(inspector.snapshotScene(entry!.id).id).toBe(entry!.id);
  });

  describe("snapshotScene", () => {
    it("resolves by scene name", async () => {
      const { inspector, scenes } = setup();
      await scenes.push(new TestScene("game"));

      expect(inspector.snapshotScene("game").name).toBe("game");
    });

    it("falls back to id when no scene has that name", async () => {
      const { inspector, scenes } = setup();
      await scenes.push(new TestScene("game"));
      const id = inspector.snapshot().scenes[0]!.id;

      expect(inspector.snapshotScene(id).id).toBe(id);
    });

    it("throws when more than one active scene shares the name", async () => {
      const { inspector, scenes } = setup();
      await scenes.push(new TestScene("dup"));
      await scenes.push(new TestScene("dup"));

      expect(() => inspector.snapshotScene("dup")).toThrow(
        'Inspector.snapshotScene(): "dup" matches 2 active scenes; use the scene id from snapshot().scenes[].id instead.',
      );
    });

    it("throws for an unknown name or id", async () => {
      const { inspector, scenes } = setup();
      await scenes.push(new TestScene("game"));

      expect(() => inspector.snapshotScene("nope")).toThrow(
        'Inspector.snapshotScene(): unknown scene name or id "nope".',
      );
    });
  });

  describe("component state reflection", () => {
    class Cooldown extends Component {
      private _ready = false;
      _internalTimer = 5;

      get isReady(): boolean {
        return this._ready;
      }

      makeReady(): void {
        this._ready = true;
      }
    }

    class ThrowingGetter extends Component {
      get boom(): never {
        throw new Error("not attached yet");
      }
    }

    it("reflects a public getter", async () => {
      const { inspector, scenes } = setup();
      const scene = new TestScene("game");
      await scenes.push(scene);
      const e = scene.spawn("timer");
      const comp = new Cooldown();
      comp.makeReady();
      e.add(comp);

      const data = inspector.getComponentData("timer", "Cooldown") as Record<
        string,
        unknown
      >;
      expect(data["isReady"]).toBe(true);
      // Underscore-prefixed own fields stay excluded, getters included or not.
      expect(data["_internalTimer"]).toBeUndefined();

      const snapState = inspector.snapshot().scenes[0]?.entities[0]
        ?.components[0]?.state as Record<string, unknown>;
      expect(snapState["isReady"]).toBe(true);
    });

    it("reflects public component fields by default", async () => {
      const { inspector, scenes } = setup();
      const scene = new TestScene("game");
      await scenes.push(scene);
      const e = scene.spawn("player");
      e.add(new Health(30));

      const comp = inspector.snapshot().scenes[0]?.entities[0]?.components[0];
      expect(comp?.state).not.toBeNull();
      expect((comp?.state as Record<string, unknown>)["hp"]).toBe(30);
    });

    it("skips a getter that throws instead of failing the whole snapshot", async () => {
      const { inspector, scenes } = setup();
      const scene = new TestScene("game");
      await scenes.push(scene);
      const e = scene.spawn("broken");
      e.add(new ThrowingGetter());

      const data = inspector.getComponentData(
        "broken",
        "ThrowingGetter",
      ) as Record<string, unknown>;
      expect(data["boom"]).toBeUndefined();
    });

    it("summarizes class instances inside an array instead of dropping the field", async () => {
      // Mirrors a renderer component exposing an array of pixi display
      // objects: their `parent` back-references would make a deep copy
      // cyclic, so each instance is stored as the compact ref the event log
      // uses.
      class Node {
        parent: Node | null = null;
        children: Node[] = [];
        attach(child: Node): Node {
          child.parent = this;
          this.children.push(child);
          return child;
        }
      }
      class GlyphHolder extends Component {
        label = "still-here";
        private _root = new Node();
        get glyphs(): Node[] {
          return [this._root.attach(new Node())];
        }
      }

      const { inspector, scenes } = setup();
      const scene = new TestScene("game");
      await scenes.push(scene);
      scene.spawn("split").add(new GlyphHolder());

      const data = inspector.getComponentData("split", "GlyphHolder") as Record<
        string,
        unknown
      >;
      expect(data["glyphs"]).toEqual([{ _type: "Node" }]);
      expect(data["label"]).toBe("still-here");
      expect(data["enabled"]).toBe(true);
    });

    it("drops only the field whose plain-object graph is cyclic", async () => {
      class Ring extends Component {
        label = "still-here";
        loop: Record<string, unknown> = {};
        constructor() {
          super();
          this.loop["self"] = this.loop;
        }
      }

      const { inspector, scenes } = setup();
      const scene = new TestScene("game");
      await scenes.push(scene);
      scene.spawn("ring").add(new Ring());

      const data = inspector.getComponentData("ring", "Ring") as Record<
        string,
        unknown
      >;
      expect("loop" in data).toBe(false);
      expect(data["label"]).toBe("still-here");
    });

    it("reflects Vec2 fields and getters as { x, y } and leaves undefined out", async () => {
      class Mover extends Component {
        velocity = new Vec2(3, 4);
        maybe: string | undefined = undefined;
        get heading(): Vec2 {
          return Vec2.RIGHT;
        }
      }

      const { inspector, scenes } = setup();
      const scene = new TestScene("game");
      await scenes.push(scene);
      scene.spawn("ship").add(new Mover());

      const data = inspector.getComponentData("ship", "Mover") as Record<
        string,
        unknown
      >;
      expect(data["velocity"]).toEqual({ x: 3, y: 4 });
      expect(data["heading"]).toEqual({ x: 1, y: 0 });
      expect("maybe" in data).toBe(false);
    });

    it("summarizes engine objects nested inside a plain-object field", async () => {
      class Tracker extends Component {
        target: { entity: unknown; slot: number } | null = null;
      }

      const { inspector, scenes } = setup();
      const scene = new TestScene("game");
      await scenes.push(scene);
      const enemy = scene.spawn("enemy");
      const tracker = scene.spawn("turret").add(new Tracker());
      tracker.target = { entity: enemy, slot: 2 };

      const data = inspector.getComponentData("turret", "Tracker") as Record<
        string,
        unknown
      >;
      // Same compact ref the event log stores, instead of a deep copy of the
      // entity and everything reachable from it.
      expect(data["target"]).toEqual({
        entity: { id: enemy.id, name: "enemy" },
        slot: 2,
      });
    });

    it("skips keys listed in static inspectExclude, merged down the class chain", async () => {
      class Bulk extends Component {
        static inspectExclude = ["grid"];
        grid = [1, 2, 3];
        label = "bulk";
      }
      class BulkChild extends Bulk {
        static inspectExclude = ["extra"];
        extra = "hidden";
        get derived(): string {
          return "shown";
        }
      }

      const { inspector, scenes } = setup();
      const scene = new TestScene("game");
      await scenes.push(scene);
      scene.spawn("map").add(new BulkChild());

      const data = inspector.getComponentData("map", "BulkChild") as Record<
        string,
        unknown
      >;
      expect("grid" in data).toBe(false);
      expect("extra" in data).toBe(false);
      expect(data["label"]).toBe("bulk");
      expect(data["derived"]).toBe("shown");
    });

    it("skips fields declared with sibling() or service()", async () => {
      class Other extends Component {}
      class WithLazyRefs extends Component {
        readonly other = this.sibling(Other);
        readonly bus = this.service(EventBusKey);
        label = "lazy";
        sceneBus?: object;
        onAdd(): void {
          this.sceneBus = this.scene.service(EventBusKey);
        }
      }

      const { inspector, scenes } = setup();
      const scene = new TestScene("game");
      await scenes.push(scene);
      const e = scene.spawn("host");
      e.add(new Other());
      e.add(new WithLazyRefs());

      const data = inspector.getComponentData("host", "WithLazyRefs") as Record<
        string,
        unknown
      >;
      expect("other" in data).toBe(false);
      expect("bus" in data).toBe(false);
      expect("sceneBus" in data).toBe(false);
      expect(data["label"]).toBe("lazy");
    });
  });

  describe("time.isAdvancing", () => {
    it("is false before the game loop has ever ticked", () => {
      const { inspector } = setup();
      expect(inspector.time.isAdvancing()).toBe(false);
    });

    it("is true within the window right after a real tick", () => {
      const { inspector, engine } = setup();
      engine.loop.setCallbacks({
        earlyUpdate() {},
        fixedUpdate() {},
        update() {},
        lateUpdate() {},
        render() {},
        endOfFrame() {},
      });
      engine.loop.start();
      engine.loop.tick(16);

      expect(inspector.time.isAdvancing()).toBe(true);
      // A negative window can never be satisfied by a non-negative elapsed
      // time — deterministic false without depending on real clock precision.
      expect(inspector.time.isAdvancing(-1)).toBe(false);
    });
  });

  describe("time.stepUntil / time.stepAsync", () => {
    function fakeController(
      loop: GameLoop,
      onStep: (count: number, dtMs?: number) => void,
    ) {
      return {
        isFrozen: true,
        freeze() {},
        thaw() {},
        stepFrames: (count: number, dtMs?: number) => {
          for (let i = 0; i < count; i++) loop.tick(dtMs ?? 16);
          onStep(count, dtMs);
        },
        setDelta() {},
      };
    }

    it("stepUntil resolves 0 without stepping if the predicate is already true", async () => {
      const { inspector, engine } = setup();
      const onStep = vi.fn();
      inspector.attachTimeController(fakeController(engine.loop, onStep));

      await expect(inspector.time.stepUntil(() => true)).resolves.toBe(0);
      expect(onStep).not.toHaveBeenCalled();
    });

    it("advances frame-by-frame, yielding a macrotask so a microtask-deferred change is observed", async () => {
      const { inspector, engine } = setup();
      let transitionSettled = false;
      inspector.attachTimeController(
        fakeController(engine.loop, (count) => {
          expect(count).toBe(1);
          // Mirrors a SceneManager transition that resolves in a microtask
          // rather than synchronously within stepFrames().
          Promise.resolve().then(() => {
            transitionSettled = true;
          });
        }),
      );

      const frames = await inspector.time.stepUntil(() => transitionSettled);

      expect(frames).toBe(1);
      expect(transitionSettled).toBe(true);
    });

    it("throws once maxFrames is reached without the predicate becoming true", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(fakeController(engine.loop, () => {}));

      await expect(
        inspector.time.stepUntil(() => false, { maxFrames: 3 }),
      ).rejects.toThrow(
        "Inspector.time.stepUntil(): predicate still false after 3 frames.",
      );
    });

    it("stepAsync advances a fixed frame count, passing dtMs through each step", async () => {
      const { inspector, engine } = setup();
      const dts: Array<number | undefined> = [];
      let frame = 0;
      inspector.attachTimeController(
        fakeController(engine.loop, (count, dtMs) => {
          frame += count;
          dts.push(dtMs);
        }),
      );

      await inspector.time.stepAsync(2, { dtMs: 32 });

      expect(frame).toBe(2);
      expect(dts).toEqual([32, 32]);
    });

    it("rejects a non-positive or non-finite dtMs without stepping", async () => {
      const { inspector, engine } = setup();
      const onStep = vi.fn();
      inspector.attachTimeController(fakeController(engine.loop, onStep));

      await expect(
        inspector.time.stepUntil(() => false, { dtMs: -1 }),
      ).rejects.toThrow(
        "Inspector.time.stepUntil(dtMs) requires a positive number.",
      );
      await expect(
        inspector.time.stepAsync(1, { dtMs: Number.NaN }),
      ).rejects.toThrow(
        "Inspector.time.stepAsync(dtMs) requires a positive number.",
      );
      expect(onStep).not.toHaveBeenCalled();
    });
  });

  describe("drive", () => {
    const InputManagerRuntimeKey = new ServiceKey<FakeInput>("inputManager");

    interface FakeInput {
      fireKeyDown(code: string): void;
      fireKeyUp(code: string): void;
      firePointerMove(x: number, y: number): void;
      firePointerDown(button?: 0 | 1 | 2): void;
      firePointerUp(button?: 0 | 1 | 2): void;
      fireGamepadButton(code: string, pressed: boolean): void;
      fireGamepadAxis(side: string, value: number): void;
      fireAction(name: string): void;
      clearAll(): void;
      snapshotState(): unknown;
    }

    /**
     * Records what a drive did, in order, so ordering can be asserted, and
     * tracks held keys so `snapshotState().keys` reports them for real —
     * what the `state`/`whileHolding` tests below read.
     */
    function fakeInput(log: string[]): FakeInput {
      const heldKeys = new Set<string>();
      return {
        fireKeyDown: (code) => {
          heldKeys.add(code);
          log.push(`down:${code}`);
        },
        fireKeyUp: (code) => {
          heldKeys.delete(code);
          log.push(`up:${code}`);
        },
        firePointerMove: () => log.push("pointerMove"),
        firePointerDown: () => log.push("pointerDown"),
        firePointerUp: () => log.push("pointerUp"),
        fireGamepadButton: () => log.push("padButton"),
        fireGamepadAxis: () => log.push("padAxis"),
        fireAction: (name) => log.push(`action:${name}`),
        clearAll: () => {
          heldKeys.clear();
          log.push("clearAll");
        },
        snapshotState: () => ({
          keys: [...heldKeys],
          actions: [],
          mouse: { x: 0, y: 0, buttons: [], down: false },
          pointers: [],
          gamepad: { buttons: [], axes: [] },
        }),
      };
    }

    /** A clock whose frozen state actually moves, so restore can be asserted. */
    function driveController(
      loop: GameLoop,
      log: string[],
      onStep?: (count: number, dtMs?: number) => void,
    ) {
      const controller = {
        isFrozen: false,
        freeze() {
          controller.isFrozen = true;
          log.push("freeze");
        },
        thaw() {
          controller.isFrozen = false;
          log.push("thaw");
        },
        stepFrames(count: number, dtMs?: number) {
          for (let i = 0; i < count; i++) loop.tick(dtMs ?? 16);
          log.push("step");
          onStep?.(count, dtMs);
        },
        setDelta() {},
      };
      return controller;
    }

    it("freezes a running clock for the drive and thaws it afterwards", async () => {
      const { inspector, engine } = setup();
      const log: string[] = [];
      const controller = driveController(engine.loop, log);
      inspector.attachTimeController(controller);

      const result = await inspector.drive(async ({ step }) => {
        expect(controller.isFrozen).toBe(true);
        await step(2);
        return "done";
      });

      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value).toBe("done");
      expect(result.framesUsed).toBe(2);
      expect(controller.isFrozen).toBe(false);
      expect(log).toEqual(["freeze", "step", "step", "thaw"]);
    });

    it("leaves an already-frozen clock frozen", async () => {
      const { inspector, engine } = setup();
      const log: string[] = [];
      const controller = driveController(engine.loop, log);
      controller.isFrozen = true;
      inspector.attachTimeController(controller);

      await inspector.drive(async ({ step }) => {
        await step(1);
      });

      expect(controller.isFrozen).toBe(true);
      expect(log).toEqual(["step"]);
    });

    it("releases synthetic input after the drive, even when the callback threw", async () => {
      const { inspector, engine, ctx } = setup();
      const log: string[] = [];
      const controller = driveController(engine.loop, log);
      inspector.attachTimeController(controller);
      ctx.register(InputManagerRuntimeKey, fakeInput(log));

      const result = await inspector.drive(({ input }) => {
        input.keyDown("KeyD");
        throw new Error("probe gave up");
      });

      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toBe("probe gave up");
      expect(log).toEqual(["freeze", "down:KeyD", "clearAll", "thaw"]);
      expect(controller.isFrozen).toBe(false);
    });

    it.each([
      ["none", false],
      ["last", false],
      ["none", true],
      ["last", true],
    ] as const)(
      "keeps %s drawing policy through input cleanup (throws: %s)",
      async (render, throws) => {
        const { inspector, engine, ctx } = setup();
        const log: string[] = [];
        const controller = Object.assign(driveController(engine.loop, log), {
          drawingEnabled: true,
          renderFrame: vi.fn(() => log.push("draw")),
        });
        inspector.attachTimeController(controller);
        const input = fakeInput(log);
        const clear = input.clearAll;
        input.clearAll = () => {
          expect(controller.drawingEnabled).toBe(false);
          clear();
          if (throws) throw new Error("release failed");
        };
        ctx.register(InputManagerRuntimeKey, input);
        const run = inspector.drive(
          async ({ input, step }) => {
            input.keyDown("KeyD");
            await step();
          },
          { render },
        );
        if (throws) await expect(run).rejects.toThrow("release failed");
        else await expect(run).resolves.toMatchObject({ ok: true });
        expect(controller.renderFrame).toHaveBeenCalledTimes(
          render === "last" && !throws ? 1 : 0,
        );
        if (render === "last" && !throws)
          expect(log.indexOf("draw")).toBeGreaterThan(log.indexOf("clearAll"));
        expect(controller.drawingEnabled).toBe(true);
        expect(controller.isFrozen).toBe(throws);
        expect(inspector.time.isOwned()).toBe(throws);
      },
    );

    it("hands the pointer verbs to the callback unchanged", async () => {
      const { inspector, engine } = setup();
      const controller = driveController(engine.loop, []);
      inspector.attachTimeController(controller);

      let seen: unknown;
      const result = await inspector.drive(({ pointer }) => {
        seen = pointer;
      });

      expect(result.ok).toBe(true);
      // Same object, so a drive reaches the game's menus the way the lab's
      // own context does. Dispatching spends no frame, so nothing wraps it.
      expect(seen).toBe(inspector.pointer);
    });

    it("holds a key across frames and releases it after the frames are issued", async () => {
      const { inspector, engine, ctx } = setup();
      const log: string[] = [];
      let settledMidStep = false;
      const controller = driveController(engine.loop, log, () => {
        // A scene transition resolves in a microtask rather than inside
        // stepFrames; the drive's frames yield a macrotask, so it settles
        // before the key is released.
        void Promise.resolve().then(() => {
          settledMidStep = true;
          log.push("microtask");
        });
      });
      inspector.attachTimeController(controller);
      ctx.register(InputManagerRuntimeKey, fakeInput(log));

      await inspector.drive(async ({ input }) => {
        await input.hold("Space", 2);
      });

      expect(settledMidStep).toBe(true);
      expect(log).toEqual([
        "freeze",
        "down:Space",
        "step",
        "microtask",
        "step",
        "microtask",
        "up:Space",
        "clearAll",
        "thaw",
      ]);
    });

    it("fires an action once per frame", async () => {
      const { inspector, engine, ctx } = setup();
      const log: string[] = [];
      inspector.attachTimeController(driveController(engine.loop, log));
      ctx.register(InputManagerRuntimeKey, fakeInput(log));

      await inspector.drive(async ({ input }) => {
        await input.fireAction("jump", 2);
      });

      expect(log.filter((entry) => entry === "action:jump")).toHaveLength(2);
    });

    it("reports the frames until() took, and its exhaustion as a failed drive", async () => {
      const { inspector, engine } = setup();
      const log: string[] = [];
      let stepped = 0;
      inspector.attachTimeController(
        driveController(engine.loop, log, () => {
          stepped++;
        }),
      );

      const reached = await inspector.drive(({ until }) =>
        until(() => stepped >= 3, { maxFrames: 10 }),
      );
      expect(reached.ok).toBe(true);
      if (reached.ok) expect(reached.value).toBe(3);

      const exhausted = await inspector.drive(async ({ until }) => {
        await until(() => false, { maxFrames: 3 });
      });
      expect(exhausted.ok).toBe(false);
      if (!exhausted.ok) {
        expect(exhausted.error).toContain("still false after 3 frames");
      }
    });

    it("throws from the call itself when DebugPlugin is not active", () => {
      const { inspector } = setup();

      expect(() => inspector.drive(() => undefined)).toThrow(
        "Inspector.time requires DebugPlugin to be active.",
      );
    });

    it("stops cleanup with the clock frozen and owned when releasing input throws", async () => {
      const { inspector, engine, ctx } = setup();
      const log: string[] = [];
      const controller = driveController(engine.loop, log);
      inspector.attachTimeController(controller);
      const input = fakeInput(log);
      // A game key-up listener that throws reaches clearAll through the
      // engine's error boundary, which reports and rethrows.
      input.clearAll = () => {
        log.push("clearAll");
        throw new Error("key-up listener failed");
      };
      ctx.register(InputManagerRuntimeKey, input);

      await expect(
        inspector.drive(({ input: driveInput }) => {
          driveInput.keyDown("KeyD");
        }),
      ).rejects.toThrow("key-up listener failed");

      expect(controller.isFrozen).toBe(true);
      expect(inspector.time.isOwned()).toBe(true);
      expect(log).toEqual(["freeze", "down:KeyD", "clearAll"]);
      expect(() => inspector.drive(() => undefined)).toThrow("already owned");
    });

    it("refuses a second drive while one is in flight", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));

      let inner: unknown;
      const outer = await inspector.drive(async ({ step }) => {
        try {
          await inspector.drive(() => undefined);
        } catch (error) {
          inner = error;
        }
        await step(1);
      });

      expect(outer.ok).toBe(true);
      expect((inner as Error).message).toContain("already owned");
      // The guard clears, so the next drive runs.
      await expect(inspector.drive(() => "after")).resolves.toMatchObject({
        ok: true,
        value: "after",
      });
    });

    it("holds the guard until the clock is restored, so a key-up listener cannot nest a drive", async () => {
      const { inspector, engine, ctx } = setup();
      const log: string[] = [];
      const controller = driveController(engine.loop, log);
      inspector.attachTimeController(controller);
      const input = fakeInput(log);
      let nested: unknown;
      // A game key-up listener that reaches for the Inspector during the
      // release the drive itself issues.
      input.clearAll = () => {
        log.push("clearAll");
        try {
          void inspector.drive(() => undefined);
        } catch (error) {
          nested = error;
        }
      };
      ctx.register(InputManagerRuntimeKey, input);

      await inspector.drive(({ input: driveInput }) => {
        driveInput.keyDown("KeyD");
      });

      expect((nested as Error).message).toContain("already owned");
      expect(controller.isFrozen).toBe(false);
    });

    it("passes dtMs through step and until to the clock", async () => {
      const { inspector, engine } = setup();
      const dts: Array<number | undefined> = [];
      let frames = 0;
      inspector.attachTimeController(
        driveController(engine.loop, [], (_count, dtMs) => {
          frames++;
          dts.push(dtMs);
        }),
      );

      await inspector.drive(async ({ step, until }) => {
        await step(2, { dtMs: 32 });
        await until(() => frames >= 3, { dtMs: 8 });
      });

      expect(dts).toEqual([32, 32, 8]);
    });

    it("reports frames and duration on a failed drive too", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));

      const result = await inspector.drive(async ({ step }) => {
        await step(4);
        throw new Error("gave up late");
      });

      expect(result.ok).toBe(false);
      expect(result.framesUsed).toBe(4);
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
      expect(result.captures).toEqual([]);
    });

    it("hands the callback the inspector's own event log", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));

      const result = await inspector.drive(
        ({ events }) => events === inspector.events,
      );

      expect(result).toMatchObject({ ok: true, value: true });
    });

    it("collects captures the drive asked for", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));
      const dataUrl = "data:image/png;base64,AAAA";
      vi.spyOn(inspector.capture, "dataURL").mockResolvedValue(dataUrl);

      const result = await inspector.drive(async ({ capture }) => {
        await capture("before");
        await capture();
      });

      expect(result.captures).toEqual([
        { label: "before", dataUrl },
        { label: undefined, dataUrl },
      ]);
    });

    it("reports framesUsed live for lease-bound steps", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));

      const seen: number[] = [];
      await inspector.drive(async (ctx) => {
        await ctx.step(2);
        seen.push(ctx.framesUsed);
        await ctx.step(3);
        seen.push(ctx.framesUsed);
      });

      expect(seen).toEqual([2, 5]);
    });

    it("whileHolding nests: the inner release leaves the outer key held", async () => {
      const { inspector, engine, ctx } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));
      ctx.register(InputManagerRuntimeKey, fakeInput([]));

      let midRunKeys: string[] | undefined;
      await inspector.drive(async ({ input }) => {
        await input.whileHolding(["KeyA"], async () => {
          await input.whileHolding(["KeyB"], async () => {});
          midRunKeys = [...inspector.getInputState().keys];
        });
      });

      expect(midRunKeys).toEqual(["KeyA"]);
    });

    it("whileHolding resolves with what its callback returned", async () => {
      const { inspector, engine, ctx } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));
      ctx.register(InputManagerRuntimeKey, fakeInput([]));

      const run = await inspector.drive(async ({ input, until }) =>
        // The callback returns a value, so the hold has to pass it through
        // rather than force a `Promise<void>` wrapper at every call site.
        input.whileHolding(["KeyD"], () => until(() => true)),
      );

      expect(run).toMatchObject({ ok: true, value: 0 });
    });

    it("whileHolding leaves a code the caller already holds down when it returns", async () => {
      const { inspector, engine, ctx } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));
      ctx.register(InputManagerRuntimeKey, fakeInput([]));

      let insideKeys: string[] | undefined;
      let afterInnerKeys: string[] | undefined;
      await inspector.drive(async ({ input }) => {
        await input.whileHolding(["KeyD"], async () => {
          await input.whileHolding(["KeyD", "Space"], async () => {
            insideKeys = [...inspector.getInputState().keys].sort();
          });
          afterInnerKeys = [...inspector.getInputState().keys];
        });
      });

      expect(insideKeys).toEqual(["KeyD", "Space"]);
      // The inner call repeated "KeyD", so it is the outer call's to release.
      expect(afterInnerKeys).toEqual(["KeyD"]);
    });

    it("whileHolding releases exactly its own codes when fn throws, leaving other held keys alone", async () => {
      const { inspector, engine, ctx } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));
      ctx.register(InputManagerRuntimeKey, fakeInput([]));

      let keysAfterThrow: string[] | undefined;
      const result = await inspector.drive(async ({ input }) => {
        input.keyDown("KeyA");
        await expect(
          input.whileHolding(["KeyB"], async () => {
            throw new Error("maneuver failed");
          }),
        ).rejects.toThrow("maneuver failed");
        keysAfterThrow = [...inspector.getInputState().keys];
      });

      expect(result.ok).toBe(true);
      expect(keysAfterThrow).toEqual(["KeyA"]);
    });

    it("rejects a maxFrames that is not a non-negative integer or Infinity", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));

      for (const bad of [Number.NaN, -1, 1.5]) {
        expect(() =>
          inspector.drive(async () => {}, { maxFrames: bad }),
        ).toThrow("maxFrames must be a non-negative integer or Infinity");
      }
      // Infinity disables the budget on purpose, so it has to be accepted.
      await expect(
        inspector.drive(async () => {}, {
          maxFrames: Number.POSITIVE_INFINITY,
        }),
      ).resolves.toMatchObject({ ok: true });
    });

    it("ends a run that exceeds its frame budget with timedOut: true and framesUsed equal to the budget", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));

      const result = await inspector.drive(
        async ({ step }) => {
          for (;;) {
            await step(1);
          }
        },
        { maxFrames: 5 },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.timedOut).toBe(true);
        expect(result.framesUsed).toBe(5);
      }
    });

    it("reports timedOut: false when the callback throws for its own reason", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));

      const result = await inspector.drive(
        async () => {
          throw new Error("probe gave up");
        },
        { maxFrames: 5 },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.timedOut).toBe(false);
        expect(result.error).toBe("probe gave up");
      }
    });

    it("applies the default 10,000-frame budget when maxFrames is omitted", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));

      const result = await inspector.drive(async ({ step }) => {
        // A single synchronous jump, so the test does not issue 10,000 real
        // macrotask-yielding frames to reach the default.
        for (let i = 0; i < 10_000; i++) engine.loop.tick(0);
        await step(1);
      });

      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.timedOut).toBe(true);
    });

    it("never times out when maxFrames is Infinity", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));

      const result = await inspector.drive(
        async ({ step }) => {
          for (let i = 0; i < 50_000; i++) engine.loop.tick(0);
          await step(1);
        },
        { maxFrames: Infinity },
      );

      expect(result.ok).toBe(true);
    });

    it("captures state.keys before cleanup releases them", async () => {
      const { inspector, engine, ctx } = setup();
      const log: string[] = [];
      inspector.attachTimeController(driveController(engine.loop, log));
      ctx.register(InputManagerRuntimeKey, fakeInput(log));

      const result = await inspector.drive(({ input }) => {
        input.keyDown("KeyD");
      });

      expect(result.ok).toBe(true);
      expect(result.state.keys).toEqual(["KeyD"]);
      // Cleanup still ran, releasing it after the read.
      expect(log).toContain("clearAll");
    });

    it("reports the scene stack on state.scenes", async () => {
      const { inspector, engine } = setup();
      inspector.attachTimeController(driveController(engine.loop, []));

      const result = await inspector.drive(() => undefined);

      expect(result.state.scenes).toEqual(inspector.getSceneStack());
    });
  });
});

// A fake graphical component + a registered contributor that reads it. Mirrors
// how the renderer publishes its facet: core knows nothing about "render"; the
// contributor owns the namespace and the duck-typing. No Pixi / renderer dep.
class FakeRenderComponent extends Component {
  readonly kind = "fake";

  constructor(
    readonly facet: {
      bounds: { x: number; y: number; width: number; height: number } | null;
      visible: boolean;
      glyphs?: Array<{ visible: boolean }>;
    },
  ) {
    super();
  }
  inspectRender() {
    return this.facet;
  }
}

class ThrowingRenderComponent extends Component {
  readonly kind = "throws";

  inspectRender(): never {
    throw new Error("display object not parented");
  }
}

interface RenderInspectableLike {
  inspectRender(): unknown;
}

// The contributor under test — the renderer ships an equivalent. The Inspector
// stays agnostic: it just calls `inspectComponent` per component and surfaces
// `inspectEntity`'s pick at the entity level, attaching results under `facets`.
const renderFacetContributor: InspectorFacetContributor = {
  namespace: "render",
  inspectComponent(component) {
    const hook = (component as Partial<RenderInspectableLike>).inspectRender;
    return typeof hook === "function" ? hook.call(component) : undefined;
  },
  inspectEntity(facets) {
    return facets.find((facet) => facet != null);
  },
};

describe("Inspector facet contributors", () => {
  it("attaches a namespaced facet from a registered contributor", async () => {
    const { inspector, scenes } = setup();
    inspector.registerFacetContributor(renderFacetContributor);
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("sprite");
    e.add(new Transform({ position: new Vec2(100, 50) }));
    e.add(
      new FakeRenderComponent({
        bounds: { x: 90, y: 40, width: 20, height: 20 },
        visible: true,
      }),
    );

    const entity = inspector
      .snapshot()
      .scenes[0]?.entities.find((candidate) => candidate.id === String(e.id));
    expect(entity?.facets?.["render"]).toEqual({
      bounds: { x: 90, y: 40, width: 20, height: 20 },
      visible: true,
    });
    const comp = entity?.components.find(
      (c) => c.type === "FakeRenderComponent",
    );
    expect(comp?.facets?.["render"]).toEqual({
      bounds: { x: 90, y: 40, width: 20, height: 20 },
      visible: true,
    });
  });

  it("passes a contributor's arbitrary payload through unchanged", async () => {
    const { inspector, scenes } = setup();
    inspector.registerFacetContributor(renderFacetContributor);
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("split");
    e.add(new Transform());
    e.add(
      new FakeRenderComponent({
        bounds: { x: 0, y: 0, width: 30, height: 10 },
        visible: true,
        glyphs: [{ visible: true }, { visible: true }, { visible: false }],
      }),
    );

    // The facet payload is opaque to core — extra keys like `glyphs` ride
    // through untouched, which is what lets a renderer publish richer state.
    const entity = inspector.snapshot().scenes[0]?.entities[0];
    const render = entity?.facets?.["render"] as
      | { glyphs?: Array<{ visible: boolean }> }
      | undefined;
    expect(render?.glyphs).toEqual([
      { visible: true },
      { visible: true },
      { visible: false },
    ]);
  });

  it("leaves facets undefined when no contributor is registered", async () => {
    const { inspector, scenes } = setup();
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("sprite");
    e.add(new Transform());
    e.add(
      new FakeRenderComponent({
        bounds: { x: 0, y: 0, width: 4, height: 4 },
        visible: true,
      }),
    );

    // Core never reaches into components on its own — without a contributor the
    // facet seam is dormant and no `facets` key appears.
    const entity = inspector.snapshot().scenes[0]?.entities[0];
    expect(entity?.facets).toBeUndefined();
    const comp = entity?.components.find(
      (c) => c.type === "FakeRenderComponent",
    );
    expect(comp?.facets).toBeUndefined();
  });

  it("omits the facet for a component the contributor declines", async () => {
    const { inspector, scenes } = setup();
    inspector.registerFacetContributor(renderFacetContributor);
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("plain");
    e.add(new Transform());
    e.add(new Health(42));

    const entity = inspector.snapshot().scenes[0]?.entities[0];
    expect(entity?.facets).toBeUndefined();
    const comp = entity?.components.find((c) => c.type === "Health");
    expect(comp?.facets).toBeUndefined();
  });

  it("tolerates a contributor whose inspectComponent throws", async () => {
    const { inspector, scenes } = setup();
    inspector.registerFacetContributor(renderFacetContributor);
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("broken");
    e.add(new Transform());
    e.add(new ThrowingRenderComponent());

    const entity = inspector.snapshot().scenes[0]?.entities[0];
    expect(entity?.facets).toBeUndefined();
    const comp = entity?.components.find(
      (c) => c.type === "ThrowingRenderComponent",
    );
    // Reflected component state is still captured; only the facet is omitted.
    expect(comp?.state).toMatchObject({ kind: "throws" });
    expect(comp?.facets).toBeUndefined();
  });

  it("surfaces the contributor's entity-level pick (first-added component)", async () => {
    const { inspector, scenes } = setup();
    inspector.registerFacetContributor(renderFacetContributor);
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("multi");
    e.add(new Transform());
    // Insertion order — NOT class-name order — feeds `inspectEntity`. `Zeta` is
    // added first but sorts last alphabetically; `Alpha` is added second but
    // sorts first. The entity facet must mirror `Zeta` (the first painted
    // component), proving the contributor sees insertion order, not the
    // alphabetical sort applied to `components`.
    class Zeta extends FakeRenderComponent {}
    class Alpha extends FakeRenderComponent {}
    e.add(
      new Zeta({ bounds: { x: 5, y: 5, width: 1, height: 1 }, visible: false }),
    );
    e.add(
      new Alpha({ bounds: { x: 0, y: 0, width: 2, height: 2 }, visible: true }),
    );

    const entity = inspector.snapshot().scenes[0]?.entities[0];
    expect(entity?.facets?.["render"]).toEqual({
      bounds: { x: 5, y: 5, width: 1, height: 1 },
      visible: false,
    });
    // The `components` array itself stays alphabetically sorted for stable
    // snapshot output, independent of the insertion-order pick above.
    expect(entity?.components.map((c) => c.type)).toEqual([
      "Alpha",
      "Transform",
      "Zeta",
    ]);
  });

  it("stops contributing after the unregister handle is called", async () => {
    const { inspector, scenes } = setup();
    const unregister = inspector.registerFacetContributor(
      renderFacetContributor,
    );
    const scene = new TestScene("game");
    await scenes.push(scene);
    const e = scene.spawn("sprite");
    e.add(new Transform());
    e.add(
      new FakeRenderComponent({
        bounds: { x: 0, y: 0, width: 4, height: 4 },
        visible: true,
      }),
    );

    expect(
      inspector.snapshot().scenes[0]?.entities[0]?.facets?.["render"],
    ).toBeDefined();

    unregister();

    expect(inspector.snapshot().scenes[0]?.entities[0]?.facets).toBeUndefined();
  });
});

describe("targeted component facets", () => {
  it("uses the registered contributor without reflecting state or running other contributors", () => {
    const { inspector } = setup();
    const component = new Health(10);
    const unrelated = vi.fn(() => ({ ignored: true }));
    const getter = vi.fn(() => {
      throw new Error("not snapshotting state");
    });
    Object.defineProperty(component, "unrelatedState", { get: getter });
    inspector.registerFacetContributor({
      namespace: "other",
      inspectComponent: unrelated,
    });
    inspector.registerFacetContributor({
      namespace: "health",
      inspectComponent: (candidate) =>
        candidate instanceof Health ? { hp: candidate.hp } : undefined,
    });
    expect(inspector.getComponentFacet(component, "health")).toEqual({
      hp: 10,
    });
    component.hp = 20;
    expect(inspector.getComponentFacet(component, "health")).toEqual({
      hp: 20,
    });
    expect(unrelated).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });

  it("shares snapshot omission and registration lifetime rules", () => {
    const { inspector } = setup();
    const component = new Health();
    expect(inspector.getComponentFacet(component, "example")).toBeUndefined();
    const old = inspector.registerFacetContributor({
      namespace: "example",
      inspectComponent: () => ({ value: 1 }),
    });
    const current = inspector.registerFacetContributor({
      namespace: "example",
      inspectComponent: () => ({ value: 2 }),
    });
    old();
    expect(inspector.getComponentFacet(component, "example")).toEqual({
      value: 2,
    });
    current();
    expect(inspector.getComponentFacet(component, "example")).toBeUndefined();
    for (const inspectComponent of [
      () => null,
      () => undefined,
      () => {
        throw new Error("unavailable");
      },
    ]) {
      inspector.registerFacetContributor({
        namespace: "example",
        inspectComponent,
      });
      expect(inspector.getComponentFacet(component, "example")).toBeUndefined();
    }
  });
});

/** One event the Inspector asked the renderer adapter to deliver. */
interface DispatchedPointer {
  type: string;
  point: { x: number; y: number };
  button: 0 | 1 | 2 | undefined;
}

/**
 * A surface holding one button, with a renderer adapter that models a canvas
 * at twice virtual size behind a 40 x 20 letterbox bar. The button's container
 * sits at canvas (440, 320), which is virtual (200, 150); its 60 x 30 box
 * centres on virtual (230, 165).
 */
async function pointerSetup(opts?: {
  omitCanvasToVirtual?: boolean;
  omitDispatch?: boolean;
  buttonHasContainer?: boolean;
  buttonScale?: number;
  buttonScaleY?: number;
  buttonRotation?: number;
  secondSurface?: boolean;
}) {
  const base = setup();
  const scene = new TestScene("game");
  await base.scenes.push(scene);

  const button = fakeUIElement({
    type: "UIButton",
    layout: { left: 20, top: 10, width: 60, height: 30 },
    ...(opts?.buttonHasContainer === false
      ? {}
      : {
          origin: { x: 440, y: 320 },
          scale: opts?.buttonScale ?? 2,
          ...(opts?.buttonScaleY === undefined
            ? {}
            : { scaleY: opts.buttonScaleY }),
          ...(opts?.buttonRotation === undefined
            ? {}
            : { rotation: opts.buttonRotation }),
        }),
  });
  const rootElement = fakeUIElement({
    type: "UIPanel",
    layout: { left: 0, top: 0, width: 200, height: 100 },
    origin: { x: 400, y: 300 },
    scale: 2,
    children: [button],
  });
  class UISurface extends Component {
    constructor(readonly root: FakeUIElement) {
      super();
    }
  }
  const entity = scene.spawn("hud");
  entity.add(new UISurface(rootElement));
  const surfaceId = `entity-${entity.id}:UISurface:0`;
  const buttonId = `${surfaceId}/0`;

  if (opts?.secondSurface) {
    scene.spawn("menu").add(
      new UISurface(
        fakeUIElement({
          type: "UIPanel",
          layout: { left: 0, top: 0, width: 40, height: 40 },
          origin: { x: 100, y: 100 },
        }),
      ),
    );
  }

  const dispatched: DispatchedPointer[] = [];
  const hitTestUIPath = vi.fn(
    (): { path: readonly object[]; consumed: boolean } | null => ({
      path: [button.displayObject].filter(
        (container) => container !== undefined,
      ),
      consumed: true,
    }),
  );
  const adapter = {
    canvas: {},
    ...(opts?.omitCanvasToVirtual
      ? {}
      : {
          canvasToVirtual: (x: number, y: number) => ({
            x: (x - 40) / 2,
            y: (y - 20) / 2,
          }),
        }),
    hitTestUIPath,
    ...(opts?.omitDispatch
      ? {}
      : {
          dispatchPointerEvent: (
            type: string,
            point: { x: number; y: number },
            button?: 0 | 1 | 2,
          ) => {
            dispatched.push({ type, point: { ...point }, button });
          },
        }),
  };
  base.ctx.register(RendererAdapterKey, adapter as unknown as RendererAdapter);

  return {
    ...base,
    button,
    rootElement,
    surfaceId,
    buttonId,
    dispatched,
    hitTestUIPath,
  };
}

describe("Inspector.pointer", () => {
  it("aims a node id at the centre of its virtual-space bounds", async () => {
    const { inspector, buttonId, dispatched, hitTestUIPath } =
      await pointerSetup();

    const hit = inspector.pointer.click(buttonId);

    // Canvas (440, 320) is virtual (200, 150); the 60 x 30 box centres 30 x 15
    // further in. Reading the bounds in canvas pixels would aim at (440, 320).
    expect(hit.point).toEqual({ x: 230, y: 165 });
    expect(hitTestUIPath).toHaveBeenCalledWith(230, 165);
    expect(dispatched).toEqual([
      { type: "down", point: { x: 230, y: 165 }, button: 0 },
      { type: "up", point: { x: 230, y: 165 }, button: 0 },
    ]);
  });

  it("rejects a mouse button the DOM does not number", async () => {
    const { inspector, buttonId, dispatched } = await pointerSetup();
    const unnumbered = 3 as unknown as 0;

    expect(() =>
      inspector.pointer.down(buttonId, { button: unnumbered }),
    ).toThrow(
      /Inspector\.pointer\.down\(\): button must be 0, 1 or 2, got 3\./,
    );
    expect(() =>
      inspector.pointer.click(buttonId, { button: -1 as unknown as 0 }),
    ).toThrow(/button must be 0, 1 or 2, got -1\./);
    expect(dispatched).toHaveLength(0);
  });

  it("rejects a non-finite point before it reaches the renderer", async () => {
    const { inspector, dispatched, hitTestUIPath } = await pointerSetup();

    expect(() => inspector.pointer.click({ x: Number.NaN, y: 20 })).toThrow(
      /Inspector\.pointer\.click\(\): x must be finite, got NaN\./,
    );
    expect(() =>
      inspector.pointer.move({ x: 10, y: Number.POSITIVE_INFINITY }),
    ).toThrow(/y must be finite, got Infinity\./);
    expect(hitTestUIPath).not.toHaveBeenCalled();
    expect(dispatched).toHaveLength(0);
  });

  it("aims a virtual-space point unchanged", async () => {
    const { inspector, dispatched } = await pointerSetup();

    const hit = inspector.pointer.click({ x: 10, y: 20 });

    expect(hit.point).toEqual({ x: 10, y: 20 });
    expect(dispatched[0]?.point).toEqual({ x: 10, y: 20 });
  });

  it("names the user-interface node the hit test landed on", async () => {
    const { inspector, buttonId } = await pointerSetup();

    expect(inspector.pointer.click(buttonId)).toEqual({
      path: [{ id: buttonId, type: "UIButton" }],
      point: { x: 230, y: 165 },
      consumed: true,
      blocker: null,
    });
  });

  it("reports an empty path when the hit test finds nothing", async () => {
    const { inspector, hitTestUIPath } = await pointerSetup();
    hitTestUIPath.mockReturnValue(null);

    expect(inspector.pointer.click({ x: 5, y: 5 })).toEqual({
      path: [],
      point: { x: 5, y: 5 },
      consumed: false,
      blocker: null,
    });
  });

  it("skips hit containers that no snapshot node owns", async () => {
    const { inspector, hitTestUIPath } = await pointerSetup();
    hitTestUIPath.mockReturnValue({ path: [{}], consumed: false });

    const hit = inspector.pointer.click({ x: 5, y: 5 });

    expect(hit.path).toEqual([]);
    expect(hit.consumed).toBe(false);
  });

  it("reports a surface that blocks the pointer and the node it blocks for", async () => {
    const { inspector, rootElement, surfaceId, hitTestUIPath } =
      await pointerSetup();
    const blocker = {};
    markPointerConsumeContainer(blocker, true, {
      owner: rootElement.displayObject!,
    });
    hitTestUIPath.mockReturnValue({
      path: [blocker, rootElement.displayObject!],
      consumed: true,
    });

    const hit = inspector.pointer.hitTest({ x: 5, y: 5 });

    expect(hit.blocker).toEqual({
      owner: { id: surfaceId, type: "UIPanel" },
    });
    unmarkPointerConsumeContainer(blocker);
    expect(inspector.pointer.hitTest({ x: 5, y: 5 }).blocker).toBeNull();
  });

  it("reports a blocker whose owner is no snapshot node", async () => {
    const { inspector, hitTestUIPath } = await pointerSetup();
    const blocker = {};
    markPointerConsumeContainer(blocker, true, { owner: {} });
    hitTestUIPath.mockReturnValue({ path: [blocker], consumed: true });

    expect(inspector.pointer.hitTest({ x: 5, y: 5 }).blocker).toEqual({
      owner: null,
    });
  });

  it("lists every node the hit chain crosses, innermost first", async () => {
    const {
      inspector,
      button,
      rootElement,
      surfaceId,
      buttonId,
      hitTestUIPath,
    } = await pointerSetup();
    hitTestUIPath.mockReturnValue({
      path: [button.displayObject, rootElement.displayObject].filter(
        (container) => container !== undefined,
      ),
      consumed: true,
    });

    const hit = inspector.pointer.hitTest(buttonId);

    expect(hit.path).toEqual([
      { id: buttonId, type: "UIButton" },
      { id: surfaceId, type: "UIPanel" },
    ]);
  });

  it("dispatches nothing from hitTest", async () => {
    const { inspector, buttonId, dispatched } = await pointerSetup();

    const hit = inspector.pointer.hitTest(buttonId);

    expect(hit.path).toHaveLength(1);
    expect(dispatched).toEqual([]);
  });

  it("dispatches one event per half-verb", async () => {
    const { inspector, dispatched } = await pointerSetup();

    inspector.pointer.down({ x: 1, y: 2 });
    inspector.pointer.move({ x: 3, y: 4 });
    inspector.pointer.up({ x: 3, y: 4 });

    expect(dispatched.map((event) => event.type)).toEqual([
      "down",
      "move",
      "up",
    ]);
  });

  it("asks for no button on a move, which presses and releases nothing", async () => {
    const { inspector, dispatched } = await pointerSetup();

    inspector.pointer.move({ x: 3, y: 4 });

    expect(dispatched[0]?.button).toBeUndefined();
  });

  it("passes the mouse button a press and a release carry", async () => {
    const { inspector, dispatched } = await pointerSetup();

    inspector.pointer.down({ x: 1, y: 1 }, { button: 1 });
    inspector.pointer.up({ x: 1, y: 1 }, { button: 2 });

    expect(dispatched.map((event) => event.button)).toEqual([1, 2]);
  });

  it("leaves the InputManager untouched", async () => {
    const { inspector, ctx, buttonId } = await pointerSetup();
    const manager = {
      firePointerDown: vi.fn(),
      firePointerUp: vi.fn(),
      firePointerMove: vi.fn(),
    };
    ctx.register(new ServiceKey("inputManager"), manager);

    inspector.pointer.click(buttonId);

    expect(manager.firePointerDown).not.toHaveBeenCalled();
    expect(manager.firePointerUp).not.toHaveBeenCalled();
    expect(manager.firePointerMove).not.toHaveBeenCalled();
  });

  it("throws without a renderer adapter", () => {
    const { inspector } = setup();

    expect(() => inspector.pointer.click({ x: 0, y: 0 })).toThrow(
      "Inspector.pointer.click() requires RendererPlugin to be active.",
    );
  });

  it("names the member a registered adapter is missing", async () => {
    const { inspector } = await pointerSetup({ omitDispatch: true });

    expect(() => inspector.pointer.down({ x: 0, y: 0 })).toThrow(
      "Inspector.pointer.down(): the registered renderer adapter implements no dispatchPointerEvent.",
    );
  });

  it("refuses an adapter that cannot convert canvas coordinates", async () => {
    // Bounds fall back to raw canvas pixels without this member, so clicking
    // by id would aim at a canvas pixel as if it were a virtual one.
    const { inspector, dispatched } = await pointerSetup({
      omitCanvasToVirtual: true,
    });

    expect(() => inspector.pointer.click("whatever")).toThrow(
      "implements no canvasToVirtual",
    );
    expect(dispatched).toEqual([]);
  });

  it("throws for an id that matches no node, and names the wrapper case", async () => {
    const { inspector } = await pointerSetup();

    expect(() => inspector.pointer.click("entity-99:UISurface:0")).toThrow(
      'no UI node with id "entity-99:UISurface:0"',
    );
    expect(() => inspector.pointer.click("entity-99:UISurface:0")).toThrow(
      /wrapper node that owns no element/,
    );
  });

  it("tells a caller aiming at the wrapper node to aim at a child", async () => {
    const { inspector } = await pointerSetup({ secondSurface: true });
    const rootId = inspector.snapshot().scenes[0]?.ui?.root.id;
    if (!rootId) throw new Error("Expected a UI snapshot.");
    expect(rootId).toMatch(/:ui$/);

    expect(() => inspector.pointer.click(rootId)).toThrow(
      /wrapper node that owns no element/,
    );
  });

  it("throws for a node with no bounds", async () => {
    const { inspector, buttonId } = await pointerSetup({
      buttonHasContainer: false,
    });

    expect(() => inspector.pointer.hitTest(buttonId)).toThrow(
      `Inspector.pointer.hitTest(): UI node "${buttonId}" has no bounds.`,
    );
  });

  it.each([
    ["scaled to 0", { buttonScale: 0 }],
    // The box around a flattened, turned button still has an area.
    [
      "flattened on one axis and turned",
      { buttonScaleY: 0, buttonRotation: 0.5 },
    ],
  ])(
    "throws, naming the node, for one drawn with no area: %s",
    async (_name, button) => {
      const { inspector, buttonId, dispatched, hitTestUIPath } =
        await pointerSetup(button);

      expect(() => inspector.pointer.click(buttonId)).toThrow(
        `Inspector.pointer.click(): UI node "${buttonId}" (UIButton) is drawn with no area`,
      );
      expect(hitTestUIPath).not.toHaveBeenCalled();
      expect(dispatched).toHaveLength(0);
    },
  );
});

describe("Inspector host state", () => {
  it("reports the host identity, its three fields and the setting", async () => {
    const fake = new TestHostPlugin(
      { runtime: "capacitor", os: "ios", appVersion: "1.4.0" },
      { activity: "active" },
    );
    const engine = await createTestEngine(undefined, [
      new InspectorPlugin(),
      fake,
    ]);
    const inspector = engine.context.resolve(InspectorKey);

    expect(inspector.getHost()).toEqual({
      info: {
        runtime: "capacitor",
        os: "ios",
        appVersion: "1.4.0",
        appBuild: null,
        runtimeVersion: null,
      },
      lifecycle: {
        activity: "active",
        visibility: "unknown",
        focus: "unknown",
      },
      active: true,
      activeWhenUnfocused: false,
    });

    fake.setLifecycle({ activity: "inactive" });
    engine.host.activeWhenUnfocused = true;

    expect(inspector.getHost()).toMatchObject({
      lifecycle: { activity: "inactive" },
      active: false,
      activeWhenUnfocused: true,
    });
    engine.destroy();
  });

  it("leaves the host out of the comparable snapshot", () => {
    const { inspector } = setup();

    expect(Object.keys(inspector.snapshot()).sort()).toEqual([
      "camera",
      "entityCount",
      "errors",
      "fixedStepIndex",
      "frame",
      "input",
      "interpolationAlpha",
      "sceneStack",
      "scenes",
      "systemCount",
      "version",
    ]);
  });

  it("logs one host change as both of its events", async () => {
    const fake = new TestHostPlugin();
    const engine = await createTestEngine(undefined, [
      new InspectorPlugin(),
      fake,
    ]);
    const inspector = engine.context.resolve(InspectorKey);
    inspector.setEventLogEnabled(true);

    fake.setLifecycle({ visibility: "hidden" });

    expect(
      inspector.events
        .getLog()
        .filter((entry) => entry.type.startsWith("host:"))
        .map((entry) => entry.type),
    ).toEqual(["host:active", "host:lifecycle"]);
    engine.destroy();
  });
});
