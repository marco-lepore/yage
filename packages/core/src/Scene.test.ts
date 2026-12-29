import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Scene } from "./Scene.js";
import { Component } from "./Component.js";
import {
  EngineContext,
  ErrorBoundaryKey,
  QueryCacheKey,
  EventBusKey,
  SceneManagerKey,
  LoggerKey,
  ServiceKey,
} from "./EngineContext.js";
import { SceneManager } from "./SceneManager.js";
import { QueryCache } from "./QueryCache.js";
import { EventBus } from "./EventBus.js";
import type { EngineEvents } from "./EventBus.js";
import { Entity, _resetEntityIdCounter } from "./Entity.js";
import { defineBlueprint } from "./Blueprint.js";
import { EntityPool } from "./EntityPool.js";
import { RandomKey } from "./Random.js";
import type { RandomService } from "./Random.js";
import { createMockScene } from "./test-utils.js";

class TestScene extends Scene {
  readonly name = "test";
  enterCalled = false;
  exitCalled = false;
  pauseCalled = false;
  resumeCalled = false;

  onEnter() {
    this.enterCalled = true;
  }
  onExit() {
    this.exitCalled = true;
  }
  onPause() {
    this.pauseCalled = true;
  }
  onResume() {
    this.resumeCalled = true;
  }
}

class TestComponent extends Component {
  destroyCalled = false;
  onDestroy() {
    this.destroyCalled = true;
  }
}

function createContext() {
  const ctx = new EngineContext();
  const queryCache = new QueryCache();
  const bus = new EventBus<EngineEvents>();
  ctx.register(QueryCacheKey, queryCache);
  ctx.register(EventBusKey, bus);
  return { ctx, queryCache, bus };
}

