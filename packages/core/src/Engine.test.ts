import { describe, it, expect, vi, beforeEach } from "vitest";
import { Engine } from "./Engine.js";
import { Scene } from "./Scene.js";
import { Component } from "./Component.js";
import { System } from "./System.js";
import { Phase } from "./types.js";
import type { Plugin } from "./types.js";
import { Entity, _resetEntityIdCounter } from "./Entity.js";
import { defineEvent } from "./EventToken.js";
import { Process } from "./Process.js";
import { ProcessComponent } from "./ProcessComponent.js";
import { EntityPool } from "./EntityPool.js";
import { InspectorPlugin } from "./InspectorPlugin.js";
import { LogLevel } from "./Logger.js";
import {
  EngineKey,
  EventBusKey,
  SceneManagerKey,
  LoggerKey,
  QueryCacheKey,
  ErrorBoundaryKey,
  GameLoopKey,
  InspectorKey,
  SystemSchedulerKey,
  HostKey,
} from "./EngineContext.js";
import { TestHostPlugin } from "./test-utils.js";

class TestScene extends Scene {
  readonly name = "test";
  entered = false;
  onEnter() {
    this.entered = true;
  }
}

class UpdatingComponent extends Component {
  calls: number[] = [];
  update(dt: number) {
    this.calls.push(dt);
  }
}

class FixedUpdatingComponent extends Component {
  calls: number[] = [];
  fixedUpdate(dt: number) {
    this.calls.push(dt);
  }
}

class CrashingComponent extends Component {
  update() {
    throw new Error("crash!");
  }
}

class CountingSystem extends System {
  readonly phase = Phase.Update;
  updates = 0;
  unregisters = 0;
  update() {
    this.updates++;
  }
  onUnregister() {
    this.unregisters++;
  }
}

beforeEach(() => {
  _resetEntityIdCounter();
});

