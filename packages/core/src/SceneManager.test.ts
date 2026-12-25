import { describe, it, expect, vi } from "vitest";
import { AssetHandle } from "./AssetHandle.js";
import { AssetManager } from "./AssetManager.js";
import { SceneManager } from "./SceneManager.js";
import { Scene } from "./Scene.js";
import {
  AssetManagerKey,
  EngineContext,
  QueryCacheKey,
  EventBusKey,
  HostKey,
  SceneManagerKey,
  ServiceKey,
  ErrorBoundaryKey,
} from "./EngineContext.js";
import { Host } from "./Host.js";
import type { HostLifecycleReport } from "./Host.js";
import { QueryCache } from "./QueryCache.js";
import { EventBus } from "./EventBus.js";
import type { EngineEvents } from "./EventBus.js";
import { ErrorBoundary } from "./ErrorBoundary.js";
import { Logger, LogLevel } from "./Logger.js";
import { _resetEntityIdCounter } from "./Entity.js";
import { SceneHookRegistry, SceneHookRegistryKey } from "./SceneHooks.js";
import type { SceneTransition } from "./SceneTransition.js";

class GameScene extends Scene {
  readonly name: string;
  enterCalled = false;
  exitCalled = false;
  pauseCalled = false;
  resumeCalled = false;

