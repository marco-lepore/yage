import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IDebugClock } from "./DebugClock.js";

const { mocks } = vi.hoisted(() => {
  class MockContainer {
    children: MockContainer[] = [];
    position = {
      x: 0,
      y: 0,
      set: vi.fn(function thisSet(
        this: { x: number; y: number },
        x: number,
        y: number,
      ) {
        this.x = x;
        this.y = y;
      }),
    };
    scale = {
      x: 1,
      y: 1,
      set: vi.fn(function thisSet(
        this: { x: number; y: number },
        x: number,
        y: number,
      ) {
        this.x = x;
        this.y = y;
      }),
    };
    rotation = 0;
    visible = true;
    eventMode = "passive";
    zIndex = 0;
    mask: MockContainer | null = null;

    addChild<T extends MockContainer>(child: T): T {
      this.children.push(child);
      return child;
    }

    removeFromParent(): void {}

    destroy(): void {}
  }

  class MockGraphics extends MockContainer {
    clear(): this {
      return this;
    }

    rect(): this {
      return this;
    }

    circle(): this {
      return this;
    }

    moveTo(): this {
      return this;
    }

    lineTo(): this {
      return this;
    }

    stroke(): this {
      return this;
    }

    fill(): this {
      return this;
    }
  }

  class MockText extends MockContainer {
    text = "";

    constructor(opts?: { text?: string }) {
      super();
      this.text = opts?.text ?? "";
    }
  }

  return { mocks: { MockContainer, MockGraphics, MockText } };
});

vi.mock("pixi.js", () => ({
  Container: mocks.MockContainer,
  Graphics: mocks.MockGraphics,
  Text: mocks.MockText,
}));

import {
  EngineContext,
  EngineKey,
  Inspector,
  ErrorBoundary,
  ErrorBoundaryKey,
  EventBus,
  EventBusKey,
  GameLoopKey,
  Logger,
  InspectorKey,
  SceneHookRegistry,
  SceneHookRegistryKey,
  SceneManager,
  SceneManagerKey,
  SceneRandomSource,
  SceneRandomSourceKey,
  SystemScheduler,
  SystemSchedulerKey,
  Transform,
} from "@yagejs/core";
import { Scene } from "@yagejs/core";
import {
  RendererKey,
  SceneRenderTreeKey,
  SceneRenderTreeProviderKey,
} from "@yagejs/renderer";
import type {
  SceneRenderTree,
  SceneRenderTreeProvider,
} from "@yagejs/renderer";
import { DebugPlugin } from "./DebugPlugin.js";
import type { DebugDiagnostics } from "./DebugPlugin.js";
import type { DebugRegistryImpl } from "./DebugRegistryImpl.js";
import { DebugRegistryKey } from "./types.js";

class VectorScene extends Scene {
  readonly name = "vectors";
}

type TickerListener = () => void;

interface FakeTicker {
  lastTime: number;
  deltaMS: number;
  minFPS: number;
  add: (fn: TickerListener) => void;
  remove: (fn: TickerListener) => void;
  update: (currentTime: number) => void;
  start: () => void;
  stop: () => void;
}

function createFakeTicker(): FakeTicker {
  const listeners: TickerListener[] = [];
  const ticker: FakeTicker = {
    lastTime: 0,
    deltaMS: 0,
    minFPS: 10,
    add: vi.fn((fn: TickerListener) => {
      listeners.push(fn);
    }),
    remove: vi.fn((fn: TickerListener) => {
      const idx = listeners.indexOf(fn);
      if (idx !== -1) listeners.splice(idx, 1);
    }),
    update: vi.fn((currentTime: number) => {
      // Mirrors Pixi v8 Ticker.update — listener emission gated on
      // `currentTime > lastTime`, listeners get a deltaMS clamped only by
      // the configured minFPS (we honor `minFPS = 0` → no clamp, which the
      // host sets while frozen).
      if (currentTime > ticker.lastTime) {
        const elapsed = currentTime - ticker.lastTime;
        const maxElapsed =
          ticker.minFPS === 0 ? Infinity : 1000 / ticker.minFPS;
        ticker.deltaMS = Math.min(elapsed, maxElapsed);
        for (const fn of listeners) fn();
      }
      ticker.lastTime = currentTime;
    }),
    start: vi.fn(),
    stop: vi.fn(),
  };
  return ticker;
}