describe("Engine", () => {
  describe("construction", () => {
    it("creates all core services", async () => {
      const engine = new Engine();
      expect(engine.context).toBeDefined();
      expect(engine.events).toBeDefined();
      expect(engine.loop).toBeDefined();
      expect(engine.logger).toBeDefined();
      expect(engine.scenes).toBeDefined();
      expect(engine.sceneRandom).toBeDefined();
    });

    it("registers well-known services in context", async () => {
      const engine = new Engine();
      expect(engine.context.resolve(EngineKey)).toBe(engine);
      expect(engine.context.resolve(EventBusKey)).toBe(engine.events);
      expect(engine.context.resolve(SceneManagerKey)).toBe(engine.scenes);
      expect(engine.context.resolve(LoggerKey)).toBe(engine.logger);
      expect(engine.context.resolve(GameLoopKey)).toBe(engine.loop);
      expect(engine.context.has(QueryCacheKey)).toBe(true);
      expect(engine.context.has(ErrorBoundaryKey)).toBe(true);
    });

    it("installs no Inspector unless a plugin does", async () => {
      const engine = new Engine({ debug: true });
      await engine.start();
      expect(engine.context.has(InspectorKey)).toBe(false);
      engine.destroy();
    });
  });

  describe("plugins", () => {
    it("use() is chainable", async () => {
      const engine = new Engine();
      const plugin: Plugin = { name: "test", version: "1.0.0" };
      expect(engine.use(plugin)).toBe(engine);
    });

    it("throws on duplicate plugin name", async () => {
      const engine = new Engine();
      const a: Plugin = { name: "test", version: "1.0.0" };
      const b: Plugin = { name: "test", version: "2.0.0" };
      engine.use(a);
      expect(() => engine.use(b)).toThrow(
        'Plugin "test" is already registered.',
      );
    });

    it("throws on use() after start()", async () => {
      const engine = new Engine();
      await engine.start();
      expect(() => engine.use({ name: "late", version: "1.0.0" })).toThrow(
        "Cannot register plugins after engine has started.",
      );
      engine.destroy();
    });

    it("installs plugins in dependency order", async () => {
      const order: string[] = [];
      const engine = new Engine();
      engine
        .use({
          name: "b",
          version: "1.0.0",
          dependencies: ["a"],
          install: () => {
            order.push("b");
          },
        })
        .use({
          name: "a",
          version: "1.0.0",
          install: () => {
            order.push("a");
          },
        });
      await engine.start();
      expect(order).toEqual(["a", "b"]);
      engine.destroy();
    });

    it("throws on missing dependency", async () => {
      const engine = new Engine();
      engine.use({
        name: "orphan",
        version: "1.0.0",
        dependencies: ["missing"],
      });
      await expect(engine.start()).rejects.toThrow(
        'Plugin "orphan" depends on "missing"',
      );
    });

    it("throws on circular dependency", async () => {
      const engine = new Engine();
      engine
        .use({ name: "a", version: "1.0.0", dependencies: ["b"] })
        .use({ name: "b", version: "1.0.0", dependencies: ["a"] });
      await expect(engine.start()).rejects.toThrow("Circular dependency");
    });

    it("calls onStart on plugins", async () => {
      const onStart = vi.fn();
      const engine = new Engine();
      engine.use({ name: "test", version: "1.0.0", onStart });
      await engine.start();
      expect(onStart).toHaveBeenCalledOnce();
      engine.destroy();
    });

    it("calls onDestroy on plugins in reverse order", async () => {
      const order: string[] = [];
      const engine = new Engine();
      engine
        .use({
          name: "a",
          version: "1.0.0",
          onDestroy: () => order.push("a"),
        })
        .use({
          name: "b",
          version: "1.0.0",
          onDestroy: () => order.push("b"),
        });
      await engine.start();
      engine.destroy();
      expect(order).toEqual(["b", "a"]);
    });

    it("calls onDestroy in reverse topological order (dependents first)", async () => {
      const order: string[] = [];
      const engine = new Engine();
      // "c" depends on "b", "b" depends on "a"
      // Install order: a → b → c
      // Destroy order should be: c → b → a (reverse topological)
      engine
        .use({
          name: "c",
          version: "1.0.0",
          dependencies: ["b"],
          onDestroy: () => order.push("c"),
        })
        .use({
          name: "a",
          version: "1.0.0",
          onDestroy: () => order.push("a"),
        })
        .use({
          name: "b",
          version: "1.0.0",
          dependencies: ["a"],
          onDestroy: () => order.push("b"),
        });
      await engine.start();
      engine.destroy();
      expect(order).toEqual(["c", "b", "a"]);
    });
  });

  describe("runtime system registration", () => {
    it("a system added after start() gets its context and onRegister", async () => {
      const engine = new Engine();
      await engine.start();

      const events: string[] = [];
      class LateSystem extends System {
        readonly phase = Phase.Update;
        override onRegister(): void {
          // use() resolves through the context set on registration.
          events.push(`registered:${this.use(EngineKey) === engine}`);
        }
        override onUnregister(): void {
          events.push("unregistered");
        }
        update(): void {}
      }

      engine.context.resolve(SystemSchedulerKey).add(new LateSystem());
      expect(events).toEqual(["registered:true"]);

      engine.destroy();
      expect(events).toEqual(["registered:true", "unregistered"]);
    });
  });

  describe("game loop integration", () => {
    it("start() begins the loop", async () => {
      const engine = new Engine();
      await engine.start();
      expect(engine.loop.isRunning).toBe(true);
      engine.destroy();
    });

    it("destroy() stops the loop", async () => {
      const engine = new Engine();
      await engine.start();
      engine.destroy();
      expect(engine.loop.isRunning).toBe(false);
    });

    it("double start is a no-op", async () => {
      const engine = new Engine();
      await engine.start();
      await engine.start(); // should not throw
      engine.destroy();
    });
  });

  describe("single-use lifecycle", () => {
    it("start() after destroy() throws and names the alternatives", async () => {
      const engine = new Engine();
      await engine.start();
      engine.destroy();

      await expect(engine.start()).rejects.toThrow(
        "Engine.start() cannot be called after destroy()",
      );
      await expect(engine.start()).rejects.toThrow("scenes.replace");
    });

    it("start() throws even when destroy() ran without a prior start()", async () => {
      const engine = new Engine();
      engine.destroy();

      await expect(engine.start()).rejects.toThrow(
        "Engine.start() cannot be called after destroy()",
      );
      expect(engine.loop.isRunning).toBe(false);
    });

    it("the rejected restart re-runs nothing: no duplicate systems, no live loop", async () => {
      const install = vi.fn();
      const onStart = vi.fn();
      const system = new CountingSystem();
      const engine = new Engine();
      engine.use({
        name: "counting",
        version: "1.0.0",
        install,
        registerSystems: (scheduler) => scheduler.add(system),
        onStart,
      });
      await engine.start();
      const scheduler = engine.context.resolve(SystemSchedulerKey);
      const systemCount = scheduler.getAllSystems().length;
      engine.loop.tick(16);
      expect(system.updates).toBe(1);
      engine.destroy();

      await expect(engine.start()).rejects.toThrow();

      expect(install).toHaveBeenCalledOnce();
      expect(onStart).toHaveBeenCalledOnce();
      expect(scheduler.getAllSystems()).toHaveLength(systemCount);
      expect(engine.loop.isRunning).toBe(false);
      // A stopped loop ignores tick(), so the system stays at its pre-destroy count.
      engine.loop.tick(16);
      expect(system.updates).toBe(1);
    });

    it("destroy() is idempotent", async () => {
      const onDestroy = vi.fn();
      const system = new CountingSystem();
      const engine = new Engine();
      engine.use({
        name: "counting",
        version: "1.0.0",
        registerSystems: (scheduler) => scheduler.add(system),
        onDestroy,
      });
      await engine.start();

      engine.destroy();
      engine.destroy();

      expect(onDestroy).toHaveBeenCalledOnce();
      expect(system.unregisters).toBe(1);
    });

    it("use() after destroy() throws", async () => {
      const engine = new Engine();
      await engine.start();
      engine.destroy();

      expect(() => engine.use({ name: "late", version: "1.0.0" })).toThrow(
        "Cannot register plugins on a destroyed engine.",
      );
    });

    it("destroy() while startup awaits a plugin abandons the rest of startup", async () => {
      let release!: () => void;
      const installed = new Promise<void>((resolve) => {
        release = resolve;
      });
      const onStart = vi.fn();
      const engine = new Engine();
      engine.use({
        name: "slow",
        version: "1.0.0",
        install: () => installed,
        onStart,
      });

      const startPromise = engine.start();
      engine.destroy();
      release();
      await startPromise;

      expect(engine.loop.isRunning).toBe(false);
      expect(onStart).not.toHaveBeenCalled();
    });

    it("a plugin destroying the engine from onStart stops the remaining hooks", async () => {
      const laterOnStart = vi.fn();
      const engine = new Engine();
      engine
        .use({
          name: "first",
          version: "1.0.0",
          onStart: () => {
            engine.destroy();
          },
        })
        .use({
          name: "second",
          version: "1.0.0",
          dependencies: ["first"],
          onStart: laterOnStart,
        });

      await engine.start();

      expect(laterOnStart).not.toHaveBeenCalled();
      expect(engine.loop.isRunning).toBe(false);
    });

    it("a rejected start() is terminal and says so on retry", async () => {
      const onDestroy = vi.fn();
      const engine = new Engine();
      engine.use({
        name: "boom",
        version: "1.0.0",
        install: () => {
          throw new Error("install exploded");
        },
        onDestroy,
      });

      await expect(engine.start()).rejects.toThrow("install exploded");
      await expect(engine.start()).rejects.toThrow(
        "Engine.start() already failed on this instance",
      );
      expect(() => engine.use({ name: "late", version: "1.0.0" })).toThrow(
        "Cannot register plugins after start() failed on this instance.",
      );
      expect(engine.loop.isRunning).toBe(false);

      // destroy() stays available so the host can release what did install.
      engine.destroy();
      expect(onDestroy).toHaveBeenCalledOnce();
    });

    it("teardown runs every step when a plugin onDestroy throws, then rethrows", async () => {
      // Plugins are destroyed in reverse dependency order, so "base" tears down
      // after the plugin that throws.
      const baseDestroy = vi.fn();
      const system = new CountingSystem();
      const engine = new Engine();
      engine
        .use({
          name: "base",
          version: "1.0.0",
          registerSystems: (scheduler) => scheduler.add(system),
          onDestroy: baseDestroy,
        })
        .use({
          name: "top",
          version: "1.0.0",
          dependencies: ["base"],
          onDestroy: () => {
            throw new Error("teardown exploded");
          },
        });
      await engine.start();

      expect(() => engine.destroy()).toThrow("teardown exploded");

      expect(baseDestroy).toHaveBeenCalledOnce();
      expect(system.unregisters).toBe(1);
      expect(engine.loop.isRunning).toBe(false);
    });

    it("logs the teardown errors it does not rethrow", async () => {
      const engine = new Engine();
      engine
        .use({
          name: "base",
          version: "1.0.0",
          onDestroy: () => {
            throw new Error("base teardown exploded");
          },
        })
        .use({
          name: "top",
          version: "1.0.0",
          dependencies: ["base"],
          onDestroy: () => {
            throw new Error("top teardown exploded");
          },
        });
      await engine.start();
      const logged = vi
        .spyOn(engine.logger, "error")
        .mockImplementation(() => {});

      // Plugins tear down in reverse dependency order, so "top" throws first
      // and is the error that reaches the caller.
      expect(() => engine.destroy()).toThrow("top teardown exploded");

      expect(logged).toHaveBeenCalledWith(
        "Engine",
        expect.stringContaining("base teardown exploded"),
      );
      logged.mockRestore();
    });
  });

  describe("component update integration", () => {
    it("calls component.update(dt) during Update phase", async () => {
      const engine = new Engine();
      await engine.start();
      const scene = new TestScene();
      await engine.scenes.push(scene);
      const entity = scene.spawn("player");
      const comp = new UpdatingComponent();
      entity.add(comp);

      engine.loop.tick(16);
      expect(comp.calls.length).toBeGreaterThan(0);
      engine.destroy();
    });

    it("calls component.fixedUpdate(dt) during FixedUpdate phase", async () => {
      const engine = new Engine({ fixedTimestep: 0.016 });
      await engine.start();
      const scene = new TestScene();
      await engine.scenes.push(scene);
      const entity = scene.spawn("player");
      const comp = new FixedUpdatingComponent();
      entity.add(comp);

      engine.loop.tick(16); // 16ms → 0.016s, exactly one fixed step
      expect(comp.calls).toContain(0.016);
      engine.destroy();
    });

    it("advances fixed-clock processes per fixed step and frame-clock processes per frame", async () => {
      const engine = new Engine({ fixedTimestep: 0.016 });
      await engine.start();
      const scene = new TestScene();
      await engine.scenes.push(scene);
      const entity = scene.spawn("player");
      const pc = entity.add(new ProcessComponent());
      const fixedDts: number[] = [];
      const frameDts: number[] = [];
      pc.run(new Process({ update: (dt) => void fixedDts.push(dt) }), {
        clock: "fixed",
      });
      pc.run(new Process({ update: (dt) => void frameDts.push(dt) }));

      engine.loop.tick(8); // 8ms: no fixed step yet, one frame
      expect(fixedDts).toEqual([]);
      expect(frameDts).toEqual([0.008]);

      engine.loop.tick(8); // accumulator reaches 16ms: exactly one fixed step
      expect(fixedDts).toEqual([0.016]);
      expect(frameDts).toEqual([0.008, 0.008]);

      engine.loop.tick(32); // two fixed steps in one frame
      expect(fixedDts).toEqual([0.016, 0.016, 0.016]);
      expect(frameDts).toEqual([0.008, 0.008, 0.032]);
      engine.destroy();
    });

    it("a crashing component stops the loop and throws out of tick(), without being disabled", async () => {
      const engine = new Engine();
      await engine.start();
      const scene = new TestScene();
      await engine.scenes.push(scene);
      const entity = scene.spawn("buggy");
      const comp = new CrashingComponent();
      entity.add(comp);

      expect(() => engine.loop.tick(16)).toThrow("crash!");
      expect(comp.enabled).toBe(true);
      expect(engine.loop.isRunning).toBe(false);
      engine.destroy();
    });
  });

  describe("error handling", () => {
    it("a caller's own try/catch around a dispatching call leaves the loop running", async () => {
      const engine = new Engine();
      await engine.start();
      const scene = new TestScene();
      await engine.scenes.push(scene);
      const entity = scene.spawn("emitter");
      const Boom = defineEvent("boom");
      entity.on(Boom, () => {
        throw new Error("handler blew up");
      });

      let caught: unknown;
      try {
        entity.emit(Boom);
      } catch (err) {
        caught = err;
      }

      expect((caught as Error)?.message).toBe("handler blew up");
      expect(engine.loop.isRunning).toBe(true);
      engine.destroy();
    });
  });

  describe("entity lifecycle integration", () => {
    it("deferred entity destruction happens in endOfFrame", async () => {
      const engine = new Engine();
      await engine.start();
      const scene = new TestScene();
      await engine.scenes.push(scene);
      const entity = scene.spawn("doomed");
      entity.destroy();

      // Entity is still in scene before tick
      expect(scene.getEntities().size).toBe(1);
      engine.loop.tick(16);
      // Entity is removed after endOfFrame
      expect(scene.getEntities().size).toBe(0);
      engine.destroy();
    });
  });

  describe("events", () => {
    it("emits engine:started on start", async () => {
      const handler = vi.fn();
      const engine = new Engine();
      engine.events.on("engine:started", handler);
      await engine.start();
      expect(handler).toHaveBeenCalledOnce();
      engine.destroy();
    });

    it("emits engine:stopped on destroy", async () => {
      const handler = vi.fn();
      const engine = new Engine();
      engine.events.on("engine:stopped", handler);
      await engine.start();
      engine.destroy();
      expect(handler).toHaveBeenCalledOnce();
    });
  });

  describe("debug mode", () => {
    it("exposes __yage__ on globalThis when debug is true", async () => {
      const engine = new Engine({ debug: true });
      engine.use(new InspectorPlugin());
      await engine.start();
      const yageGlobal = (globalThis as Record<string, unknown>)["__yage__"] as
        | Record<string, unknown>
        | undefined;
      expect(yageGlobal).toBeDefined();
      if (yageGlobal) {
        expect(yageGlobal["inspector"]).toBe(
          engine.context.resolve(InspectorKey),
        );
        expect(yageGlobal["logger"]).toBe(engine.logger);
      }
      engine.destroy();
    });

    it("publishes __yage__ without an inspector and warns once when none is installed", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const engine = new Engine({ debug: true });
        await engine.start();
        const yageGlobal = (globalThis as Record<string, unknown>)[
          "__yage__"
        ] as Record<string, unknown>;
        expect(yageGlobal["inspector"]).toBeUndefined();
        expect(yageGlobal["logger"]).toBe(engine.logger);
        const warnings = warn.mock.calls.filter((call) =>
          String(call[0]).includes("without an inspector"),
        );
        expect(warnings).toHaveLength(1);
        engine.destroy();
      } finally {
        warn.mockRestore();
      }
    });

    it("does not warn about a missing inspector when one is installed or debug is off", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const withInspector = new Engine({ debug: true });
        withInspector.use(new InspectorPlugin());
        await withInspector.start();
        withInspector.destroy();

        const withoutDebug = new Engine();
        await withoutDebug.start();
        withoutDebug.destroy();

        expect(
          warn.mock.calls.some((call) =>
            String(call[0]).includes("without an inspector"),
          ),
        ).toBe(false);
      } finally {
        warn.mockRestore();
      }
    });

    it("removes __yage__ from globalThis on destroy when debug is true", async () => {
      const engine = new Engine({ debug: true });
      await engine.start();
      expect("__yage__" in globalThis).toBe(true);
      engine.destroy();
      expect("__yage__" in globalThis).toBe(false);
    });

    it("leaves a newer engine's debug API in place on destroy", async () => {
      const first = new Engine({ debug: true });
      const second = new Engine({ debug: true });
      first.use(new InspectorPlugin());
      second.use(new InspectorPlugin());
      await first.start();
      await second.start();
      const host = globalThis as Record<string, unknown>;
      const published = host["__yage__"];
      first.destroy();
      expect(host["__yage__"]).toBe(published);
      second.destroy();
      expect("__yage__" in host).toBe(false);
    });

    it("does not expose __yage__ when debug is false", async () => {
      const engine = new Engine({ debug: false });
      await engine.start();
      expect("__yage__" in globalThis).toBe(false);
      engine.destroy();
    });

    it("exposes __yage__ before plugin onStart hooks run", async () => {
      const onStart = vi.fn(() => {
        const yageGlobal = (globalThis as Record<string, unknown>)[
          "__yage__"
        ] as Record<string, unknown> | undefined;
        expect(yageGlobal).toBeDefined();
        yageGlobal!["clock"] = { ready: true };
      });

      const engine = new Engine({ debug: true });
      engine.use({ name: "debug-hook", version: "1.0.0", onStart });
      await engine.start();

      expect(onStart).toHaveBeenCalledOnce();
      const yageGlobal = (globalThis as Record<string, unknown>)["__yage__"] as
        | Record<string, unknown>
        | undefined;
      expect(yageGlobal?.["clock"]).toEqual({ ready: true });
      engine.destroy();
    });

    it("publishes __yage__ before startup work, and resolves ready after onStart", async () => {
      const seen: string[] = [];
      const engine = new Engine({ debug: true });
      engine.use({
        name: "records-order",
        version: "1.0.0",
        install: () => {
          seen.push(
            "__yage__" in globalThis ? "install:published" : "install:absent",
          );
        },
        onStart: () => {
          seen.push("onStart");
        },
      });

      const ready = yageGlobalReady();
      // Recorded from the then-handler, so the assertion below pins the order
      // rather than just the fact that it settled.
      void ready.then(() => {
        seen.push("ready");
      });

      await engine.start();
      await ready;

      expect(seen).toEqual(["install:published", "onStart", "ready"]);
      engine.destroy();
    });

    it("rejects ready with the boot error, leaving the global in place", async () => {
      const boom = new Error("plugin install failed");
      const engine = new Engine({ debug: true });
      engine.use({
        name: "fails",
        version: "1.0.0",
        install: () => {
          throw boom;
        },
      });

      const ready = yageGlobalReady();
      await expect(engine.start()).rejects.toThrow("plugin install failed");
      await expect(ready).rejects.toThrow("plugin install failed");
      expect("__yage__" in globalThis).toBe(true);
      engine.destroy();
    });

    it("rejects ready when destroy lands before start finished", async () => {
      const engine = new Engine({ debug: true });
      // Read while the global is still published — destroy() removes it.
      let ready: Promise<void> | undefined;
      engine.use({
        name: "destroys-midway",
        version: "1.0.0",
        install: () => {
          ready = (
            (globalThis as Record<string, unknown>)["__yage__"] as {
              ready: Promise<void>;
            }
          ).ready;
          engine.destroy();
        },
      });

      await engine.start();

      await expect(ready).rejects.toThrow(
        "Engine.destroy() ran before start() finished.",
      );
    });

    it("does not raise an unhandled rejection when nobody awaits ready", async () => {
      const onUnhandled = vi.fn();
      process.on("unhandledRejection", onUnhandled);
      try {
        const engine = new Engine({ debug: true });
        engine.use({
          name: "fails-unwatched",
          version: "1.0.0",
          install: () => {
            throw new Error("nobody is listening");
          },
        });

        await expect(engine.start()).rejects.toThrow("nobody is listening");
        engine.destroy();
        // Unhandled rejections are reported a macrotask after the fact.
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(onUnhandled).not.toHaveBeenCalled();
      } finally {
        process.off("unhandledRejection", onUnhandled);
      }
    });
  });

  describe("destroy() from inside a frame", () => {
    class PhaseProbe extends System {
      readonly phase: Phase;
      override readonly priority: number;
      runs = 0;
      constructor(
        phase: Phase,
        priority: number,
        private readonly onUpdate?: () => void,
      ) {
        super();
        this.phase = phase;
        this.priority = priority;
      }
      update(): void {
        this.runs++;
        this.onUpdate?.();
      }
    }

    it("finishes the running phase and skips the phases after it", async () => {
      const engine = new Engine();
      await engine.start();
      const scheduler = engine.context.resolve(SystemSchedulerKey);
      const destroyer = new PhaseProbe(Phase.Update, 2000, () =>
        engine.destroy(),
      );
      const samePhase = new PhaseProbe(Phase.Update, 3000);
      const late = new PhaseProbe(Phase.LateUpdate, 0);
      const render = new PhaseProbe(Phase.Render, 0);
      const end = new PhaseProbe(Phase.EndOfFrame, 0);
      for (const s of [destroyer, samePhase, late, render, end])
        scheduler.add(s);

      engine.loop.tick(16);

      expect(destroyer.runs).toBe(1);
      expect(samePhase.runs).toBe(1);
      expect(late.runs).toBe(0);
      expect(render.runs).toBe(0);
      expect(end.runs).toBe(0);
    });
  });

  describe("plugin teardown scope", () => {
    it("destroy() mid-install tears down only the plugins whose install() was called", async () => {
      let release!: () => void;
      const installing = new Promise<void>((resolve) => {
        release = resolve;
      });
      const aDestroy = vi.fn();
      const bInstall = vi.fn();
      const bDestroy = vi.fn(() => {
        throw new Error("b was never installed");
      });
      const engine = new Engine();
      engine
        .use({
          name: "a",
          version: "1.0.0",
          install: () => installing,
          onDestroy: aDestroy,
        })
        .use({
          name: "b",
          version: "1.0.0",
          dependencies: ["a"],
          install: bInstall,
          onDestroy: bDestroy,
        });

      const startPromise = engine.start();
      expect(() => engine.destroy()).not.toThrow();
      release();
      await startPromise;

      expect(aDestroy).toHaveBeenCalledOnce();
      expect(bInstall).not.toHaveBeenCalled();
      expect(bDestroy).not.toHaveBeenCalled();
    });

    it("destroy() before start() calls no onDestroy", () => {
      const onDestroy = vi.fn();
      const engine = new Engine();
      engine.use({ name: "a", version: "1.0.0", onDestroy });
      engine.destroy();
      expect(onDestroy).not.toHaveBeenCalled();
    });
  });

  describe("scheduling order inside a fixed step", () => {
    it("a fixed-clock process scheduled from a component fixedUpdate first advances on the next step", async () => {
      const engine = new Engine({ fixedTimestep: 0.016 });
      await engine.start();
      const scene = new TestScene();
      await engine.scenes.push(scene);
      const entity = scene.spawn("host");
      const pc = entity.add(new ProcessComponent());
      let ticks = 0;
      class Scheduler extends Component {
        scheduled = false;
        fixedUpdate(): void {
          if (this.scheduled) return;
          this.scheduled = true;
          pc.run(new Process({ update: () => void ticks++ }), {
            clock: "fixed",
          });
        }
      }
      entity.add(new Scheduler());

      engine.loop.tick(16);
      expect(ticks).toBe(0);
      engine.loop.tick(16);
      expect(ticks).toBe(1);
      engine.destroy();
    });

    it("the same process scheduled from a FixedUpdate system at priority 400 advances in that step", async () => {
      const engine = new Engine({ fixedTimestep: 0.016 });
      await engine.start();
      const scene = new TestScene();
      await engine.scenes.push(scene);
      const entity = scene.spawn("host");
      const pc = entity.add(new ProcessComponent());
      let ticks = 0;
      class EarlyScheduler extends System {
        readonly phase = Phase.FixedUpdate;
        override readonly priority = 400;
        scheduled = false;
        update(): void {
          if (this.scheduled) return;
          this.scheduled = true;
          pc.run(new Process({ update: () => void ticks++ }), {
            clock: "fixed",
          });
        }
      }
      engine.context.resolve(SystemSchedulerKey).add(new EarlyScheduler());

      engine.loop.tick(16);
      expect(ticks).toBe(1);
      engine.loop.tick(16);
      expect(ticks).toBe(2);
      engine.destroy();
    });
  });

  describe("pool acquire during a component pass", () => {
    class Counter extends Component {
      updates = 0;
      update(): void {
        this.updates++;
      }
    }
    class Pellet extends Entity {
      counter!: Counter;
      override setup(): void {
        this.counter = this.add(new Counter());
      }
      onAcquire(): void {}
    }
    class PoolScene extends Scene {
      readonly name = "pool";
      pool!: EntityPool<Pellet>;
      onEnter(): void {
        this.pool = new EntityPool(this, Pellet, { prewarm: 1 });
      }
    }
    class Shooter extends Component {
      acquired: Pellet[] = [];
      spawned: Counter | null = null;
      fire = false;
      constructor(private readonly poolScene: PoolScene) {
        super();
      }
      update(): void {
        if (!this.fire) return;
        this.fire = false;
        this.acquired.push(this.poolScene.pool.acquire());
        this.acquired.push(this.poolScene.pool.acquire());
        this.spawned = this.poolScene.spawn("plain").add(new Counter());
      }
    }

    it("a prewarmed member and a grown member both update in the acquiring pass", async () => {
      const engine = new Engine();
      await engine.start();
      const scene = new PoolScene();
      await engine.scenes.push(scene);
      const shooter = scene.spawn("shooter").add(new Shooter(scene));

      shooter.fire = true;
      engine.loop.tick(16);

      expect(shooter.acquired.map((p) => p.counter.updates)).toEqual([1, 1]);
      expect(shooter.spawned?.updates).toBe(1);
      engine.destroy();
    });

    it("re-acquired members update in the acquiring pass whatever their original position", async () => {
      const engine = new Engine();
      await engine.start();
      const scene = new PoolScene();
      await engine.scenes.push(scene);
      const shooter = scene.spawn("shooter").add(new Shooter(scene));

      shooter.fire = true;
      engine.loop.tick(16);
      for (const pellet of shooter.acquired) {
        scene.pool.release(pellet);
        pellet.counter.updates = 0;
      }
      shooter.acquired = [];
      engine.loop.tick(16);
      engine.loop.tick(16);

      shooter.fire = true;
      engine.loop.tick(16);

      expect(shooter.acquired.map((p) => p.counter.updates)).toEqual([1, 1]);
      engine.destroy();
    });
  });

  describe("scene hooks", () => {
    it("registerSceneHooks runs the hooks for each scene until unregistered", async () => {
      const engine = new Engine();
      await engine.start();
      const entered: string[] = [];
      const unregister = engine.registerSceneHooks({
        beforeEnter: (scene) => {
          entered.push(scene.name);
        },
      });

      await engine.scenes.push(new TestScene());
      unregister();
      await engine.scenes.push(new TestScene());

      expect(entered).toEqual(["test"]);
      engine.destroy();
    });
  });

  describe("frame-end observers", () => {
    class LateEndOfFrameSystem extends System {
      readonly phase = Phase.EndOfFrame;
      readonly priority = 100_000;
      constructor(private readonly log: string[]) {
        super();
      }
      update() {
        this.log.push("end-of-frame system");
      }
    }

    it("run after end-of-frame systems and the destroy flush, with the frame number", async () => {
      const log: string[] = [];
      const engine = new Engine();
      engine.use({
        name: "late",
        version: "1.0.0",
        registerSystems: (scheduler) =>
          scheduler.add(new LateEndOfFrameSystem(log)),
      });
      await engine.start();
      const scene = new TestScene();
      await engine.scenes.push(scene);
      const doomed = scene.spawn("doomed");
      doomed.destroy();

      const frames: number[] = [];
      engine._observeFrameEnd((frame) => {
        log.push("observer");
        frames.push(frame);
        expect(doomed.isDestroyed).toBe(true);
        expect([...scene.getEntities()]).not.toContain(doomed);
      });

      engine.loop.tick(16);
      expect(log).toEqual(["end-of-frame system", "observer"]);
      expect(frames).toEqual([engine.loop.frameCount]);
      engine.destroy();
    });

    it("run in registration order, and each disposer removes its own registration once", async () => {
      const engine = new Engine();
      await engine.start();
      const calls: string[] = [];
      const shared = () => calls.push("shared");
      const stopFirst = engine._observeFrameEnd(shared);
      engine._observeFrameEnd(() => calls.push("second"));
      engine._observeFrameEnd(shared);

      engine.loop.tick(16);
      expect(calls).toEqual(["shared", "second", "shared"]);

      calls.length = 0;
      stopFirst();
      stopFirst();
      engine.loop.tick(16);
      expect(calls).toEqual(["second", "shared"]);
      engine.destroy();
    });

    it("finish the pass as the list stood when the frame ended", async () => {
      const engine = new Engine();
      await engine.start();
      const calls: string[] = [];
      let stopSecond: () => void = () => {};
      engine._observeFrameEnd(() => {
        calls.push("first");
        stopSecond();
      });
      stopSecond = engine._observeFrameEnd(() => calls.push("second"));

      engine.loop.tick(16);
      engine.loop.tick(16);
      expect(calls).toEqual(["first", "second", "first"]);
      engine.destroy();
    });

    it("attribute a throwing observer and stop the loop", async () => {
      const engine = new Engine({ logger: { level: LogLevel.None } });
      await engine.start();
      engine._observeFrameEnd(() => {
        throw new Error("observer broke");
      });

      expect(() => engine.loop.tick(16)).toThrow("observer broke");
      expect(engine.loop.isRunning).toBe(false);
      const errors = engine.context
        .resolve(ErrorBoundaryKey)
        .getCallbackErrors();
      expect(errors.at(-1)).toMatchObject({
        kind: "Frame-end observer",
        error: "observer broke",
      });
      engine.destroy();
    });
  });

  describe("inspector integration", () => {
    it("snapshot returns correct state", async () => {
      const engine = new Engine();
      engine.use(new InspectorPlugin());
      await engine.start();
      const scene = new TestScene();
      await engine.scenes.push(scene);
      scene.spawn("a");
      scene.spawn("b");

      const snap = engine.context.resolve(InspectorKey).snapshot();
      expect(snap.entityCount).toBe(2);
      expect(snap.sceneStack).toHaveLength(1);
      engine.destroy();
    });
  });

  describe("host service", () => {
    it("registers one Host per engine under HostKey", async () => {
      const first = new Engine();
      const second = new Engine();
      await first.start();
      await second.start();

      expect(first.context.resolve(HostKey)).toBe(first.host);
      expect(second.host).not.toBe(first.host);

      first.host.attach({
        info: {
          runtime: "electron",
          os: "macos",
          appVersion: "1.0.0",
          runtimeVersion: "44.7.0",
        },
      });

      expect(first.host.info.runtime).toBe("electron");
      expect(second.host.info.runtime).toBe("browser");
      first.destroy();
      second.destroy();
    });

    it("starts and stops with no document and reports the browser host", async () => {
      expect(typeof document).toBe("undefined");
      const engine = new Engine();

      expect(engine.host.info).toMatchObject({
        runtime: "browser",
        os: "unknown",
      });
      await engine.start();
      expect(engine.host.info.runtime).toBe("browser");
      engine.destroy();
      expect(engine.host.info.runtime).toBe("browser");
    });

    it("refuses a second plugin named host", () => {
      const engine = new Engine();
      engine.use(new TestHostPlugin());

      expect(() => engine.use(new TestHostPlugin())).toThrow(
        'Plugin "host" is already registered.',
      );
      engine.destroy();
    });

    it("gives a consumer the host info from onStart on", async () => {
      const readings: Record<string, string> = {};
      const consumer: Plugin = {
        name: "consumer",
        version: "1.0.0",
        install(context) {
          readings["install"] = context.resolve(HostKey).info.runtime;
        },
        onStart() {
          readings["onStart"] = engine.host.info.runtime;
        },
      };
      const engine = new Engine();
      engine.use(consumer);
      engine.use(new TestHostPlugin({ runtime: "capacitor", os: "android" }));
      await engine.start();

      expect(readings).toEqual({
        install: "browser",
        onStart: "capacitor",
      });
      engine.destroy();
    });

    it("attaches nothing when destroy is called during an awaited install", async () => {
      const log: string[] = [];
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let abandoned = false;
      const adapter: Plugin = {
        name: "host",
        version: "1.0.0",
        async install(context) {
          log.push("install-start");
          await gate;
          if (abandoned) {
            log.push("install-abandoned");
            return;
          }
          context.resolve(HostKey).attach({
            info: { runtime: "electron", os: "macos" },
          });
        },
        onDestroy() {
          abandoned = true;
          log.push("onDestroy");
        },
      };
      const engine = new Engine();
      engine.use(adapter);
      const started = engine.start();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(log).toEqual(["install-start"]);

      engine.destroy();
      release();
      await started;

      expect(log).toEqual(["install-start", "onDestroy", "install-abandoned"]);
      expect(engine.host.info.runtime).toBe("browser");
    });

    it("leaves the engine terminal when a host install throws", async () => {
      let destroyCount = 0;
      const adapter: Plugin = {
        name: "host",
        version: "1.0.0",
        install() {
          throw new Error("TestHost.install: no shell on this page.");
        },
        onDestroy() {
          destroyCount += 1;
        },
      };
      const engine = new Engine({ logger: { level: LogLevel.None } });
      engine.use(adapter);

      await expect(engine.start()).rejects.toThrow("no shell on this page");
      expect(engine.host.info.runtime).toBe("browser");
      await expect(engine.start()).rejects.toThrow(
        "Engine.start() already failed on this instance",
      );
      expect(() => engine.use({ name: "late", version: "1.0.0" })).toThrow(
        "Cannot register plugins after start() failed on this instance.",
      );
      expect(engine.loop.isRunning).toBe(false);

      engine.destroy();
      expect(destroyCount).toBe(1);
    });
  });

  describe("host lifecycle", () => {
    /**
     * A page whose visibility the test drives, with the listener calls on
     * `document` and `window` recorded.
     */
    function stubPage(hidden: boolean) {
      let isHidden = hidden;
      const page = new EventTarget();
      Object.defineProperty(page, "visibilityState", {
        get: () => (isHidden ? "hidden" : "visible"),
      });
      Object.defineProperty(page, "hasFocus", { value: () => true });
      const frame = new EventTarget();
      const added = vi.fn();
      const removed = vi.fn();
      for (const target of [page, frame]) {
        vi.spyOn(target, "addEventListener").mockImplementation(((
          type: string,
          listener: EventListener,
        ) => {
          added(type);
          EventTarget.prototype.addEventListener.call(target, type, listener);
        }) as typeof target.addEventListener);
        vi.spyOn(target, "removeEventListener").mockImplementation(((
          type: string,
          listener: EventListener,
        ) => {
          removed(type);
          EventTarget.prototype.removeEventListener.call(
            target,
            type,
            listener,
          );
        }) as typeof target.removeEventListener);
      }
      vi.stubGlobal("document", page);
      vi.stubGlobal("window", frame);
      return {
        added,
        removed,
        show() {
          isHidden = false;
          page.dispatchEvent(new Event("visibilitychange"));
        },
      };
    }

    it("reads the page before the engine starts", () => {
      stubPage(true);
      const engine = new Engine();

      expect(engine.host.lifecycle).toEqual({
        activity: "unknown",
        visibility: "hidden",
        focus: "focused",
      });
      expect(engine.host.active).toBe(false);

      engine.destroy();
      vi.unstubAllGlobals();
    });

    it("gives each engine its own page listeners and removes them on destroy", async () => {
      const page = stubPage(true);
      const first = new Engine();
      const second = new Engine();
      expect(page.added.mock.calls.flat()).toEqual([
        "visibilitychange",
        "blur",
        "focus",
        "visibilitychange",
        "blur",
        "focus",
      ]);
      await first.start();
      await second.start();
      const firstSeen: boolean[] = [];
      const secondSeen: boolean[] = [];
      first.events.on("host:active", ({ active }) => firstSeen.push(active));
      second.events.on("host:active", ({ active }) => secondSeen.push(active));

      first.destroy();
      expect(page.removed.mock.calls.flat()).toEqual([
        "visibilitychange",
        "blur",
        "focus",
      ]);

      page.show();

      expect(firstSeen).toEqual([]);
      expect(secondSeen).toEqual([true]);
      expect(second.host.active).toBe(true);

      second.destroy();
      vi.unstubAllGlobals();
    });

    it("disposes the host before the plugins are destroyed", async () => {
      const engine = new Engine();
      engine.use(new TestHostPlugin(undefined, { activity: "inactive" }));
      await engine.start();
      expect(engine.host.active).toBe(false);
      const seen: boolean[] = [];
      engine.events.on("host:active", ({ active }) => seen.push(active));

      engine.destroy();

      expect(seen).toEqual([]);
    });

    it("hands an adapter's starting state to the plugins before them", async () => {
      const changes: boolean[] = [];
      let activeOnStart: boolean | undefined;
      const consumer: Plugin = {
        name: "consumer",
        version: "1.0.0",
        install(context) {
          context
            .resolve(HostKey)
            ._observe(({ active }) => changes.push(active));
        },
        onStart() {
          activeOnStart = engine.host.active;
        },
      };
      const engine = new Engine();
      engine.use(consumer);
      engine.use(new TestHostPlugin(undefined, { activity: "inactive" }));
      engine.scenes.autoPause = true;
      await engine.start();

      expect(changes).toEqual([false]);
      expect(activeOnStart).toBe(false);

      const scene = new TestScene();
      const pauses = vi.fn();
      scene.onPause = pauses;
      await engine.scenes.push(scene);

      expect(scene.isPaused).toBe(true);
      expect(pauses).toHaveBeenCalledOnce();
      engine.destroy();
    });

    it("refuses an attach from an adapter that outlived the engine", async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const adapter: Plugin = {
        name: "host",
        version: "1.0.0",
        async install(context) {
          await gate;
          context.resolve(HostKey).attach({
            info: { runtime: "electron", os: "macos" },
          });
        },
      };
      const engine = new Engine({ logger: { level: LogLevel.None } });
      engine.use(adapter);
      const started = engine.start();
      await new Promise((resolve) => setTimeout(resolve, 0));

      engine.destroy();
      release();

      await expect(started).rejects.toThrow(
        "Host.attach: the engine has been destroyed. A host adapter attaches during install.",
      );
    });
  });
});

/**
 * Reads `ready` off the published debug global. Taken as a promise before the
 * assertion that needs it, because `destroy()` removes the global.
 */
function yageGlobalReady(): Promise<void> {
  const read = (): Promise<void> | undefined =>
    (
      (globalThis as Record<string, unknown>)["__yage__"] as
        | { ready?: Promise<void> }
        | undefined
    )?.ready;
  const existing = read();
  if (existing) return existing;
  // start() publishes the global; this defers the read until it has.
  return Promise.resolve().then(() => {
    const ready = read();
    if (!ready) throw new Error("__yage__.ready was never published");
    return ready;
  });
}