  constructor(name: string) {
    super();
    this.name = name;
  }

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

class OverlayScene extends Scene {
  readonly name = "overlay";
  override readonly pauseBelow = false;
  override readonly transparentBelow = true;
}

/** A named scene that leaves the scenes under it running. */
class RunningScene extends GameScene {
  override readonly pauseBelow = false;
}

/**
 * Attach a host adapter to `host` and return the function that reports a
 * change through it, the way a native adapter does.
 */
function driveHost(host: Host): (state: HostLifecycleReport) => void {
  let push: ((state: HostLifecycleReport) => void) | undefined;
  host.attach({
    info: { runtime: "test", os: "unknown" },
    watchLifecycle: (report) => {
      push = report;
      return () => {
        push = undefined;
      };
    },
  });
  return (state) => push?.(state);
}

function setup() {
  _resetEntityIdCounter();
  const ctx = new EngineContext();
  ctx.register(QueryCacheKey, new QueryCache());
  ctx.register(EventBusKey, new EventBus<EngineEvents>());
  const manager = new SceneManager();
  ctx.register(SceneManagerKey, manager);
  manager._setContext(ctx);
  return { manager, ctx };
}

function setupWithHooks() {
  _resetEntityIdCounter();
  const ctx = new EngineContext();
  ctx.register(QueryCacheKey, new QueryCache());
  ctx.register(EventBusKey, new EventBus<EngineEvents>());
  const hooks = new SceneHookRegistry();
  ctx.register(SceneHookRegistryKey, hooks);
  const manager = new SceneManager();
  ctx.register(SceneManagerKey, manager);
  manager._setContext(ctx);
  return { manager, ctx, hooks };
}

describe("SceneManager", () => {
  it("starts with no active scene", async () => {
    const { manager } = setup();
    expect(manager.active).toBeUndefined();
    expect(manager.all).toEqual([]);
  });

  describe("push", () => {
    it("pushes a scene and calls onEnter", async () => {
      const { manager } = setup();
      const scene = new GameScene("main");
      await manager.push(scene);
      expect(manager.active).toBe(scene);
      expect(scene.enterCalled).toBe(true);
    });

    it("pauses previous scene when pauseBelow is true", async () => {
      const { manager } = setup();
      const main = new GameScene("main");
      await manager.push(main);
      const pause = new GameScene("pause");
      await manager.push(pause);
      expect(main.pauseCalled).toBe(true);
      expect(main.isPaused).toBe(true);
    });

    it("does not pause previous scene when pauseBelow is false", async () => {
      const { manager } = setup();
      const main = new GameScene("main");
      await manager.push(main);
      const overlay = new OverlayScene();
      await manager.push(overlay);
      expect(main.pauseCalled).toBe(false);
      expect(main.isPaused).toBe(false);
    });

    it("builds correct stack", async () => {
      const { manager } = setup();
      const a = new GameScene("a");
      const b = new GameScene("b");
      await manager.push(a);
      await manager.push(b);
      expect(manager.all).toEqual([a, b]);
    });
  });

  describe("pop", () => {
    it("pops the active scene and calls onExit", async () => {
      const { manager } = setup();
      const scene = new GameScene("main");
      await manager.push(scene);
      const popped = await manager.pop();
      expect(popped).toBe(scene);
      expect(scene.exitCalled).toBe(true);
      expect(manager.active).toBeUndefined();
    });

    it("resumes previous scene on pop", async () => {
      const { manager } = setup();
      const main = new GameScene("main");
      const pause = new GameScene("pause");
      await manager.push(main);
      await manager.push(pause);
      await manager.pop();
      expect(main.resumeCalled).toBe(true);
      expect(main.isPaused).toBe(false);
      expect(manager.active).toBe(main);
    });

    it("returns undefined when stack is empty", async () => {
      const { manager } = setup();
      expect(await manager.pop()).toBeUndefined();
    });

    it("destroys all entities in popped scene", async () => {
      const { manager } = setup();
      const scene = new GameScene("main");
      await manager.push(scene);
      scene.spawn("player");
      scene.spawn("enemy");
      await manager.pop();
      expect(scene.getEntities().size).toBe(0);
    });
  });

  describe("replace", () => {
    it("replaces top scene", async () => {
      const { manager } = setup();
      const old = new GameScene("old");
      const next = new GameScene("new");
      await manager.push(old);
      await manager.replace(next);
      expect(old.exitCalled).toBe(true);
      expect(next.enterCalled).toBe(true);
      expect(manager.active).toBe(next);
      expect(manager.all).toEqual([next]);
    });

    it("works on empty stack (like push)", async () => {
      const { manager } = setup();
      const scene = new GameScene("first");
      await manager.replace(scene);
      expect(manager.active).toBe(scene);
      expect(scene.enterCalled).toBe(true);
    });

    it("fires onPause when replacing non-pausing scene with pausing scene", async () => {
      const { manager } = setup();
      const game = new GameScene("game");
      const overlay = new OverlayScene(); // pauseBelow=false
      const pauseMenu = new GameScene("pauseMenu"); // pauseBelow=true
      await manager.push(game);
      await manager.push(overlay);
      expect(game.isPaused).toBe(false); // overlay doesn't pause below
      await manager.replace(pauseMenu); // replace overlay with pauseMenu
      expect(game.isPaused).toBe(true);
      expect(game.pauseCalled).toBe(true);
    });

    it("fires onResume when replacing pausing scene with non-pausing scene", async () => {
      const { manager } = setup();
      const game = new GameScene("game");
      const pauseMenu = new GameScene("pauseMenu"); // pauseBelow=true
      await manager.push(game);
      await manager.push(pauseMenu);
      expect(game.isPaused).toBe(true);
      const overlay = new OverlayScene(); // pauseBelow=false
      await manager.replace(overlay); // replace pauseMenu with overlay
      expect(game.isPaused).toBe(false);
      expect(game.resumeCalled).toBe(true);
    });
  });

  describe("popAll", () => {
    it("pops all scenes from top to bottom", async () => {
      const { manager } = setup();
      const a = new GameScene("a");
      const b = new GameScene("b");
      await manager.push(a);
      await manager.push(b);
      await manager.popAll();
      expect(a.exitCalled).toBe(true);
      expect(b.exitCalled).toBe(true);
      expect(manager.all).toEqual([]);
      expect(manager.active).toBeUndefined();
    });
  });

  describe("events", () => {
    it("emits scene:pushed on push", async () => {
      const { manager, ctx } = setup();
      const bus = ctx.resolve(EventBusKey);
      const handler = vi.fn();
      bus.on("scene:pushed", handler);
      const scene = new GameScene("main");
      await manager.push(scene);
      expect(handler).toHaveBeenCalledWith({ scene });
    });

    it("emits scene:popped on pop", async () => {
      const { manager, ctx } = setup();
      const bus = ctx.resolve(EventBusKey);
      const handler = vi.fn();
      bus.on("scene:popped", handler);
      const scene = new GameScene("main");
      await manager.push(scene);
      await manager.pop();
      expect(handler).toHaveBeenCalledWith({ scene });
    });

    it("emits scene:replaced on replace", async () => {
      const { manager, ctx } = setup();
      const bus = ctx.resolve(EventBusKey);
      const handler = vi.fn();
      bus.on("scene:replaced", handler);
      const old = new GameScene("old");
      const next = new GameScene("new");
      await manager.push(old);
      await manager.replace(next);
      expect(handler).toHaveBeenCalledWith({ oldScene: old, newScene: next });
    });
  });

  describe("popAll edge cases", () => {
    it("handles corrupted stack with undefined entry gracefully", async () => {
      const { manager } = setup();
      // Inject an undefined into the internal stack to trigger the defensive guard.
      // This simulates an impossible state where pop() returns undefined despite length > 0.
      const stack = (manager as unknown as { stack: Array<Scene | undefined> })[
        "stack"
      ];
      stack.push(undefined as unknown as Scene);
      // popAll should not throw — the loop terminates cleanly
      await manager.popAll();
      expect(manager.active).toBeUndefined();
    });
  });

  describe("_flushDestroyQueues", () => {
    it("flushes destroy queues for all scenes", async () => {
      const { manager } = setup();
      const scene = new GameScene("main");
      await manager.push(scene);
      const e = scene.spawn("doomed");
      e.destroy();
      expect(scene.getEntities().size).toBe(1);
      manager._flushDestroyQueues();
      expect(scene.getEntities().size).toBe(0);
    });
  });

  describe("activeScenes", () => {
    it("returns all non-paused scenes", async () => {
      const { manager } = setup();
      const game = new GameScene("game");
      await manager.push(game);
      expect(manager.activeScenes).toEqual([game]);
    });

    it("excludes stack-paused scenes", async () => {
      const { manager } = setup();
      const game = new GameScene("game");
      const pause = new GameScene("pause");
      await manager.push(game);
      await manager.push(pause);
      // game is stack-paused (pause.pauseBelow = true)
      expect(manager.activeScenes).toEqual([pause]);
    });

    it("includes scenes below a non-pausing overlay", async () => {
      const { manager } = setup();
      const game = new GameScene("game");
      const overlay = new OverlayScene();
      await manager.push(game);
      await manager.push(overlay);
      // overlay.pauseBelow = false, so game is still active
      expect(manager.activeScenes).toEqual([game, overlay]);
    });

    it("excludes manually paused scenes", async () => {
      const { manager } = setup();
      const game = new GameScene("game");
      await manager.push(game);
      game.paused = true;
      expect(manager.activeScenes).toEqual([]);
    });
  });

  describe("cascade pause", () => {
    it("pauses all scenes below a pauseBelow scene through overlays", async () => {
      const { manager } = setup();
      const game = new GameScene("game");
      const hud = new OverlayScene(); // pauseBelow=false
      const pauseMenu = new GameScene("pauseMenu"); // pauseBelow=true
      await manager.push(game);
      await manager.push(hud);
      await manager.push(pauseMenu);
      // Both game and hud should be paused because pauseMenu.pauseBelow=true
      expect(game.isPaused).toBe(true);
      expect(hud.isPaused).toBe(true);
      expect(pauseMenu.isPaused).toBe(false);
      expect(manager.activeScenes).toEqual([pauseMenu]);
    });

    it("restores correct state after pop", async () => {
      const { manager } = setup();
      const game = new GameScene("game");
      const pauseMenu = new GameScene("pause");
      await manager.push(game);
      await manager.push(pauseMenu);
      expect(game.isPaused).toBe(true);
      await manager.pop();
      expect(game.isPaused).toBe(false);
      expect(game.resumeCalled).toBe(true);
    });

    it("keeps deeper scenes paused after popping top when middle scene has pauseBelow", async () => {
      const { manager } = setup();
      const game = new GameScene("game");
      const pause1 = new GameScene("pause1");
      const pause2 = new GameScene("pause2");
      await manager.push(game);
      await manager.push(pause1); // pauses game
      await manager.push(pause2); // pauses pause1 (and game stays paused)
      expect(game.isPaused).toBe(true);
      expect(pause1.isPaused).toBe(true);
      await manager.pop(); // pop pause2
      // pause1 still has pauseBelow=true, so game stays paused
      expect(game.isPaused).toBe(true);
      expect(pause1.isPaused).toBe(false);
    });

    it("fires onPause on all affected scenes during push", async () => {
      const { manager } = setup();
      const game = new GameScene("game");
      const hud = new OverlayScene(); // pauseBelow=false
      await manager.push(game);
      await manager.push(hud);
      expect(game.pauseCalled).toBe(false); // hud doesn't pause below
      const pauseMenu = new GameScene("pauseMenu");
      await manager.push(pauseMenu);
      // Both game and hud should have received onPause
      expect(game.pauseCalled).toBe(true);
    });
  });

  describe("interrupted scene entry", () => {
    const asset = new AssetHandle<string>("fake", "stage");
    const resource = new ServiceKey<string>("stage resource", {
      scope: "scene",
    });

    class Level extends GameScene {
      override readonly preload = [asset];
      onProgress = vi.fn();
    }

    function setupEntry() {
      const { manager, ctx, hooks } = setupWithHooks();
      const assets = new AssetManager();
      ctx.register(AssetManagerKey, assets);
      manager._setContext(ctx);
      const bus = ctx.resolve(EventBusKey);
      const announced = vi.fn();
      bus.on("scene:pushed", announced);
      bus.on("scene:replaced", announced);
      bus.on("scene:transition:started", announced);
      return { manager, hooks, assets, announced };
    }

    it.each(["push", "replace", "transition", "detached"] as const)(
      "abandons %s while a manifest is loading and releases its references",
      async (kind) => {
        const { manager, hooks, assets, announced } = setupEntry();
        const gate = Promise.withResolvers<string>();
        const started = Promise.withResolvers<undefined>();
        const shared = new AssetHandle<string>("shared", "player");
        assets.registerLoader("shared", { load: async (path) => path });
        await assets.loadAll([shared]);
        assets.registerLoader("fake", {
          load: () => {
            started.resolve(undefined);
            return gate.promise;
          },
        });
        const scene = new (class extends Level {
          override readonly preload = [
            asset,
            shared,
            new AssetHandle<string>("shared", "player"),
          ];
        })("incoming");
        const release = vi.fn();
        hooks.register({
          beforeEnter: (s) => s.registerScoped(resource, "allocated"),
          afterExit: (s) => release(s.tryResolveScoped(resource)),
        });
        const pending =
          kind === "detached"
            ? manager._mountDetached(scene)
            : kind === "transition"
              ? manager.replace(scene, {
                  transition: { duration: 1, tick: vi.fn() },
                })
              : manager[kind](scene);
        await started.promise;
        expect(scene.tryResolveScoped(resource)).toBe("allocated");
        manager._destroy();
        expect(scene.tryResolveScoped(resource)).toBeUndefined();
        expect(release).toHaveBeenCalledExactlyOnceWith("allocated");
        gate.resolve("loaded");
        await pending;
        expect(manager.all).toEqual([]);
        expect(scene.enterCalled).toBe(false);
        expect(scene.exitCalled).toBe(false);
        expect(scene.onProgress).toHaveBeenCalledExactlyOnceWith(0);
        expect(announced).not.toHaveBeenCalled();
        expect(release).toHaveBeenCalledOnce();
        expect(assets.has(asset)).toBe(false);
        expect(assets.has(shared)).toBe(true);
        assets.unload(shared);
        expect(assets.has(shared)).toBe(false);
      },
    );

    it("releases the prepared scope on a failed preload and lets the same scene retry", async () => {
      const { manager, hooks, assets, announced } = setupEntry();
      const old = new GameScene("old");
      await manager.push(old);
      announced.mockClear();
      const next = new Level("next");
      const load = vi
        .fn(async () => "done")
        .mockRejectedValueOnce(new Error("network"));
      assets.registerLoader("fake", { load });
      const attached = new Set<Scene>();
      hooks.register({
        beforeEnter: (s) => {
          if (attached.has(s)) throw new Error("already prepared");
          attached.add(s);
          s.registerScoped(resource, "live");
        },
        afterExit: (s) => {
          attached.delete(s);
        },
      });
      const exitOnly = vi.fn();
      hooks.register({ afterExit: exitOnly });
      await expect(manager.replace(next)).rejects.toThrow("network");
      expect(attached.size).toBe(0);
      expect(next.tryResolveScoped(resource)).toBeUndefined();
      expect(manager.active).toBe(old);
      expect(old.exitCalled).toBe(false);
      expect(next.enterCalled).toBe(false);
      expect(next.exitCalled).toBe(false);
      expect(exitOnly).not.toHaveBeenCalled();
      expect(announced).not.toHaveBeenCalled();
      await manager.replace(next);
      expect(load).toHaveBeenCalledTimes(2);
      expect(manager.active).toBe(next);
      expect(old.exitCalled).toBe(true);
      expect(next.enterCalled).toBe(true);
    });

    it.each(["cached", "initial", "loaded"] as const)(
      "stops without releasing scopes when %s progress throws",
      async (stage) => {
        const { manager, hooks, assets } = setupEntry();
        assets.registerLoader("fake", { load: async () => "ready" });
        if (stage === "cached") await assets.loadAll([asset]);
        const next = new Level("next");
        const release = vi.fn();
        hooks.register({
          beforeEnter: (s) => s.registerScoped(resource, "live"),
          afterExit: release,
        });
        const error = new Error("progress failed");
        next.onProgress.mockImplementation((ratio: number) => {
          if (ratio === (stage === "initial" ? 0 : 1)) throw error;
        });

        await expect(manager.push(next)).rejects.toBe(error);
        expect(release).not.toHaveBeenCalled();
        expect(next.tryResolveScoped(resource)).toBe("live");
        expect(next.enterCalled).toBe(false);
        expect(manager.all).toEqual([]);
      },
    );

    it("keeps a prefetched progress failure terminal when an entry joins it", async () => {
      const { manager, hooks, assets } = setupEntry();
      const gate = Promise.withResolvers<string>();
      assets.registerLoader("fake", { load: () => gate.promise });
      const next = new Level("next");
      const release = vi.fn();
      const prepared = Promise.withResolvers<undefined>();
      hooks.register({
        beforeEnter: () => prepared.resolve(undefined),
        afterExit: release,
      });
      const error = new Error("listener failed");
      const prefetch = manager.preload(next, (ratio) => {
        if (ratio === 1) throw error;
      });
      const pending = manager.push(next);
      await prepared.promise;
      gate.resolve("done");
      await Promise.all([
        expect(prefetch).rejects.toBe(error),
        expect(pending).rejects.toBe(error),
      ]);
      expect(release).not.toHaveBeenCalled();
      expect(next.enterCalled).toBe(false);
    });

    it("ignores late progress from a sibling after its manifest failed", async () => {
      const { manager, assets } = setupEntry();
      const gate = Promise.withResolvers<string>();
      const slow = new AssetHandle<string>("fake", "slow");
      assets.registerLoader("fake", {
        load: (path) =>
          path === slow.path
            ? gate.promise
            : Promise.reject(new Error("network")),
      });
      const next = new (class extends Level {
        override readonly preload = [asset, slow];
      })("next");
      await expect(manager.push(next)).rejects.toThrow("network");
      expect(next.onProgress).toHaveBeenCalledExactlyOnceWith(0);
      gate.resolve("done");
      await assets.loadAll([slow]);
      expect(next.onProgress).toHaveBeenCalledOnce();
    });

    it("stops starting hooks and loading when destroyed during an async beforeEnter", async () => {
      const { manager, hooks, assets } = setupEntry();
      const gate = Promise.withResolvers<undefined>();
      const started = Promise.withResolvers<undefined>();
      const next = new Level("level");
      const later = vi.fn();
      const release = vi.fn();
      hooks.register({
        beforeEnter: async (s) => {
          started.resolve(undefined);
          await gate.promise;
          s.registerScoped(resource, "late");
        },
        afterExit: (s) => release(s.tryResolveScoped(resource)),
      });
      hooks.register({ beforeEnter: later, afterExit: later });
      const load = vi.fn(async () => "unexpected");
      assets.registerLoader("fake", { load });
      const pending = manager.push(next);
      await started.promise;
      manager._destroy();
      gate.resolve(undefined);
      await pending;
      expect(later).not.toHaveBeenCalled();
      expect(load).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalledExactlyOnceWith("late");
      expect(next.tryResolveScoped(resource)).toBeUndefined();
      expect(next.enterCalled).toBe(false);
    });

    it("abandons replacement if the outgoing scene shuts down the engine", async () => {
      const { manager, assets, announced } = setupEntry();
      const old = new GameScene("old");
      old.onExit = () => manager._destroy();
      await manager.push(old);
      announced.mockClear();
      assets.registerLoader("fake", { load: async () => "value" });
      const next = new Level("next");
      await manager.replace(next);
      expect(next.enterCalled).toBe(false);
      expect(manager.all).toEqual([]);
      expect(assets.has(asset)).toBe(false);
      expect(announced).not.toHaveBeenCalled();
    });

    it("rejects a second entry without releasing a live scene's scope", async () => {
      const { manager, hooks } = setupEntry();
      const scene = new GameScene("live");
      const release = vi.fn();
      hooks.register({
        beforeEnter: (s) => s.registerScoped(resource, "live"),
        afterExit: release,
      });
      await manager.push(scene);
      await expect(manager.push(scene)).rejects.toThrow(/live.*already/);
      expect(manager.all).toEqual([scene]);
      expect(scene.tryResolveScoped(resource)).toBe("live");
      expect(release).not.toHaveBeenCalled();
    });

    it("stops a throwing setup hook without invoking further hooks", async () => {
      const { manager, hooks } = setupEntry();
      const later = vi.fn();
      hooks.register({
        beforeEnter: () => {
          throw new Error("setup error");
        },
        afterExit: later,
      });
      hooks.register({ beforeEnter: later });
      await expect(manager.push(new GameScene("bad"))).rejects.toThrow(
        "setup error",
      );
      expect(later).not.toHaveBeenCalled();
    });

    it("does not announce a scene that shut down the engine in onEnter", async () => {
      const { manager, announced } = setupEntry();
      const scene = new GameScene("level");
      scene.onEnter = () => manager._destroy();
      await manager.push(scene);
      expect(manager.all).toEqual([]);
      expect(scene.exitCalled).toBe(true);
      expect(announced).not.toHaveBeenCalled();
    });
  });

  describe("scene hooks", () => {
    it("runs beforeEnter and afterExit hooks around push / pop", async () => {
      const { manager, hooks } = setupWithHooks();
      const events: string[] = [];
      hooks.register({
        beforeEnter: (s) => {
          events.push(`before:${s.name}`);
        },
        afterExit: (s) => {
          events.push(`after:${s.name}`);
        },
      });
      const scene = new GameScene("game");
      await manager.push(scene);
      expect(events).toEqual(["before:game"]);
      expect(scene.enterCalled).toBe(true);
      await manager.pop();
      expect(events).toEqual(["before:game", "after:game"]);
    });

    it("awaits async beforeEnter hooks before onEnter fires", async () => {
      const { manager, hooks } = setupWithHooks();
      let hookCompleted = false;
      hooks.register({
        beforeEnter: () =>
          new Promise<void>((resolve) => {
            setTimeout(() => {
              hookCompleted = true;
              resolve();
            }, 0);
          }),
      });
      const scene = new GameScene("g");
      await manager.push(scene);
      expect(hookCompleted).toBe(true);
      expect(scene.enterCalled).toBe(true);
    });

    it("clears scoped services after afterExit", async () => {
      const { manager, hooks } = setupWithHooks();
      const key = new ServiceKey<string>("scoped-test", { scope: "scene" });
      let sawScoped: string | undefined;
      hooks.register({
        beforeEnter: (s) => {
          s.registerScoped(key, "hello");
        },
        afterExit: (s) => {
          sawScoped = s.tryResolveScoped(key);
        },
      });
      const scene = new GameScene("g");
      await manager.push(scene);
      await manager.pop();
      // afterExit hook should have seen the scoped value still present.
      expect(sawScoped).toBe("hello");
      // After pop, the map is cleared.
      expect(scene.tryResolveScoped(key)).toBeUndefined();
    });

    it("public registerScoped auto-clears on scene exit", async () => {
      const { manager } = setupWithHooks();
      const key = new ServiceKey<string>("scoped-public", { scope: "scene" });
      const scene = new GameScene("g");
      await manager.push(scene);
      scene.registerScoped(key, "world");
      expect(scene.tryResolveScoped(key)).toBe("world");
      await manager.pop();
      expect(scene.tryResolveScoped(key)).toBeUndefined();
    });

    it("_mountDetached runs hooks + onEnter without mutating the stack", async () => {
      const { manager, hooks } = setupWithHooks();
      let beforeCount = 0;
      hooks.register({
        beforeEnter: () => {
          beforeCount++;
        },
      });
      const detached = new GameScene("detached");
      await manager._mountDetached(detached);
      expect(beforeCount).toBe(1);
      expect(detached.enterCalled).toBe(true);
      expect(manager.all).toHaveLength(0);
    });

    it("_unmountDetached runs afterExit + onExit for a detached scene", async () => {
      const { manager, hooks } = setupWithHooks();
      let afterCount = 0;
      hooks.register({
        afterExit: () => {
          afterCount++;
        },
      });
      const detached = new GameScene("detached");
      await manager._mountDetached(detached);
      manager._unmountDetached(detached);
      expect(detached.exitCalled).toBe(true);
      expect(afterCount).toBe(1);
    });
  });

  describe("scene hooks (extended)", () => {
    it("runs beforeEnter for new before afterExit for old on replace", async () => {
      const { manager, hooks } = setupWithHooks();
      const events: string[] = [];
      hooks.register({
        beforeEnter: (s) => {
          events.push(`before:${s.name}`);
        },
        afterExit: (s) => {
          events.push(`after:${s.name}`);
        },
      });
      const first = new GameScene("first");
      await manager.push(first);
      const second = new GameScene("second");
      await manager.replace(second);
      // beforeEnter + preload for the new scene run before the old scene
      // is torn down, so a failed asset load can't leave the stack empty.
      expect(events).toEqual(["before:first", "before:second", "after:first"]);
    });

    it("runs afterExit hooks on popAll for every scene", async () => {
      const { manager, hooks } = setupWithHooks();
      const exited: string[] = [];
      hooks.register({
        afterExit: (s) => {
          exited.push(s.name);
        },
      });
      await manager.push(new GameScene("a"));
      await manager.push(new GameScene("b"));
      await manager.push(new GameScene("c"));
      await manager.popAll();
      // Popped top-to-bottom
      expect(exited).toEqual(["c", "b", "a"]);
    });
  });

  describe("reentrant calls", () => {
    it("defers a reentrant push from a lifecycle hook to after the current mutation", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { manager } = setup();
      const outer = new GameScene("outer");
      const reentrant = new GameScene("reentrant");
      let reentrantPushed = false;
      let depthAtReentryCall = -1;
      outer.onEnter = function () {
        this.enterCalled = true;
        // Reentrant call from inside onEnter — should be queued, not throw.
        // Read depth via the SceneManager's private state through a public probe:
        depthAtReentryCall = manager.all.length;
        manager.push(reentrant).then(() => {
          reentrantPushed = true;
        });
      };
      await manager.push(outer);
      // outer.onEnter ran while outer was already on the stack (length 1).
      expect(depthAtReentryCall).toBe(1);
      // Drain by awaiting another op; the reentrant push completes first.
      await manager.push(new GameScene("after"));
      expect(reentrantPushed).toBe(true);
      expect(manager.all).toEqual([outer, reentrant, manager.all[2]]);
      expect((manager.all[2] as GameScene).name).toBe("after");
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it("eventually completes a reentrant replace called from onEnter", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { manager } = setup();
      const first = new GameScene("first");
      const second = new GameScene("second");
      let replacePromise: Promise<void> | undefined;
      first.onEnter = function () {
        this.enterCalled = true;
        replacePromise = manager.replace(second);
      };
      await manager.push(first);
      await replacePromise;
      expect(manager.active).toBe(second);
      expect(manager.all.length).toBe(1);
      warnSpy.mockRestore();
    });

    it("defers a reentrant pop from a lifecycle hook", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { manager, hooks } = setupWithHooks();
      await manager.push(new GameScene("base"));
      let popPromise: Promise<unknown> | undefined;
      hooks.register({
        beforeEnter: () => {
          popPromise = manager.pop();
        },
      });
      await manager.push(new GameScene("trigger"));
      const popped = await popPromise;
      // The trigger scene was popped — base remains active.
      expect((popped as GameScene).name).toBe("trigger");
      expect((manager.active as GameScene).name).toBe("base");
      warnSpy.mockRestore();
    });
  });

  describe("pause/resume ordering", () => {
    it("fires onPause after onEnter during push", async () => {
      const { manager } = setupWithHooks();
      const events: string[] = [];
      class TrackedScene extends Scene {
        readonly name: string;
        constructor(name: string) {
          super();
          this.name = name;
        }
        onEnter() {
          events.push(`enter:${this.name}`);
        }
        onPause() {
          events.push(`pause:${this.name}`);
        }
      }
      const game = new TrackedScene("game");
      await manager.push(game);
      const menu = new TrackedScene("menu");
      await manager.push(menu);
      // game.onPause should fire AFTER menu.onEnter
      expect(events).toEqual(["enter:game", "enter:menu", "pause:game"]);
    });

    it("fires onResume after old scene exits during replace", async () => {
      const { manager } = setupWithHooks();
      const events: string[] = [];
      class TrackedScene extends Scene {
        readonly name: string;
        override readonly pauseBelow: boolean;
        constructor(name: string, pauseBelow = true) {
          super();
          this.name = name;
          this.pauseBelow = pauseBelow;
        }
        onEnter() {
          events.push(`enter:${this.name}`);
        }
        onResume() {
          events.push(`resume:${this.name}`);
        }
      }
      const game = new TrackedScene("game");
      await manager.push(game);
      const pause = new TrackedScene("pause", true);
      await manager.push(pause);
      events.length = 0; // reset

      const overlay = new TrackedScene("overlay", false);
      await manager.replace(overlay);
      // game.onResume should fire AFTER overlay.onEnter
      expect(events).toEqual(["enter:overlay", "resume:game"]);
    });
  });

  describe("transitions", () => {
    it("skips defaults on push, pop and replace while preserving lifecycle order", async () => {
      const { manager } = setup();
      const log: string[] = [];
      const transition = {
        duration: 0.5,
        begin: vi.fn(),
        tick: vi.fn(),
        end: vi.fn(),
      };
      class DefaultScene extends Scene {
        override readonly defaultTransition = transition;
        constructor(readonly name: string) {
          super();
        }
        onEnter() {
          log.push(`${this.name}:enter`);
        }
        onExit() {
          log.push(`${this.name}:exit`);
        }
        onPause() {
          log.push(`${this.name}:pause`);
        }
        onResume() {
          log.push(`${this.name}:resume`);
        }
      }
      const base = new DefaultScene("base");
      const overlay = new DefaultScene("overlay");
      const replacement = new DefaultScene("replacement");
      await manager.push(base, { transition: null });
      expect(log.splice(0)).toEqual(["base:enter"]);
      expect(manager.all).toEqual([base]);
      expect(manager.isTransitioning).toBe(false);

      await manager.push(overlay, { transition: null });
      expect(log.splice(0)).toEqual(["overlay:enter", "base:pause"]);
      expect(manager.all).toEqual([base, overlay]);
      expect(manager.isTransitioning).toBe(false);

      expect(await manager.pop({ transition: null })).toBe(overlay);
      expect(log.splice(0)).toEqual(["overlay:exit", "base:resume"]);
      expect(manager.all).toEqual([base]);
      expect(manager.isTransitioning).toBe(false);

      await manager.replace(replacement, { transition: null });
      expect(log).toEqual(["base:exit", "replacement:enter"]);
      expect(manager.all).toEqual([replacement]);
      expect(manager.isTransitioning).toBe(false);
      expect(transition.begin).not.toHaveBeenCalled();
      expect(transition.tick).not.toHaveBeenCalled();
      expect(transition.end).not.toHaveBeenCalled();
    });

    function makeFakeTransition(
      duration: number,
      log?: string[],
    ): {
      transition: SceneTransition;
      ticks: Array<{ dt: number; elapsed: number }>;
    } {
      const ticks: Array<{ dt: number; elapsed: number }> = [];
      return {
        ticks,
        transition: {
          duration,
          begin(ctx) {
            log?.push(`begin(${ctx.elapsed})`);
          },
          tick(dt, ctx) {
            ticks.push({ dt, elapsed: ctx.elapsed });
            log?.push(`tick(${dt},${ctx.elapsed})`);
          },
          end(ctx) {
            log?.push(`end(${ctx.elapsed})`);
          },
        },
      };
    }

    async function flush(): Promise<void> {
      await new Promise((r) => setTimeout(r, 0));
    }

    it("isTransitioning is true during a transition", async () => {
      const { manager } = setup();
      const scene = new GameScene("main");
      const { transition } = makeFakeTransition(100);
      const p = manager.push(scene, { transition });
      await flush();
      expect(manager.isTransitioning).toBe(true);
      manager._tickTransition(100);
      await p;
      expect(manager.isTransitioning).toBe(false);
    });

    it("isTransitioning is false when no transition is provided", async () => {
      const { manager } = setup();
      await manager.push(new GameScene("main"));
      expect(manager.isTransitioning).toBe(false);
    });

    it("_tickTransition advances elapsed and calls tick", async () => {
      const { manager } = setup();
      const { transition, ticks } = makeFakeTransition(100);
      const p = manager.push(new GameScene("a"), { transition });
      await flush();
      manager._tickTransition(16);
      expect(ticks).toHaveLength(1);
      expect(ticks[0]!.dt).toBe(16);
      expect(ticks[0]!.elapsed).toBe(16);
      manager._tickTransition(84);
      await p;
    });

    it("calls begin on first tick and end when elapsed >= duration", async () => {
      const { manager } = setup();
      const log: string[] = [];
      const { transition } = makeFakeTransition(50, log);
      const p = manager.push(new GameScene("a"), { transition });
      await flush();
      manager._tickTransition(20);
      expect(log).toContain("begin(0)");
      manager._tickTransition(30);
      expect(log).toContain("end(50)");
      expect(manager.isTransitioning).toBe(false);
      await p;
    });

    it("zero-duration transition calls begin and end immediately", async () => {
      const { manager } = setup();
      const log: string[] = [];
      const { transition } = makeFakeTransition(0, log);
      await manager.push(new GameScene("a"), { transition });
      expect(log).toContain("begin(0)");
      expect(log).toContain("end(0)");
      expect(manager.isTransitioning).toBe(false);
    });

    it("queues sequential pushes", async () => {
      const { manager } = setup();
      const { transition: t1 } = makeFakeTransition(100);
      const { transition: t2 } = makeFakeTransition(100);
      const p1 = manager.push(new GameScene("a"), { transition: t1 });
      const p2 = manager.push(new GameScene("b"), { transition: t2 });
      await flush();
      expect(manager.isTransitioning).toBe(true);
      manager._tickTransition(100);
      await p1;
      await flush();
      expect(manager.isTransitioning).toBe(true);
      manager._tickTransition(100);
      await p2;
      expect(manager.isTransitioning).toBe(false);
      expect(manager.all).toHaveLength(2);
    });

    it("popAll queues after an in-flight transition instead of cancelling it", async () => {
      const { manager } = setup();
      const log: string[] = [];
      const { transition } = makeFakeTransition(200, log);
      const pushPromise = manager.push(new GameScene("a"), { transition });
      await flush();
      manager._tickTransition(50);
      expect(manager.isTransitioning).toBe(true);

      const popAllPromise = manager.popAll();
      // Doesn't interrupt the in-flight transition.
      expect(manager.isTransitioning).toBe(true);
      expect(manager.all).toHaveLength(1);

      // Let the transition finish, then popAll runs.
      manager._tickTransition(200);
      await pushPromise;
      await popAllPromise;

      expect(log).toContain("end(200)");
      expect(manager.isTransitioning).toBe(false);
      expect(manager.all).toHaveLength(0);
    });

    it("pop with transition runs transition before removing", async () => {
      const { manager } = setup();
      await manager.push(new GameScene("a"));
      await manager.push(new GameScene("b"));
      const log: string[] = [];
      const { transition } = makeFakeTransition(100, log);
      const popPromise = manager.pop({ transition });
      await flush();
      expect(manager.all).toHaveLength(2);
      manager._tickTransition(100);
      const popped = await popPromise;
      expect(popped?.name).toBe("b");
      expect(manager.all).toHaveLength(1);
      expect(log).toContain("begin(0)");
      expect(log).toContain("end(100)");
    });

    it("settles the stack before scene:transition:ended on pop (#102)", async () => {
      const { manager, ctx } = setup();
      const bus = ctx.resolve(EventBusKey);
      await manager.push(new GameScene("a"));
      await manager.push(new GameScene("b"));

      let stackAtEnd: string[] | null = null;
      bus.on("scene:transition:ended", () => {
        stackAtEnd = manager.all.map((s) => s.name);
      });

      const { transition } = makeFakeTransition(100);
      const popPromise = manager.pop({ transition });
      await flush();
      manager._tickTransition(100);
      await popPromise;

      // The outgoing "b" must already be gone when `ended` fires.
      expect(stackAtEnd).toEqual(["a"]);
    });

    it("settles the stack before scene:transition:ended on replace (#102)", async () => {
      const { manager, ctx } = setup();
      const bus = ctx.resolve(EventBusKey);
      await manager.push(new GameScene("old"));

      let stackAtEnd: string[] | null = null;
      bus.on("scene:transition:ended", () => {
        stackAtEnd = manager.all.map((s) => s.name);
      });

      const { transition } = makeFakeTransition(100);
      const replacePromise = manager.replace(new GameScene("new"), {
        transition,
      });
      await flush();
      manager._tickTransition(100);
      await replacePromise;

      expect(stackAtEnd).toEqual(["new"]);
    });

    it("replace with transition keeps both scenes during transition", async () => {
      const { manager, ctx } = setup();
      const bus = ctx.resolve(EventBusKey);
      const replaceHandler = vi.fn();
      bus.on("scene:replaced", replaceHandler);

      const old = new GameScene("old");
      await manager.push(old);
      const log: string[] = [];
      const { transition } = makeFakeTransition(100, log);
      const replacePromise = manager.replace(new GameScene("new"), {
        transition,
      });
      await flush();
      expect(manager.all).toHaveLength(2);
      expect(old.exitCalled).toBe(false);

      manager._tickTransition(100);
      await replacePromise;

      expect(old.exitCalled).toBe(true);
      expect(manager.all).toHaveLength(1);
      expect(manager.active?.name).toBe("new");
      expect(replaceHandler).toHaveBeenCalledTimes(1);
      expect(log).toContain("end(100)");
    });

    it("emits scene:transition:started and scene:transition:ended events", async () => {
      const { manager, ctx } = setup();
      const bus = ctx.resolve(EventBusKey);
      const started = vi.fn();
      const ended = vi.fn();
      bus.on("scene:transition:started", started);
      bus.on("scene:transition:ended", ended);

      const { transition } = makeFakeTransition(50);
      const scene = new GameScene("a");
      const p = manager.push(scene, { transition });
      await flush();
      expect(started).toHaveBeenCalledWith({
        kind: "push",
        fromScene: undefined,
        toScene: scene,
      });
      manager._tickTransition(50);
      expect(ended).toHaveBeenCalledWith({
        kind: "push",
        fromScene: undefined,
        toScene: scene,
      });
      await p;
    });

    it("does not re-call begin if it throws on first tick", async () => {
      const { manager } = setup();
      let beginCalls = 0;
      const transition: SceneTransition = {
        duration: 100,
        begin() {
          beginCalls++;
          throw new Error("boom");
        },
        tick() {},
      };
      const p = manager.push(new GameScene("a"), { transition });
      await flush();
      manager._tickTransition(16);
      manager._tickTransition(16);
      manager._tickTransition(16);
      expect(beginCalls).toBe(1);
      manager._tickTransition(100);
      await p;
    });

    it("scene.isTransitioning reflects manager state", async () => {
      const { manager } = setup();
      const scene = new GameScene("a");
      const { transition } = makeFakeTransition(100);
      const p = manager.push(scene, { transition });
      await flush();
      expect(scene.isTransitioning).toBe(true);
      manager._tickTransition(100);
      await p;
      expect(scene.isTransitioning).toBe(false);
    });
  });

  describe("autoPause", () => {
    function setupWithHost() {
      _resetEntityIdCounter();
      const ctx = new EngineContext();
      ctx.register(QueryCacheKey, new QueryCache());
      const bus = new EventBus<EngineEvents>();
      ctx.register(EventBusKey, bus);
      const logger = new Logger({ level: LogLevel.Debug });
      const boundary = new ErrorBoundary(logger);
      ctx.register(ErrorBoundaryKey, boundary);
      const hooks = new SceneHookRegistry();
      hooks._setErrorBoundary(boundary);
      ctx.register(SceneHookRegistryKey, hooks);
      const host = new Host();
      ctx.register(HostKey, host);
      const manager = new SceneManager();
      ctx.register(SceneManagerKey, manager);
      manager._setContext(ctx);
      host._connect({
        events: bus,
        syncScenes: () => manager._syncHostPause(),
      });
      return { manager, ctx, host, hooks, boundary, setHost: driveHost(host) };
    }

    /** Let a queued stack mutation reach the hook it awaits. */
    function settle(): Promise<void> {
      return new Promise<void>((resolve) => setTimeout(resolve, 0));
    }

    it("defaults to off, and takes the value it already holds silently", () => {
      const { manager, setHost } = setupWithHost();
      expect(manager.autoPause).toBe(false);

      manager.autoPause = false;
      setHost({ activity: "inactive" });
      manager.autoPause = true;
      manager.autoPause = true;

      expect(manager._pausedByHost).toBe(true);
    });

    it("holds the stack paused while the host is inactive", async () => {
      const { manager, setHost } = setupWithHost();
      manager.autoPause = true;
      const a = new GameScene("a");
      const b = new OverlayScene();
      await manager.push(a);
      await manager.push(b);

      setHost({ activity: "inactive" });

      expect(a.isPaused).toBe(true);
      expect(b.isPaused).toBe(true);
      expect(manager.activeScenes).toEqual([]);
      expect(a.paused).toBe(false);
      expect(b.paused).toBe(false);

      setHost({ activity: "active" });

      expect(a.isPaused).toBe(false);
      expect(b.isPaused).toBe(false);
      expect(manager.activeScenes).toEqual([a, b]);
    });

    it("fires one hook per running scene; a paused scene gets neither", async () => {
      const { manager, setHost } = setupWithHost();
      manager.autoPause = true;
      const userPaused = new GameScene("userPaused");
      userPaused.paused = true;
      const covered = new GameScene("covered");
      const running = new GameScene("running");
      await manager.push(userPaused);
      await manager.push(covered);
      await manager.push(running);
      const pauses = vi.fn();
      const resumes = vi.fn();
      userPaused.onPause = pauses;
      userPaused.onResume = resumes;
      covered.onPause = pauses;
      covered.onResume = resumes;
      const runningPause = vi.fn();
      const runningResume = vi.fn();
      running.onPause = runningPause;
      running.onResume = runningResume;

      setHost({ visibility: "hidden" });
      expect(runningPause).toHaveBeenCalledOnce();
      expect(pauses).not.toHaveBeenCalled();

      setHost({ visibility: "visible" });
      expect(runningResume).toHaveBeenCalledOnce();
      expect(resumes).not.toHaveBeenCalled();
    });

    it("keeps a manual pause made while the host is inactive", async () => {
      const { manager, setHost } = setupWithHost();
      manager.autoPause = true;
      const scene = new GameScene("a");
      await manager.push(scene);
      setHost({ activity: "inactive" });
      const resume = vi.fn();
      scene.onResume = resume;

      scene.paused = true;
      setHost({ activity: "active" });

      expect(scene.isPaused).toBe(true);
      expect(resume).not.toHaveBeenCalled();
    });

    it("applies a manual unpause made while the host is inactive at the return", async () => {
      const { manager, setHost } = setupWithHost();
      manager.autoPause = true;
      const scene = new GameScene("a");
      scene.paused = true;
      await manager.push(scene);
      setHost({ activity: "inactive" });
      const resume = vi.fn();
      scene.onResume = resume;

      scene.paused = false;
      expect(resume).not.toHaveBeenCalled();

      setHost({ activity: "active" });
      expect(resume).toHaveBeenCalledOnce();
      expect(scene.isPaused).toBe(false);
    });

    it("enters a scene pushed while the host is inactive paused", async () => {
      const { manager, setHost } = setupWithHost();
      manager.autoPause = true;
      setHost({ activity: "inactive" });
      const order: string[] = [];
      const scene = new GameScene("late");
      scene.onEnter = () => order.push("enter");
      scene.onPause = () => order.push("pause");
      scene.onResume = () => order.push("resume");

      await manager.push(scene);
      expect(order).toEqual(["enter", "pause"]);
      expect(scene.isPaused).toBe(true);

      setHost({ activity: "active" });
      expect(order).toEqual(["enter", "pause", "resume"]);
    });

    it("exits a scene popped while the host is inactive without resuming it", async () => {
      const { manager, setHost } = setupWithHost();
      manager.autoPause = true;
      const scene = new GameScene("a");
      await manager.push(scene);
      setHost({ activity: "inactive" });
      const resume = vi.fn();
      scene.onResume = resume;

      await manager.pop();
      expect(scene.exitCalled).toBe(true);

      setHost({ activity: "active" });
      expect(resume).not.toHaveBeenCalled();
    });

    it("takes effect the moment it is switched on or off", async () => {
      const { manager, setHost } = setupWithHost();
      const scene = new GameScene("a");
      await manager.push(scene);
      setHost({ activity: "inactive" });
      expect(scene.isPaused).toBe(false);

      manager.autoPause = true;
      expect(scene.isPaused).toBe(true);
      expect(scene.pauseCalled).toBe(true);

      manager.autoPause = false;
      expect(scene.isPaused).toBe(false);
      expect(scene.resumeCalled).toBe(true);

      setHost({ activity: "active" });
      const pause = vi.fn();
      scene.onPause = pause;
      manager.autoPause = true;
      manager.autoPause = false;
      expect(pause).not.toHaveBeenCalled();
    });

    it("fires nothing when the state it syncs to is unchanged", async () => {
      const { manager, setHost } = setupWithHost();
      manager.autoPause = true;
      const scene = new GameScene("a");
      await manager.push(scene);
      setHost({ activity: "inactive" });
      const pause = vi.fn();
      scene.onPause = pause;

      manager._syncHostPause();

      expect(pause).not.toHaveBeenCalled();
    });

    it("fires one hook each when the host turns inactive during a push", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { manager, hooks, setHost } = setupWithHost();
      manager.autoPause = true;
      const below = new GameScene("below");
      await manager.push(below);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      hooks.register({ beforeEnter: () => gate });
      const pushed = new OverlayScene();
      const belowPause = vi.fn();
      const pushedPause = vi.fn();
      below.onPause = belowPause;
      pushed.onPause = pushedPause;

      const pending = manager.push(pushed);
      await settle();
      setHost({ activity: "inactive" });
      release();
      await pending;

      expect(belowPause).toHaveBeenCalledOnce();
      expect(pushedPause).toHaveBeenCalledOnce();
      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it("fires no hook on a scene a host-driven onResume keeps paused by hand", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { manager, setHost } = setupWithHost();
      manager.autoPause = true;
      const below = new GameScene("below");
      const top = new OverlayScene();
      await manager.push(below);
      await manager.push(top);
      setHost({ activity: "inactive" });
      const topPause = vi.fn();
      const topResume = vi.fn();
      top.onPause = topPause;
      top.onResume = topResume;
      below.onResume = () => {
        top.paused = true;
      };

      setHost({ activity: "active" });

      // `top` was reported paused when the host turned inactive and is still
      // paused, so neither of its hooks runs.
      expect(top.isPaused).toBe(true);
      expect(topPause).not.toHaveBeenCalled();
      expect(topResume).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it("fires onPause once for autoPause switched on in onEnter while the host is inactive", async () => {
      const { manager, setHost } = setupWithHost();
      setHost({ focus: "unfocused" });
      const order: string[] = [];
      const below = new GameScene("below");
      below.onPause = () => order.push("below:pause");
      below.onResume = () => order.push("below:resume");
      await manager.push(below);
      const scene = new OverlayScene();
      scene.onEnter = () => {
        order.push("enter");
        manager.autoPause = true;
      };
      scene.onPause = () => order.push("pause");
      scene.onResume = () => order.push("resume");

      await manager.push(scene);
      expect(order).toEqual(["enter", "below:pause", "pause"]);

      setHost({ focus: "focused" });
      expect(order).toEqual([
        "enter",
        "below:pause",
        "pause",
        "below:resume",
        "resume",
      ]);
    });

    it("fires one hook for a manual pause made during a push", async () => {
      const { manager, hooks } = setupWithHost();
      const below = new GameScene("below");
      await manager.push(below);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      hooks.register({ beforeEnter: () => gate });
      const belowPause = vi.fn();
      below.onPause = belowPause;

      const pending = manager.push(new OverlayScene());
      await settle();
      below.paused = true;
      release();
      await pending;

      expect(belowPause).toHaveBeenCalledOnce();
    });

    it("fires one hook each when the host turns inactive during a replace", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { manager, hooks, setHost } = setupWithHost();
      manager.autoPause = true;
      const bottom = new GameScene("bottom");
      const leaving = new OverlayScene();
      await manager.push(bottom);
      await manager.push(leaving);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      hooks.register({ beforeEnter: () => gate });
      const arriving = new OverlayScene();
      const bottomPause = vi.fn();
      const arrivingPause = vi.fn();
      bottom.onPause = bottomPause;
      arriving.onPause = arrivingPause;

      const pending = manager.replace(arriving);
      await settle();
      setHost({ activity: "inactive" });
      release();
      await pending;

      expect(bottomPause).toHaveBeenCalledOnce();
      expect(arrivingPause).toHaveBeenCalledOnce();
      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it("fires one hook for a manual pause made during a replace", async () => {
      const { manager, hooks } = setupWithHost();
      const bottom = new GameScene("bottom");
      await manager.push(bottom);
      await manager.push(new OverlayScene());
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      hooks.register({ beforeEnter: () => gate });
      const bottomPause = vi.fn();
      bottom.onPause = bottomPause;

      const pending = manager.replace(new OverlayScene());
      await settle();
      bottom.paused = true;
      release();
      await pending;

      expect(bottomPause).toHaveBeenCalledOnce();
    });

    it("reports a throwing onPause and stops the scenes after it", async () => {
      const { manager, boundary, setHost } = setupWithHost();
      manager.autoPause = true;
      const first = new RunningScene("first");
      const broken = new RunningScene("broken");
      const last = new RunningScene("last");
      await manager.push(first);
      await manager.push(broken);
      await manager.push(last);
      broken.onPause = () => {
        throw new Error("pause failed");
      };
      const brokenResume = vi.fn();
      broken.onResume = brokenResume;
      const lastPause = vi.fn();
      const lastResume = vi.fn();
      last.onPause = lastPause;
      last.onResume = lastResume;

      expect(() => setHost({ activity: "inactive" })).toThrow("pause failed");

      expect(lastPause).not.toHaveBeenCalled();
      expect(first.isPaused).toBe(true);
      expect(broken.isPaused).toBe(true);
      expect(last.isPaused).toBe(true);
      expect(boundary.getCallbackErrors()).toHaveLength(1);
      expect(boundary.getCallbackErrors()[0]).toMatchObject({
        kind: "Scene onPause hook",
        scene: "broken",
      });

      setHost({ activity: "active" });
      expect(first.isPaused).toBe(false);
      expect(broken.isPaused).toBe(false);
      expect(last.isPaused).toBe(false);
      // `broken` was reported paused when its `onPause` ran, so the return
      // resumes it once.
      expect(brokenResume).toHaveBeenCalledOnce();
      // `last` was never reported paused, so the return fires no hook on it.
      expect(lastPause).not.toHaveBeenCalled();
      expect(lastResume).not.toHaveBeenCalled();
    });

    it("leaves a detached scene running", async () => {
      const { manager, setHost } = setupWithHost();
      manager.autoPause = true;
      const detached = new GameScene("detached");
      await manager._mountDetached(detached);

      setHost({ activity: "inactive" });

      expect(detached.isPaused).toBe(false);
    });

    it("never pauses without a host in the context", async () => {
      const { manager } = setup();
      manager.autoPause = true;
      const scene = new GameScene("a");
      await manager.push(scene);

      manager._syncHostPause();

      expect(scene.isPaused).toBe(false);
    });

    it("tears scenes down without resuming them", async () => {
      const { manager, setHost } = setupWithHost();
      manager.autoPause = true;
      const scene = new GameScene("a");
      await manager.push(scene);
      setHost({ activity: "inactive" });
      const resume = vi.fn();
      scene.onResume = resume;

      manager._destroy();

      expect(scene.exitCalled).toBe(true);
      expect(resume).not.toHaveBeenCalled();

      // A host signal that arrives after the teardown pauses nothing.
      setHost({ activity: "active" });
      setHost({ activity: "inactive" });

      expect(manager._pausedByHost).toBe(false);
      expect(resume).not.toHaveBeenCalled();
    });
  });

  describe("manual pause", () => {
    it("setting paused fires onPause and clearing it fires onResume", async () => {
      const { manager } = setup();
      const scene = new GameScene("a");
      await manager.push(scene);
      const onPause = vi.fn();
      const onResume = vi.fn();
      scene.onPause = onPause;
      scene.onResume = onResume;

      scene.paused = true;
      expect(onPause).toHaveBeenCalledOnce();
      expect(onResume).not.toHaveBeenCalled();

      scene.paused = false;
      expect(onResume).toHaveBeenCalledOnce();
    });

    it("writing the same value twice fires each hook once", async () => {
      const { manager } = setup();
      const scene = new GameScene("a");
      await manager.push(scene);
      const onPause = vi.fn();
      const onResume = vi.fn();
      scene.onPause = onPause;
      scene.onResume = onResume;

      scene.paused = true;
      scene.paused = true;
      expect(onPause).toHaveBeenCalledOnce();

      scene.paused = false;
      scene.paused = false;
      expect(onResume).toHaveBeenCalledOnce();
    });

    it("fires nothing when the scene is already stack-paused", async () => {
      const { manager } = setup();
      const below = new GameScene("below");
      await manager.push(below);
      await manager.push(new GameScene("top")); // pauseBelow default: true
      expect(below.isPaused).toBe(true);
      const onPause = vi.fn();
      const onResume = vi.fn();
      below.onPause = onPause;
      below.onResume = onResume;

      // Manual flag flips change nothing effective while stack-paused.
      below.paused = true;
      expect(onPause).not.toHaveBeenCalled();
      below.paused = false;
      expect(onResume).not.toHaveBeenCalled();
    });

    it("pre-push writes fire nothing; the push fires onPause once", async () => {
      const { manager } = setup();
      const scene = new GameScene("a");
      const onPause = vi.fn();
      scene.onPause = onPause;

      scene.paused = true;
      expect(onPause).not.toHaveBeenCalled();

      await manager.push(scene);
      expect(onPause).toHaveBeenCalledOnce();
    });

    it("fires one onPause for a pause written in onEnter, and one onResume when it is cleared", async () => {
      const { manager } = setup();
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const onPause = vi.fn();
      const onResume = vi.fn();
      class SelfPausing extends GameScene {
        override onEnter() {
          super.onEnter();
          this.paused = true;
        }
        override onPause() {
          onPause();
        }
        override onResume() {
          onResume();
        }
      }
      const scene = new SelfPausing("a");

      await manager.push(scene);
      expect(onPause).toHaveBeenCalledOnce();

      scene.paused = false;
      expect(onResume).toHaveBeenCalledOnce();
      expect(onPause).toHaveBeenCalledOnce();
      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it("popping a paused scene fires onExit but not onResume on it", async () => {
      const { manager } = setup();
      const scene = new GameScene("a");
      await manager.push(scene);
      scene.paused = true;
      const onResume = vi.fn();
      scene.onResume = onResume;

      await manager.pop();
      expect(scene.exitCalled).toBe(true);
      expect(onResume).not.toHaveBeenCalled();
    });
  });

  describe("lifecycle hook errors (with an error boundary wired)", () => {
    function setupWithBoundary() {
      _resetEntityIdCounter();
      const ctx = new EngineContext();
      ctx.register(QueryCacheKey, new QueryCache());
      ctx.register(EventBusKey, new EventBus<EngineEvents>());
      const logger = new Logger({ level: LogLevel.Debug });
      const boundary = new ErrorBoundary(logger);
      ctx.register(ErrorBoundaryKey, boundary);
      const host = new Host();
      ctx.register(HostKey, host);
      const manager = new SceneManager();
      ctx.register(SceneManagerKey, manager);
      manager._setContext(ctx);
      host._connect({
        events: ctx.resolve(EventBusKey) as EventBus<EngineEvents>,
        syncScenes: () => manager._syncHostPause(),
      });
      return { manager, ctx, boundary, host };
    }

    it("a throwing transition step is reported through the boundary and the transition still settles", async () => {
      const { manager, boundary } = setupWithBoundary();
      const transition: SceneTransition = {
        duration: 0,
        begin() {
          throw new Error("begin failed");
        },
        tick() {},
        end() {},
      };
      await manager.push(new GameScene("a"), { transition });
      expect(manager.active?.name).toBe("a");
      expect(manager.isTransitioning).toBe(false);
      expect(boundary.getCallbackErrors().at(-1)).toMatchObject({
        kind: "Scene transition begin",
        scene: "a",
        event: "push",
      });
    });

    it("a throwing onEnter is reported and still rejects push()", async () => {
      const { manager, boundary } = setupWithBoundary();
      class BrokenEnter extends GameScene {
        override onEnter(): void {
          throw new Error("setup failed");
        }
      }
      const scene = new BrokenEnter("broken");

      await expect(manager.push(scene)).rejects.toThrow("setup failed");

      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene onEnter hook",
        scene: "broken",
        error: "setup failed",
      });
    });

    it("a throwing onExit is reported and still rejects pop()", async () => {
      const { manager, boundary } = setupWithBoundary();
      class BrokenExit extends GameScene {
        override onExit(): void {
          throw new Error("teardown failed");
        }
      }
      const scene = new BrokenExit("broken");
      await manager.push(scene);

      await expect(manager.pop()).rejects.toThrow("teardown failed");

      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene onExit hook",
        scene: "broken",
      });
    });

    it("a throwing manual onPause is reported and still propagates from the setter", async () => {
      const { manager, boundary } = setupWithBoundary();
      class BrokenPause extends GameScene {
        override onPause(): void {
          throw new Error("pause failed");
        }
      }
      const scene = new BrokenPause("broken");
      await manager.push(scene);

      expect(() => {
        scene.paused = true;
      }).toThrow("pause failed");

      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene onPause hook",
        scene: "broken",
      });
    });

    it("a throwing stack-driven onPause is reported and still rejects push()", async () => {
      const { manager, boundary } = setupWithBoundary();
      class BrokenPause extends GameScene {
        override onPause(): void {
          throw new Error("pause failed");
        }
      }
      const below = new BrokenPause("below");
      await manager.push(below);

      await expect(manager.push(new GameScene("top"))).rejects.toThrow(
        "pause failed",
      );

      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene onPause hook",
        scene: "below",
      });
    });