function createContext() {
  const context = new EngineContext();
  const scheduler = new SystemScheduler();
  const appStage = new mocks.MockContainer();
  const ticker = createFakeTicker();
  const app = {
    stage: appStage,
    ticker,
    stop: vi.fn(),
    start: vi.fn(),
    render: vi.fn(),
  };
  const renderer = {
    application: app,
    virtualSize: { width: 640, height: 360 },
  };
  const loop = {
    // Seconds — the production GameLoop's unit. The DebugClock converts to the
    // milliseconds it drives `app.ticker` with (0.02s → 20ms).
    fixedTimestep: 0.02,
    tick: vi.fn(),
  };

  // Mirror what runs in production: `RendererPlugin` subscribes the GameLoop
  // tick via `app.ticker.add`, and Pixi v8's `TickerPlugin.init` auto-adds
  // `app.render` as a low-priority listener. The DebugClock tests need both
  // wired so a manual `host.advance` reaches the same subscribers a real
  // game has. If `RendererPlugin.ts` ever changes how it subscribes the
  // GameLoop (e.g. fixed dt instead of `app.ticker.deltaMS`), update both.
  ticker.add(() => loop.tick(ticker.deltaMS));
  ticker.add(() => app.render());
  const inspectorExtensions = new Map<string, object>();
  const inspector = {
    time: { step: () => getAttachedClock(context).step() },
    getEntityCount: () => 0,
    snapshot: () => ({
      frame: 0,
      sceneStack: [],
      entityCount: 0,
      systemCount: 0,
      errors: { callbackErrors: [] },
    }),
    attachTimeController: vi.fn(),
    detachTimeController: vi.fn(),
    setEventLogEnabled: vi.fn(),
    addExtension: vi.fn((namespace: string, api: object) => {
      inspectorExtensions.set(namespace, api);
      return api;
    }),
    getExtension: vi.fn((namespace: string) =>
      inspectorExtensions.get(namespace),
    ),
    removeExtension: vi.fn((namespace: string) => {
      inspectorExtensions.delete(namespace);
    }),
  };

  const bus = new EventBus();
  const hookRegistry = new SceneHookRegistry();
  const sceneManager = new SceneManager();
  const sceneRandom = new SceneRandomSource(sceneManager);
  vi.spyOn(sceneRandom, "setDefaultSeed");

  const provider: SceneRenderTreeProvider = {
    createForScene: (): SceneRenderTree => ({
      root: new mocks.MockContainer() as never,
      alpha: 1,
      visible: true,
      offset: { x: 0, y: 0 },
      setOffset(x, y) {
        Object.assign(this.offset, { x, y });
      },
      get: () =>
        ({
          name: "default",
          order: 0,
          container: new mocks.MockContainer(),
        }) as never,
      tryGet: () =>
        ({
          name: "default",
          order: 0,
          container: new mocks.MockContainer(),
        }) as never,
      getAll: () => [],
      defaultLayer: {
        name: "default",
        order: 0,
      } as never,
      ensureLayer: () => ({ name: "default", order: 0 }) as never,
      fx: {
        addEffect: vi.fn(() => ({}) as never),
        findEffect: vi.fn(() => null),
      } as never,
      world: {
        fx: {} as never,
        setMask: vi.fn(() => ({}) as never),
        clearMask: vi.fn(),
        layers: [],
      },
      setMask: vi.fn(() => ({}) as never),
      clearMask: vi.fn(),
      setTransitionMask: vi.fn(() => ({}) as never),
      renderAboveEffects: vi.fn(),
      renderWithEffects: vi.fn(),
      createTexture: () => {
        throw new Error("createTexture is not used by this test");
      },
    }),
    destroyForScene: vi.fn(),
    getTree: (scene) => scene.tryResolveScoped(SceneRenderTreeKey),
    allTrees: () => [][Symbol.iterator](),
    bringSceneToFront: vi.fn(),
  };

  hookRegistry.register({
    beforeEnter: (scene: Scene) => {
      const tree = provider.createForScene(scene);
      scene.registerScoped(SceneRenderTreeKey, tree);
    },
    afterExit: (scene: Scene) => {
      provider.destroyForScene(scene);
    },
  });

  context.register(SystemSchedulerKey, scheduler);
  context.register(ErrorBoundaryKey, new ErrorBoundary(new Logger()));
  context.register(EventBusKey, bus as never);
  context.register(SceneHookRegistryKey, hookRegistry);
  context.register(SceneManagerKey, sceneManager);
  context.register(SceneRenderTreeProviderKey, provider);
  context.register(RendererKey, renderer as never);
  context.register(GameLoopKey, loop as never);
  context.register(InspectorKey, inspector as never);
  context.register(SceneRandomSourceKey, sceneRandom);

  sceneManager._setContext(context);
  scheduler._start(context);

  return {
    context,
    scheduler,
    app,
    loop,
    sceneManager,
    inspector,
    sceneRandom,
  };
}