describe("Scene", () => {
  beforeEach(() => {
    _resetEntityIdCounter();
  });

  it("spawns entities", () => {
    const { ctx } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    const e = scene.spawn("player");
    expect(e.name).toBe("player");
    expect(e.scene).toBe(scene);
    expect(scene.getEntities().size).toBe(1);
  });

  it("emits entity:created on spawn", () => {
    const { ctx, bus } = createContext();
    const handler = vi.fn();
    bus.on("entity:created", handler);
    const scene = new TestScene();
    scene._setContext(ctx);
    scene.spawn("test");
    expect(handler).toHaveBeenCalledOnce();
  });

  it("leaves a failed class entity and its already-built state in the scene", () => {
    // Matches Entity.add's onAdd precedent: a throw during a developer hook
    // is not rolled back. The half-built entity (and anything its setup()
    // already spawned) stays in the scene for the developer to inspect.
    class NestedChild extends Entity {
      static latest: NestedChild | undefined;

      constructor() {
        super();
        NestedChild.latest = this;
      }

      override setup(): void {
        this.add(new TestComponent());
      }
    }

    class BrokenSetup extends Entity {
      static latest: BrokenSetup | undefined;

      constructor() {
        super();
        BrokenSetup.latest = this;
      }

      override setup(params: { message: string }): void {
        this.add(new TestComponent());
        this.spawnChild("child", NestedChild, { key: "child" });
        throw new Error(params.message);
      }
    }

    const { ctx, bus } = createContext();
    const destroyed: number[] = [];
    bus.on("entity:destroyed", ({ entity }) => destroyed.push(entity.id));
    const scene = new TestScene();
    scene._setContext(ctx);
    const unrelated = scene.spawn("unrelated");

    expect(() =>
      scene.spawn(BrokenSetup, { message: "broken setup" }, { key: "broken" }),
    ).toThrow("broken setup");

    const failed = BrokenSetup.latest;
    const child = NestedChild.latest;
    if (!failed || !child) {
      throw new Error("Expected the failed spawn subtree to be created.");
    }
    expect(failed.isDestroyed).toBe(false);
    expect(child.isDestroyed).toBe(false);
    expect(failed.tryGet(TestComponent)).toBeDefined();
    expect(child.tryGet(TestComponent)).toBeDefined();
    expect([...scene.getEntities()]).toEqual([unrelated, failed, child]);
    expect(scene.findByKey("broken")).toBe(failed);
    expect(scene.findByKey("child")).toBe(child);
    expect(destroyed).toEqual([]);
  });

  it("findEntity by name", () => {
    const { ctx } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    const e = scene.spawn("player");
    expect(scene.findEntity("player")).toBe(e);
    expect(scene.findEntity("nonexistent")).toBeUndefined();
  });

  it("findEntity skips destroyed entities", () => {
    const { ctx } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    const e = scene.spawn("player");
    e.destroy();
    expect(scene.findEntity("player")).toBeUndefined();
  });

  it("findEntitiesByTag", () => {
    const { ctx } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    const e1 = scene.spawn("e1");
    e1.tags.add("enemy");
    const e2 = scene.spawn("e2");
    e2.tags.add("enemy");
    scene.spawn("e3"); // no tag
    expect(scene.findEntitiesByTag("enemy")).toEqual([e1, e2]);
  });

  it("findEntitiesByTag skips destroyed entities", () => {
    const { ctx } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    const e = scene.spawn("e");
    e.tags.add("enemy");
    e.destroy();
    expect(scene.findEntitiesByTag("enemy")).toEqual([]);
  });

  it("destroy() marks entity and flushes on _flushDestroyQueue", () => {
    const { ctx, bus } = createContext();
    const handler = vi.fn();
    bus.on("entity:destroyed", handler);
    const scene = new TestScene();
    scene._setContext(ctx);
    const e = scene.spawn("doomed");
    const comp = new TestComponent();
    e.add(comp);
    e.destroy();
    expect(e.isDestroyed).toBe(true);
    // Entity still in scene until flush
    expect(scene.getEntities().size).toBe(1);
    scene._flushDestroyQueue();
    expect(scene.getEntities().size).toBe(0);
    expect(comp.destroyCalled).toBe(true);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("_flushDestroyQueue detaches the entity from its scene", () => {
    const { ctx } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    const e = scene.spawn("doomed");
    e.destroy();
    scene._flushDestroyQueue();
    expect(e.tryScene).toBeNull();
    expect(() => e.scene).toThrow(/not attached/);
  });

  it("_destroyAllEntities marks entities destroyed, detaches them, and emits entity:destroyed per entity", () => {
    const { ctx, bus } = createContext();
    const destroyed: unknown[] = [];
    bus.on("entity:destroyed", ({ entity }) => destroyed.push(entity));
    const scene = new TestScene();
    scene._setContext(ctx);
    const comp = new TestComponent();
    const e1 = scene.spawn("test");
    e1.add(comp);
    const e2 = scene.spawn("test2");
    scene._destroyAllEntities();
    expect(scene.getEntities().size).toBe(0);
    expect(comp.destroyCalled).toBe(true);
    expect(e1.isDestroyed).toBe(true);
    expect(e2.isDestroyed).toBe(true);
    expect(e1.tryScene).toBeNull();
    expect(() => e1.scene).toThrow(/not attached/);
    expect(destroyed).toHaveLength(2);
    expect(destroyed[0]).toBe(e1);
    expect(destroyed[1]).toBe(e2);
  });

  it("_destroyAllEntities lets onDestroy observe siblings already marked destroyed", () => {
    const { ctx } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    const e1 = scene.spawn("a");
    const e2 = scene.spawn("b");
    let siblingDestroyedDuringTeardown: boolean | undefined;
    class ObserverComponent extends Component {
      onDestroy() {
        siblingDestroyedDuringTeardown = e2.isDestroyed;
      }
    }
    e1.add(new ObserverComponent());
    scene._destroyAllEntities();
    expect(siblingDestroyedDuringTeardown).toBe(true);
  });

  it("_destroyAllEntities emits entity:destroyed after the entity's components are torn down", () => {
    const { ctx, bus } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    const e = scene.spawn("test");
    const comp = new TestComponent();
    e.add(comp);
    let destroyCalledAtEmit: boolean | undefined;
    bus.on("entity:destroyed", () => {
      destroyCalledAtEmit = comp.destroyCalled;
    });
    scene._destroyAllEntities();
    expect(destroyCalledAtEmit).toBe(true);
  });

  it("_destroyAllEntities emits exactly once for an entity destroyed but not yet flushed", () => {
    const { ctx, bus } = createContext();
    const handler = vi.fn();
    bus.on("entity:destroyed", handler);
    const scene = new TestScene();
    scene._setContext(ctx);
    const e = scene.spawn("doomed");
    e.destroy();
    // No flush before scene exit — teardown handles the queued entity.
    scene._destroyAllEntities();
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith({ entity: e, scene });
  });

  it("_destroyAllEntities marks and tears down an entity spawned from onDestroy during teardown", () => {
    const { ctx } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    const e1 = scene.spawn("a");
    let spawned: Entity | undefined;
    let spawnedComp: TestComponent | undefined;
    class SpawningComponent extends Component {
      onDestroy() {
        // A death-effect-style spawn triggered by teardown itself, after the
        // marking pass over the original entity set already ran.
        spawned = this.entity.scene.spawn("spawned-during-teardown");
        spawnedComp = spawned.add(new TestComponent());
      }
    }
    e1.add(new SpawningComponent());

    scene._destroyAllEntities();

    expect(spawned).toBeDefined();
    // Marked, not just gutted: its own components were torn down too.
    // `_performDestroy` clears the component map, so the flag is read off a
    // captured reference rather than `tryGet` after the fact.
    expect(spawned!.isDestroyed).toBe(true);
    expect(spawnedComp!.destroyCalled).toBe(true);
  });

  it("_destroyAllEntities marks and deactivates every entity before disposing any pool", () => {
    const { ctx } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    const bystander = scene.spawn("bystander");

    class PoolMember extends Entity {
      onAcquire(): void {}
    }
    const pool = new EntityPool(scene, PoolMember);
    pool.acquire();

    let observedAtDisposeTime:
      | { bystanderDestroyed: boolean; bystanderActive: boolean }
      | undefined;
    const originalDispose = pool.dispose.bind(pool);
    vi.spyOn(pool, "dispose").mockImplementation(() => {
      observedAtDisposeTime = {
        bystanderDestroyed: bystander.isDestroyed,
        bystanderActive: bystander.isActive,
      };
      originalDispose();
    });

    scene._destroyAllEntities();

    expect(observedAtDisposeTime).toEqual({
      bystanderDestroyed: true,
      bystanderActive: false,
    });
  });

  it("notifies QueryCache on component add/remove", () => {
    const { ctx, queryCache } = createContext();
    const onAdd = vi.spyOn(queryCache, "onComponentAdded");
    const onRemove = vi.spyOn(queryCache, "onComponentRemoved");
    const scene = new TestScene();
    scene._setContext(ctx);
    const e = scene.spawn("test");
    e.add(new TestComponent());
    expect(onAdd).toHaveBeenCalledOnce();
    e.remove(TestComponent);
    expect(onRemove).toHaveBeenCalled();
  });

  it("emits component:added and component:removed events", () => {
    const { ctx, bus } = createContext();
    const addHandler = vi.fn();
    const removeHandler = vi.fn();
    bus.on("component:added", addHandler);
    bus.on("component:removed", removeHandler);
    const scene = new TestScene();
    scene._setContext(ctx);
    const e = scene.spawn("test");
    e.add(new TestComponent());
    expect(addHandler).toHaveBeenCalledOnce();
    e.remove(TestComponent);
    expect(removeHandler).toHaveBeenCalledOnce();
  });

  it("defaults to pauseBelow=true, transparentBelow=false", () => {
    const scene = new TestScene();
    expect(scene.pauseBelow).toBe(true);
    expect(scene.transparentBelow).toBe(false);
  });

  it("tracks manual paused state", () => {
    const scene = new TestScene();
    expect(scene.paused).toBe(false);
    scene.paused = true;
    expect(scene.paused).toBe(true);
    expect(scene.isPaused).toBe(true);
  });

  it("isPaused includes stack-based pause", async () => {
    const { ctx } = createContext();
    const sm = new SceneManager();
    ctx.register(SceneManagerKey, sm);
    sm._setContext(ctx);

    const scene = new TestScene();
    await sm.push(scene);
    expect(scene.isPaused).toBe(false);

    // Push a scene with pauseBelow=true on top
    const overlay = new TestScene();
    await sm.push(overlay);
    expect(scene.isPaused).toBe(true);
    expect(scene.paused).toBe(false); // manual pause still false
  });

  it("timeScale defaults to 1", () => {
    const scene = new TestScene();
    expect(scene.timeScale).toBe(1);
    scene.timeScale = 0.5;
    expect(scene.timeScale).toBe(0.5);
  });

  it("timeScale accepts 0 and values above 1", () => {
    const scene = new TestScene();
    scene.timeScale = 0;
    expect(scene.timeScale).toBe(0);
    scene.timeScale = 2;
    expect(scene.timeScale).toBe(2);
  });

  it.each([Number.NaN, Infinity, -Infinity, -1])(
    "timeScale rejects %s and keeps the value it had",
    (value) => {
      const scene = new TestScene();
      scene.timeScale = 0.5;
      expect(() => {
        scene.timeScale = value;
      }).toThrow(
        `Scene.timeScale: must be a finite number >= 0, got ${value}.`,
      );
      expect(scene.timeScale).toBe(0.5);
    },
  );

  it("context getter returns the engine context", () => {
    const { ctx } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    expect(scene.context).toBe(ctx);
  });

  it("destroy() ignores already-destroyed entities", () => {
    const { ctx } = createContext();
    const scene = new TestScene();
    scene._setContext(ctx);
    const e = scene.spawn("test");
    e.destroy();
    // Call again — should not add duplicate to queue
    e.destroy();
    scene._flushDestroyQueue();
    expect(scene.getEntities().size).toBe(0);
  });

  describe("stable identity", () => {
    class KeyedEntity extends Entity {
      capturedKey: string | undefined;
      override setup(): void {
        this.capturedKey = this.key;
      }
    }

    class KeyedWithParams extends Entity {
      content: string[] = [];
      override setup(params: { content: string[] }): void {
        this.content = params.content;
      }
    }

    class Plain extends Entity {}

    // Regression: `setup(params: T = {})` reports `setup.length === 0` but
    // is still a setup method. The runtime must route the 2nd arg to
    // params (matching TS overload selection), not silently drop it as
    // misidentified options.
    class DefaultedSetup extends Entity {
      received: { x?: number } = {};
      override setup(params: { x?: number } = {}): void {
        this.received = params;
      }
    }

    it("spawn(name, { key }) registers the key and exposes it via findByKey", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const e = scene.spawn("npc", { key: "elder" });
      expect(e.key).toBe("elder");
      expect(scene.findByKey("elder")).toBe(e);
    });

    it("spawn(Class, { key }) routes the second arg to options when class has no setup params", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const e = scene.spawn(Plain, { key: "marker" });
      expect(e.key).toBe("marker");
      expect(scene.findByKey("marker")).toBe(e);
    });

    it("spawn(Class, params) routes to setup() when setup uses default-valued params", () => {
      // setup(params: P = {}).length === 0 — must NOT misroute params as options.
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const e = scene.spawn(DefaultedSetup, { x: 42 });
      expect(e.received).toEqual({ x: 42 });
      expect(e.key).toBeUndefined();
    });

    it("spawn(Class, params, { key }) keys an entity that needs setup params", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const e = scene.spawn(
        KeyedWithParams,
        { content: ["potion"] },
        { key: "forest/chest-01" },
      );
      expect(e.key).toBe("forest/chest-01");
      expect(e.content).toEqual(["potion"]);
      expect(scene.findByKey("forest/chest-01")).toBe(e);
    });

    it("attributes a throwing blueprint to the spawned entity and scene", () => {
      const { scene, context } = createMockScene("forest");
      const error = new Error("door failed");
      const door = defineBlueprint("door", () => {
        throw error;
      });

      expect(() => scene.spawn(door)).toThrow(error);
      expect(
        context.resolve(ErrorBoundaryKey).getCallbackErrors(),
      ).toMatchObject([
        {
          kind: "Blueprint build() hook",
          scene: "forest",
          entity: "door",
          error: error.message,
        },
      ]);
    });

    it("spawn(Blueprint, params, { key }) keys a blueprint-spawned entity", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const bp = defineBlueprint<{ x: number }>("door", () => {});
      const e = scene.spawn(bp, { x: 0 }, { key: "door-01" });
      expect(e.key).toBe("door-01");
      expect(scene.findByKey("door-01")).toBe(e);
    });

    it("spawn(VoidBlueprint, { key }) keys a void blueprint via the 2-arg form", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const bp = defineBlueprint("anchor", () => {});
      const e = scene.spawn(bp, { key: "anchor-01" });
      expect(e.key).toBe("anchor-01");
      expect(scene.findByKey("anchor-01")).toBe(e);
    });

    it("entity without a key returns undefined from .key and throws on requireKey", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const e = scene.spawn("plain");
      expect(e.key).toBeUndefined();
      expect(() => e.requireKey()).toThrow(/no stable key/);
    });

    it("key is set before setup() runs (entity.requireKey is safe in setup)", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const e = scene.spawn(KeyedEntity, { key: "captured" });
      expect(e.capturedKey).toBe("captured");
    });

    it("spawn(Class, params, { key }) keys an all-optional-setup class and still runs setup", () => {
      // setup(params: T = {}) has an optional parameter, so the params slot is
      // optional in the type but stays a distinct slot from options. Pass the
      // key via the explicit 3-arg form; setup receives the params argument.
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const e = scene.spawn(DefaultedSetup, {}, { key: "defaulted" });
      expect(e.key).toBe("defaulted");
      expect(e.received).toEqual({});
    });

    describe("an options-shaped second argument for a setup that takes params", () => {
      class Stamp extends Entity {
        received: unknown = "unset";
        override setup(params: { key: string }): void {
          this.received = params;
        }
      }

      let warn: ReturnType<typeof vi.spyOn>;
      beforeEach(() => {
        warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      });
      afterEach(() => {
        warn.mockRestore();
      });

      it("still routes it to options, and warns once per class in dev", () => {
        const { scene } = createMockScene();

        const first = scene.spawn(Stamp, { key: "stamp-1" });
        scene.spawn(Stamp, { key: "stamp-2" });

        expect(first.key).toBe("stamp-1");
        expect(first.received).toBeUndefined();
        expect(warn).toHaveBeenCalledTimes(1);
        const message = String(warn.mock.calls[0]?.[0]);
        expect(message).toContain("scene.spawn(Stamp, { key })");
        expect(message).toContain("scene.spawn(Stamp, params, { key })");
        expect(message).toContain("Stamp.setup() receives undefined");
      });

      it("warns through spawnChild too", () => {
        class ChildStamp extends Stamp {}
        const { scene } = createMockScene();
        const parent = scene.spawn("parent");

        parent.spawnChild("stamp", ChildStamp, { key: "child-stamp" });

        expect(warn).toHaveBeenCalledTimes(1);
        const message = String(warn.mock.calls[0]?.[0]);
        expect(message).toContain(
          "entity.spawnChild(name, ChildStamp, { key })",
        );
        expect(message).not.toContain("scene.spawn(");
      });

      it("prints the unnamed form when the child was spawned without a name", () => {
        class UnnamedStamp extends Stamp {}
        const { scene } = createMockScene();
        const parent = scene.spawn("parent");

        parent.spawnChild(UnnamedStamp, { key: "unnamed-stamp" });

        expect(warn).toHaveBeenCalledTimes(1);
        const message = String(warn.mock.calls[0]?.[0]);
        expect(message).toContain("entity.spawnChild(UnnamedStamp, { key })");
        expect(message).toContain(
          "entity.spawnChild(UnnamedStamp, params, { key })",
        );
        expect(message).not.toContain("spawnChild(name");
      });

      it("does not warn for the 3-arg form", () => {
        class ThreeArgStamp extends Stamp {}
        const { scene } = createMockScene();

        const e = scene.spawn(
          ThreeArgStamp,
          { key: "setup-key" },
          { key: "entity-key" },
        );

        expect(e.received).toEqual({ key: "setup-key" });
        expect(e.key).toBe("entity-key");
        expect(warn).not.toHaveBeenCalled();
      });

      it("does not warn when setup() declares no parameter, or a defaulted one", () => {
        class NoParam extends Entity {
          override setup(): void {}
        }
        const { scene } = createMockScene();

        scene.spawn(NoParam, { key: "no-param" });
        scene.spawn(DefaultedSetup, { key: "defaulted-only" } as never);
        scene.spawn(Plain, { key: "plain" });

        expect(warn).not.toHaveBeenCalled();
      });

      it("does not warn in a production build", () => {
        vi.stubEnv("NODE_ENV", "production");
        try {
          class ProdStamp extends Stamp {}
          const { scene } = createMockScene();
          scene.spawn(ProdStamp, { key: "prod" });
          expect(warn).not.toHaveBeenCalled();
        } finally {
          vi.unstubAllEnvs();
        }
      });

      it("does not use up the class's one warning in a production build", () => {
        class LaterStamp extends Stamp {}
        const { scene } = createMockScene();
        vi.stubEnv("NODE_ENV", "production");
        try {
          scene.spawn(LaterStamp, { key: "prod-first" });
        } finally {
          vi.unstubAllEnvs();
        }

        scene.spawn(LaterStamp, { key: "dev-second" });

        expect(warn).toHaveBeenCalledTimes(1);
      });
    });

    it("duplicate key throws and leaves no orphan entity in the scene", () => {
      const { ctx, bus } = createContext();
      const created = vi.fn();
      bus.on("entity:created", created);
      const scene = new TestScene();
      scene._setContext(ctx);
      const first = scene.spawn(Plain, { key: "dup" });
      expect(created).toHaveBeenCalledTimes(1);
      expect(() => scene.spawn(Plain, { key: "dup" })).toThrow(
        /already has an entity with key "dup"/,
      );
      // No second emission, no half-spawned second entity in the scene.
      expect(created).toHaveBeenCalledTimes(1);
      expect(scene.getEntities().size).toBe(1);
      expect(scene.findByKey("dup")).toBe(first);
    });

    it("findByKey returns undefined for destroyed entities (before flush)", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const e = scene.spawn(Plain, { key: "doomed" });
      e.destroy();
      // Still in queue, not flushed — but findByKey should hide it.
      expect(scene.findByKey("doomed")).toBeUndefined();
    });

    it("entity.destroy() + flush removes the key from the index", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const e = scene.spawn(Plain, { key: "doomed" });
      e.destroy();
      scene._flushDestroyQueue();
      expect(scene.findByKey("doomed")).toBeUndefined();
      // Re-using the key after flush is now allowed.
      const replacement = scene.spawn(Plain, { key: "doomed" });
      expect(scene.findByKey("doomed")).toBe(replacement);
    });

    it("same-frame destroy + respawn with the same key keeps the replacement findable after flush", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const first = scene.spawn(Plain, { key: "reused" });
      first.destroy();
      // Destroyed but not flushed — registering again must succeed (the
      // existing entry is destroyed, so the duplicate guard skips it) and
      // must not be evicted by the subsequent flush of the dead entity.
      const replacement = scene.spawn(Plain, { key: "reused" });
      scene._flushDestroyQueue();
      expect(scene.findByKey("reused")).toBe(replacement);
    });

    it("scene teardown clears the identity index", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      scene.spawn(Plain, { key: "a" });
      scene.spawn(Plain, { key: "b" });
      scene._destroyAllEntities();
      expect(scene.findByKey("a")).toBeUndefined();
      expect(scene.findByKey("b")).toBeUndefined();
    });

    it("entity.spawnChild(name, Class, params, { key }) registers in the parent's scene index", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const parent = scene.spawn("parent");
      const child = parent.spawnChild(
        "body",
        KeyedWithParams,
        { content: ["bone"] },
        { key: "child-01" },
      );
      expect(child.key).toBe("child-01");
      expect(scene.findByKey("child-01")).toBe(child);
      expect(parent.getChild("body")).toBe(child);
    });

    it("entity.spawnChild(name, Class, { key }) keys a no-params child", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const parent = scene.spawn("parent");
      const child = parent.spawnChild("dot", Plain, { key: "dot-01" });
      expect(child.key).toBe("dot-01");
      expect(scene.findByKey("dot-01")).toBe(child);
    });

    it("entity.spawnChild(name, { key }) keys an anonymous child", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const parent = scene.spawn("parent");
      const child = parent.spawnChild("hp", { key: "hp-bar-01" });
      expect(child.key).toBe("hp-bar-01");
      expect(child.name).toBe("hp");
      expect(scene.findByKey("hp-bar-01")).toBe(child);
    });
  });
});