    it("a throwing beforeEnter hook is reported and still rejects push()", async () => {
      const ctx = new EngineContext();
      ctx.register(QueryCacheKey, new QueryCache());
      ctx.register(EventBusKey, new EventBus<EngineEvents>());
      const logger = new Logger({ level: LogLevel.Debug });
      const boundary = new ErrorBoundary(logger);
      ctx.register(ErrorBoundaryKey, boundary);
      const hooks = new SceneHookRegistry();
      hooks._setErrorBoundary(boundary);
      ctx.register(SceneHookRegistryKey, hooks);
      hooks.register({
        beforeEnter: () => {
          throw new Error("plugin setup failed");
        },
      });
      const manager = new SceneManager();
      ctx.register(SceneManagerKey, manager);
      manager._setContext(ctx);

      await expect(manager.push(new GameScene("broken"))).rejects.toThrow(
        "plugin setup failed",
      );

      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene beforeEnter hook",
        scene: "broken",
      });
    });

    it("a throwing afterExit hook is reported and the remaining hooks still run", async () => {
      const ctx = new EngineContext();
      ctx.register(QueryCacheKey, new QueryCache());
      ctx.register(EventBusKey, new EventBus<EngineEvents>());
      const logger = new Logger({ level: LogLevel.Debug });
      const boundary = new ErrorBoundary(logger);
      ctx.register(ErrorBoundaryKey, boundary);
      const hooks = new SceneHookRegistry();
      hooks._setErrorBoundary(boundary);
      ctx.register(SceneHookRegistryKey, hooks);
      const later = vi.fn();
      hooks.register({
        afterExit: () => {
          throw new Error("plugin teardown failed");
        },
      });
      hooks.register({ afterExit: later });
      const manager = new SceneManager();
      ctx.register(SceneManagerKey, manager);
      manager._setContext(ctx);
      await manager.push(new GameScene("leaving"));

      const popped = await manager.pop();

      expect(popped?.name).toBe("leaving");
      expect(later).toHaveBeenCalledOnce();
      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene afterExit hook",
        scene: "leaving",
        error: "plugin teardown failed",
      });
    });

    it("a rejecting async afterExit hook is reported and the remaining hooks still run", async () => {
      const ctx = new EngineContext();
      ctx.register(QueryCacheKey, new QueryCache());
      ctx.register(EventBusKey, new EventBus<EngineEvents>());
      const logger = new Logger({ level: LogLevel.Debug });
      const boundary = new ErrorBoundary(logger);
      ctx.register(ErrorBoundaryKey, boundary);
      const hooks = new SceneHookRegistry();
      hooks._setErrorBoundary(boundary);
      ctx.register(SceneHookRegistryKey, hooks);
      const later = vi.fn();
      hooks.register({
        // Typed void-returning; an async hook still assigns to it.
        afterExit: async () => {
          throw new Error("async plugin teardown failed");
        },
      });
      hooks.register({ afterExit: later });
      const manager = new SceneManager();
      ctx.register(SceneManagerKey, manager);
      manager._setContext(ctx);
      await manager.push(new GameScene("leaving"));

      const popped = await manager.pop();
      expect(popped?.name).toBe("leaving");
      expect(later).toHaveBeenCalledOnce();
      // The rejection settles after pop() returns; flush microtasks.
      await Promise.resolve();

      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene afterExit hook",
        scene: "leaving",
        error: "async plugin teardown failed",
      });
    });

    it("a throwing onPause is reported when the host turns inactive", async () => {
      const { manager, boundary, host } = setupWithBoundary();
      class BrokenPause extends GameScene {
        override onPause(): void {
          throw new Error("host pause failed");
        }
      }
      const scene = new BrokenPause("broken");
      await manager.push(scene);
      manager.autoPause = true;
      const setHost = driveHost(host);

      expect(() => setHost({ activity: "inactive" })).toThrow(
        "host pause failed",
      );

      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene onPause hook",
        scene: "broken",
      });
    });

    it("a throwing onResume is reported when the host becomes active", async () => {
      const { manager, boundary, host } = setupWithBoundary();
      class BrokenResume extends GameScene {
        override onResume(): void {
          throw new Error("host resume failed");
        }
      }
      const scene = new BrokenResume("broken");
      await manager.push(scene);
      manager.autoPause = true;
      const setHost = driveHost(host);
      setHost({ activity: "inactive" }); // pauses cleanly — onResume is the broken hook
      expect(scene.isPaused).toBe(true);

      expect(() => setHost({ activity: "active" })).toThrow(
        "host resume failed",
      );

      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene onResume hook",
        scene: "broken",
      });
    });

    it("a throwing onEnter is reported when mounting a detached scene", async () => {
      const { manager, boundary } = setupWithBoundary();
      class BrokenEnter extends GameScene {
        override onEnter(): void {
          throw new Error("detached enter failed");
        }
      }
      const scene = new BrokenEnter("broken");

      await expect(manager._mountDetached(scene)).rejects.toThrow(
        "detached enter failed",
      );

      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene onEnter hook",
        scene: "broken",
      });
    });

    it("a throwing onExit is reported when unmounting a detached scene", async () => {
      const { manager, boundary } = setupWithBoundary();
      class BrokenExit extends GameScene {
        override onExit(): void {
          throw new Error("detached exit failed");
        }
      }
      const scene = new BrokenExit("broken");
      await manager._mountDetached(scene);

      expect(() => manager._unmountDetached(scene)).toThrow(
        "detached exit failed",
      );

      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene onExit hook",
        scene: "broken",
      });
    });

    it("a throwing onExit is reported when the manager is destroyed", async () => {
      const { manager, boundary } = setupWithBoundary();
      class BrokenExit extends GameScene {
        override onExit(): void {
          throw new Error("destroy teardown failed");
        }
      }
      const scene = new BrokenExit("broken");
      await manager.push(scene);

      expect(() => manager._destroy()).toThrow("destroy teardown failed");

      const errors = boundary.getCallbackErrors();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        kind: "Scene onExit hook",
        scene: "broken",
      });
    });
  });

  describe("after destroy", () => {
    it("ignores a push and says so, instead of leaving a dead scene behind", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { manager } = setup();
      await manager.push(new GameScene("main"));
      manager._destroy();

      const late = new GameScene("late");
      await manager.push(late);

      expect(late.enterCalled).toBe(false);
      expect(manager.all).toEqual([]);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("SceneManager.push() ignored"),
      );
      warnSpy.mockRestore();
    });

    it("ignores pop, replace and popAll the same way", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { manager } = setup();
      await manager.push(new GameScene("main"));
      manager._destroy();

      expect(await manager.pop()).toBeUndefined();
      await manager.replace(new GameScene("replacement"));
      await manager.popAll();

      expect(manager.all).toEqual([]);
      const warned = warnSpy.mock.calls.map((call) => String(call[0]));
      for (const method of ["pop", "replace", "popAll"]) {
        expect(
          warned.some((message) =>
            message.includes(`SceneManager.${method}() ignored`),
          ),
        ).toBe(true);
      }
      warnSpy.mockRestore();
    });

    it("stays silent for work queued before the teardown landed", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { manager } = setup();
      const scene = new GameScene("queued");

      // The push is queued on the pending chain and only reaches its work
      // callback after _destroy() runs — losing it is the expected outcome of
      // a teardown landing mid-flight, not a caller mistake, so no warning.
      const pending = manager.push(scene);
      manager._destroy();
      await pending;

      expect(scene.enterCalled).toBe(false);
      expect(manager.all).toEqual([]);
      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });
  });
});