function getAttachedClock(context: EngineContext): IDebugClock {
  const inspector = context.resolve(InspectorKey);
  return vi.mocked(inspector.attachTimeController).mock
    .calls[0]![0] as IDebugClock;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", new EventTarget() as unknown as Window);
  (globalThis as Record<string, unknown>)["__yage__"] = {
    inspector: {},
    logger: {},
  };
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>)["__yage__"];
  vi.unstubAllGlobals();
});

describe("DebugPlugin", () => {
  it("attaches the time controller without exposing a global clock", async () => {
    const { context, scheduler, app, inspector, sceneRandom } = createContext();
    const plugin = new DebugPlugin();

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    const clock = getAttachedClock(context);
    expect(
      (globalThis as Record<string, unknown>)["__yage__"],
    ).not.toHaveProperty("clock");
    expect(clock.isFrozen).toBe(false);
    expect(app.stop).not.toHaveBeenCalled();
    expect(sceneRandom.setDefaultSeed).not.toHaveBeenCalled();
    expect(inspector.attachTimeController).toHaveBeenCalledOnce();
    expect(inspector.setEventLogEnabled).toHaveBeenCalledWith(true);

    plugin.onDestroy();
  });

  it("skips enabling the event log at startup when eventLog: false", async () => {
    const { context, scheduler, inspector } = createContext();
    const plugin = new DebugPlugin({ eventLog: false });

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    expect(inspector.setEventLogEnabled).toHaveBeenCalledWith(false);

    plugin.onDestroy();
  });

  it("installs an Inspector when the game has none, and removes it on destroy", async () => {
    const { context, scheduler, sceneManager, loop } = createContext();
    context.unregister(InspectorKey);
    const stopObserving = vi.fn();
    context.register(EngineKey, {
      context,
      scenes: sceneManager,
      loop,
      events: context.resolve(EventBusKey),
      _observeFrameEnd: vi.fn(() => stopObserving),
    } as never);
    const plugin = new DebugPlugin();

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();
    expect(context.resolve(InspectorKey)).toBeInstanceOf(Inspector);

    plugin.onDestroy();
    expect(context.has(InspectorKey)).toBe(false);
    expect(stopObserving).toHaveBeenCalledOnce();
  });

  it("reuses an Inspector the game installed and leaves it in place", async () => {
    const { context, scheduler, inspector } = createContext();
    const plugin = new DebugPlugin();

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();
    expect(context.resolve(InspectorKey)).toBe(inspector);

    plugin.onDestroy();
    expect(context.resolve(InspectorKey)).toBe(inspector);
  });

  it("tears down when the game removed its Inspector before destroy", async () => {
    const { context, scheduler } = createContext();
    const plugin = new DebugPlugin();

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();
    context.unregister(InspectorKey);

    expect(() => plugin.onDestroy()).not.toThrow();
  });

  it("installs a deterministic seed as the scene RNG default and clears it on destroy", async () => {
    const { context, scheduler, sceneRandom } = createContext();
    const plugin = new DebugPlugin({ deterministicSeed: 0x00c0ffee });

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    expect(sceneRandom.setDefaultSeed).toHaveBeenCalledWith(0x00c0ffee);
    expect(sceneRandom.createSceneRandom().getSeed()).toBe(0x00c0ffee);

    plugin.onDestroy();

    expect(sceneRandom.setDefaultSeed).toHaveBeenLastCalledWith(undefined);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects a deterministicSeed of %s at construction",
    (seed) => {
      expect(() => new DebugPlugin({ deterministicSeed: seed })).toThrow(
        `DebugPlugin: deterministicSeed must be finite, got ${seed}.`,
      );
    },
  );

  it("stops Pixi's ticker during install when startFrozen is set", async () => {
    const { context, scheduler, app } = createContext();
    const plugin = new DebugPlugin({ startFrozen: true });

    plugin.install(context);
    // The ticker stop must land BEFORE registerSystems / onStart, since
    // those run after `loop.start()` in `Engine.start()` and any tick
    // between then and the user's first `freeze()` would mutate state.
    expect(app.stop).toHaveBeenCalledOnce();

    plugin.registerSystems(scheduler);
    await plugin.onStart();

    const clock = getAttachedClock(context);
    expect(clock.isFrozen).toBe(true);

    plugin.onDestroy();
  });

  it("steps exact frames and renders once per frame in manual mode", async () => {
    const { context, scheduler, app, loop } = createContext();
    const plugin = new DebugPlugin();

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    const clock = getAttachedClock(context);
    clock.freeze();
    clock.stepFrames(3);

    expect(loop.tick).toHaveBeenCalledTimes(3);
    expect(loop.tick).toHaveBeenNthCalledWith(1, 20);
    expect(loop.tick).toHaveBeenNthCalledWith(2, 20);
    expect(loop.tick).toHaveBeenNthCalledWith(3, 20);
    expect(app.render).toHaveBeenCalledTimes(3);

    plugin.onDestroy();
  });

  it("can toggle between auto mode and a frozen clock", async () => {
    const { context, scheduler, app, loop } = createContext();
    const plugin = new DebugPlugin();

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    const clock = getAttachedClock(context);

    expect(clock.isFrozen).toBe(false);
    expect(() => clock.step()).toThrow("DebugClock is not frozen.");

    clock.freeze();
    expect(app.stop).toHaveBeenCalledOnce();
    expect(clock.isFrozen).toBe(true);

    clock.step(10);
    expect(loop.tick).toHaveBeenCalledWith(10);
    expect(app.render).toHaveBeenCalledOnce();

    clock.thaw();
    expect(app.start).toHaveBeenCalledOnce();
    expect(clock.isFrozen).toBe(false);

    plugin.onDestroy();
  });

  it("advances one frame from the step hotkey while the clock is frozen", async () => {
    const { context, scheduler, app, loop } = createContext();
    const plugin = new DebugPlugin();

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    const clock = getAttachedClock(context);
    clock.freeze();

    const event = new Event("keydown", { cancelable: true });
    const preventDefault = vi.spyOn(event, "preventDefault");
    Object.defineProperty(event, "code", { value: "Period" });

    window.dispatchEvent(event);

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(loop.tick).toHaveBeenCalledWith(20);
    expect(app.render).toHaveBeenCalledOnce();

    plugin.onDestroy();
  });

  it("step fires custom ticker subscribers (AnimatedSprite, pixi-filters, etc.)", async () => {
    // Regression: prior to the Pixi-ticker refactor, `clock.step()` called
    // `gameLoop.tick(dt)` and `app.render()` directly, bypassing the ticker.
    // That left AnimatedSprite, pixi-filters, and any user `app.ticker.add`
    // subscriber frozen during step mode — silently breaking visual probes.
    const { context, scheduler, app } = createContext();

    const plugin = new DebugPlugin();
    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    // Subscriber registered after onStart, just like a user adding an
    // AnimatedSprite to a scene at runtime.
    const animatedSpriteAdvance = vi.fn();
    app.ticker.add(animatedSpriteAdvance);

    const clock = getAttachedClock(context);
    clock.freeze();
    clock.step();

    expect(animatedSpriteAdvance).toHaveBeenCalledOnce();

    plugin.onDestroy();
  });

  it("publishes renderer diagnostics on the inspector debug extension while installed", async () => {
    const { context, scheduler } = createContext();
    const plugin = new DebugPlugin();

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    const inspector = context.resolve(InspectorKey) as {
      getExtension(namespace: string): unknown;
    };
    const diagnostics = inspector.getExtension("debug") as
      | { getLayerTransform?: unknown; getCameraStack?: unknown }
      | undefined;

    expect(typeof diagnostics?.getLayerTransform).toBe("function");
    expect(typeof diagnostics?.getCameraStack).toBe("function");

    plugin.onDestroy();

    expect(inspector.getExtension("debug")).toBeUndefined();
  });

  it("reports how a scene's render tree is drawn", async () => {
    const { context, scheduler, sceneManager } = createContext();
    const plugin = new DebugPlugin();
    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    const scene = new VectorScene();
    await sceneManager.push(scene);
    const tree = scene.tryResolveScoped(SceneRenderTreeKey)!;
    tree.alpha = 0.25;
    tree.visible = false;
    tree.setOffset(40, -8);

    const diagnostics = context
      .resolve(InspectorKey)
      .getExtension<DebugDiagnostics>("debug")!;
    expect(diagnostics.getSceneRender("vectors")).toEqual({
      alpha: 0.25,
      visible: false,
      x: 40,
      y: -8,
    });
    expect(diagnostics.getSceneRender("missing")).toBeUndefined();

    plugin.onDestroy();
  });

  it("never reads a drawVector provider while the overlay is off", async () => {
    const { context, scheduler, sceneManager } = createContext();
    const plugin = new DebugPlugin();

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    const registry = context.resolve(DebugRegistryKey) as DebugRegistryImpl;
    const scene = new VectorScene();
    await sceneManager.push(scene);
    const entity = scene.spawn("agent");
    entity.add(new Transform());
    const provider = vi.fn(() => ({ x: 10, y: 0 }));
    registry.drawVector(entity, provider);

    const renderSystem = scheduler
      .getAllSystems()
      .find((system) => system.constructor.name === "DebugRenderSystem")!;

    renderSystem.update(0.016);
    expect(provider).not.toHaveBeenCalled();

    registry.enabled = true;
    renderSystem.update(0.016);
    expect(provider).toHaveBeenCalledTimes(1);

    plugin.onDestroy();
  });

  it("drops drawVector registrations when the entity is destroyed", async () => {
    const { context, scheduler } = createContext();
    const plugin = new DebugPlugin();

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    const registry = context.resolve(DebugRegistryKey) as DebugRegistryImpl;
    const scene = new VectorScene();
    scene._setContext(context);
    const entity = scene.spawn("agent");
    entity.add(new Transform());
    registry.drawVector(entity, () => ({ x: 10, y: 0 }));
    expect(registry.vectors.size).toBe(1);

    entity.destroy();
    scene._flushDestroyQueue();

    // The overlay never drew a frame — the bus event is what drops it, so a
    // shipped build with debug off doesn't accumulate dead registrations.
    expect(registry.vectors.size).toBe(0);

    plugin.onDestroy();
  });

  it("toggles HUD visibility through the debug extension and re-renders", async () => {
    const { context, scheduler, app, inspector } = createContext();
    const plugin = new DebugPlugin();

    plugin.install(context);
    plugin.registerSystems(scheduler);
    await plugin.onStart();

    const diagnostics = inspector.getExtension("debug") as {
      isHudVisible(): boolean;
      setHudVisible(visible: boolean): void;
    };

    expect(diagnostics.isHudVisible()).toBe(true);

    const rendersBefore = app.render.mock.calls.length;
    diagnostics.setHudVisible(false);
    expect(diagnostics.isHudVisible()).toBe(false);
    // Renders synchronously so the toggle reaches the canvas under a frozen
    // clock, when no ticker frames are running.
    expect(app.render.mock.calls.length).toBe(rendersBefore + 1);

    // No-op when the state doesn't change — no spurious render.
    diagnostics.setHudVisible(false);
    expect(app.render.mock.calls.length).toBe(rendersBefore + 1);

    diagnostics.setHudVisible(true);
    expect(diagnostics.isHudVisible()).toBe(true);
    expect(app.render.mock.calls.length).toBe(rendersBefore + 2);

    plugin.onDestroy();
  });
});