interface FakeService {
  tag: string;
}
const EngineScopedKey = new ServiceKey<FakeService>("test.engineScoped");
const SceneScopedKey = new ServiceKey<FakeService>("test.sceneScoped", {
  scope: "scene",
});

class ResolverScene extends Scene {
  readonly name = "resolver";
}

describe("Scene service resolution", () => {
  it("use() resolves engine-scoped services from the context", () => {
    const { ctx } = createContext();
    const svc: FakeService = { tag: "engine" };
    ctx.register(EngineScopedKey, svc);
    const scene = new ResolverScene();
    scene._setContext(ctx);
    expect(scene.use(EngineScopedKey)).toBe(svc);
  });

  it("use() resolves scene-scoped services registered via registerScoped", () => {
    const { ctx } = createContext();
    const scene = new ResolverScene();
    scene._setContext(ctx);
    const tree: FakeService = { tag: "scene-tree" };
    scene.registerScoped(SceneScopedKey, tree);
    // Resolvable from the scene itself, the way onEnter would, without
    // reaching for a provider key.
    expect(scene.use(SceneScopedKey)).toBe(tree);
  });

  it("use() prefers scene scope over engine scope for the same key", () => {
    const { ctx } = createContext();
    const engineVal: FakeService = { tag: "engine" };
    const sceneVal: FakeService = { tag: "scene" };
    ctx.register(SceneScopedKey, engineVal);
    const scene = new ResolverScene();
    scene._setContext(ctx);
    scene.registerScoped(SceneScopedKey, sceneVal);
    expect(scene.use(SceneScopedKey)).toBe(sceneVal);
  });

  it("use() throws a helpful message for an unregistered scene-scoped key", () => {
    const { ctx } = createContext();
    const scene = new ResolverScene();
    scene._setContext(ctx);
    expect(() => scene.use(SceneScopedKey)).toThrow(
      /Scene-scoped service "test\.sceneScoped" is not registered for scene "resolver"/,
    );
  });

  it("use() appends the key's missingHint for an unregistered scene-scoped key", () => {
    const { ctx } = createContext();
    const scene = new ResolverScene();
    scene._setContext(ctx);
    const HintedKey = new ServiceKey<FakeService>("test.hinted", {
      scope: "scene",
      missingHint: "Install HintedPlugin.",
    });
    expect(() => scene.use(HintedKey)).toThrow(
      /installed\. Install HintedPlugin\.$/,
    );
  });

  it("use() warns when a scene-scoped key falls back to engine scope", () => {
    const { ctx } = createContext();
    const warn = vi.fn();
    ctx.register(LoggerKey, { warn } as never);
    const engineVal: FakeService = { tag: "engine-fallback" };
    ctx.register(SceneScopedKey, engineVal);
    const scene = new ResolverScene();
    scene._setContext(ctx);
    // No registerScoped → only the engine registration exists.
    expect(scene.use(SceneScopedKey)).toBe(engineVal);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("service() proxy is scope-aware", () => {
    const { ctx } = createContext();
    const scene = new ResolverScene();
    scene._setContext(ctx);
    const tree: FakeService = { tag: "scene-tree" };
    scene.registerScoped(SceneScopedKey, tree);
    const proxy = scene.service(SceneScopedKey);
    expect(proxy.tag).toBe("scene-tree");
  });

  it("use() resolves a scene-scoped service from entity code", () => {
    const { scene } = createMockScene();
    let resolved: RandomService | undefined;
    class Dresser extends Entity {
      setup(): void {
        resolved = this.scene.use(RandomKey);
      }
    }
    scene.spawn(Dresser);
    expect(resolved).toBe(scene.tryResolveScoped(RandomKey));
    expect(resolved).toBeDefined();
  });

  it("use() throws a named error before the scene has a context", () => {
    const scene = new ResolverScene();
    expect(() => scene.use(EngineScopedKey)).toThrow(
      /Scene\.use\(test\.engineScoped\) called before scene "resolver"/,
    );
  });

  it("service() defers the missing-context error to first property access", () => {
    const scene = new ResolverScene();
    const proxy = scene.service(EngineScopedKey);
    expect(() => proxy.tag).toThrow(
      /Scene\.use\(test\.engineScoped\) called before scene "resolver"/,
    );
  });
  describe("dormant entities and lookups", () => {
    it("getEntities() keeps dormant entities, the lookups drop them", () => {
      const { ctx } = createContext();
      const scene = new TestScene();
      scene._setContext(ctx);
      const e = scene.spawn("npc", { key: "elder" });
      e.tags.add("villager");
      e.setActive(false);

      expect(scene.getEntities().has(e)).toBe(true);
      expect(scene.findEntity("npc")).toBeUndefined();
      expect(scene.findEntitiesByTag("villager")).toEqual([]);
      expect(scene.findEntities()).toEqual([]);
      expect(scene.findEntities({ name: "npc" })).toEqual([]);

      e.setActive(true);
      expect(scene.findEntity("npc")).toBe(e);
      expect(scene.findEntitiesByTag("villager")).toEqual([e]);
      expect(scene.findEntities({ name: "npc" })).toEqual([e]);
    });
  });
});
