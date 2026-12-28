import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * What the page allows, and what the install did about it. A page that
 * forbids turning strings into code needs PixiJS's prebuilt replacements
 * loaded before the application exists.
 */
const { policy } = vi.hoisted(() => ({
  policy: { stringEvaluation: true, steps: [] as string[] },
}));

vi.mock("./internal/stringEvaluation.js", () => ({
  stringEvaluationAllowed: (): boolean => policy.stringEvaluation,
}));

vi.mock("./internal/noStringEvaluation.js", () => {
  policy.steps.push("no-eval module");
  return {};
});

const { mocks } = vi.hoisted(() => {
  class MockContainer {
    children: MockContainer[] = [];
    position = {
      x: 0,
      y: 0,
      set: vi.fn(function (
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
      set: vi.fn(function (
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
    alpha = 1;
    parent: MockContainer | null = null;
    sortableChildren = false;
    zIndex = 0;
    label = "";
    _filterEffect = { filters: null as unknown };
    get filters(): unknown {
      return this._filterEffect.filters;
    }
    set filters(value: unknown) {
      this._filterEffect.filters = value;
    }

    addChild(child: MockContainer): MockContainer {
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

    removeFromParent(): void {
      this.parent?.removeChild(this);
    }

    destroy(): void {}
  }

  class MockTicker {
    callbacks: Array<() => void> = [];
    deltaMS = 16.67;

    add(fn: () => void): void {
      this.callbacks.push(fn);
    }

    remove(fn: () => void): void {
      const idx = this.callbacks.indexOf(fn);
      if (idx !== -1) this.callbacks.splice(idx, 1);
    }
  }

  /**
   * Pixi's own dispatch list: it calls the runner's name on every item. A
   * destroyed runner holds `null`, as Pixi's does, so any later use throws.
   */
  class MockRunner {
    items: Array<Record<string, (...args: unknown[]) => void>> | null = [];
    constructor(private readonly method: string) {}

    add(item: object): void {
      if (!this.items!.includes(item as never)) this.items!.push(item as never);
    }

    remove(item: object): void {
      const idx = this.items!.indexOf(item as never);
      if (idx !== -1) this.items!.splice(idx, 1);
    }

    emit(...args: unknown[]): void {
      for (const item of [...this.items!]) item[this.method]?.(...args);
    }

    destroy(): void {
      this.items = null;
    }
  }

  /** A WebGL 2 context reporting the limits a desktop browser reports. */
  function mockGl(): Record<string, unknown> {
    const present = new Set([
      "EXT_color_buffer_float",
      "OES_texture_float_linear",
    ]);
    return {
      MAX_TEXTURE_SIZE: 0x0d33,
      MAX_RENDERBUFFER_SIZE: 0x84e8,
      MAX_VIEWPORT_DIMS: 0x0d3a,
      MAX_SAMPLES: 0x8d57,
      FRAGMENT_SHADER: 0x8b30,
      HIGH_FLOAT: 0x8df2,
      extensions: present,
      contextLost: false,
      isContextLost(this: { contextLost: boolean }) {
        return this.contextLost;
      },
      getParameter(name: number) {
        if (name === 0x0d3a) return [8192, 8192];
        if (name === 0x8d57) return 4;
        return 8192;
      },
      getExtension(name: string) {
        return present.has(name) ? {} : null;
      },
      getShaderPrecisionFormat() {
        return { precision: 23 };
      },
    };
  }

  /** What the next application's renderer looks like, set per test. */
  const rendererShape: { build: (() => Record<string, unknown>) | null } = {
    build: null,
  };

  class MockApplication {
    stage = new MockContainer();
    ticker = new MockTicker();
    canvas: unknown = {
      tagName: "CANVAS",
      style: { cssText: "" } as { cssText: string },
      listeners: new Map<string, Set<() => void>>(),
      addEventListener(
        this: { listeners: Map<string, Set<() => void>> },
        type: string,
        fn: () => void,
      ) {
        const set = this.listeners.get(type) ?? new Set();
        set.add(fn);
        this.listeners.set(type, set);
      },
      removeEventListener(
        this: { listeners: Map<string, Set<() => void>> },
        type: string,
        fn: () => void,
      ) {
        this.listeners.get(type)?.delete(fn);
      },
    };
    initOptions: Record<string, unknown> = {};
    renderer: Record<string, unknown> = {
      ...(rendererShape.build?.() ?? {
        name: "webgl",
        context: { webGLVersion: 2 },
        gl: mockGl(),
      }),
      width: 800,
      height: 600,
      resolution: 1,
      view: { antialias: false },
      runners: {
        prerender: new MockRunner("prerender"),
        contextChange: new MockRunner("contextChange"),
        resolutionChange: new MockRunner("resolutionChange"),
      },
      resize(
        this: {
          width: number;
          height: number;
          resolution: number;
          runners: { resolutionChange: MockRunner };
        },
        w: number,
        h: number,
        resolution?: number,
      ) {
        this.width = w;
        this.height = h;
        if (resolution !== undefined && resolution !== this.resolution) {
          this.resolution = resolution;
          this.runners.resolutionChange.emit(resolution);
        }
      },
      render: vi.fn(),
      generateTexture: vi.fn((options: unknown) => ({
        label: "generated",
        options,
      })),
    };
    render = vi.fn();
    initialized = false;
    destroyCalled = false;

    constructor() {
      policy.steps.push("application");
    }

    async init(opts: Record<string, unknown> = {}): Promise<void> {
      this.initialized = true;
      this.initOptions = opts;
      if (typeof opts.resolution === "number")
        this.renderer["resolution"] = opts.resolution;
    }

    destroy(): void {
      this.ticker.remove(this.render);
      for (const runner of Object.values(
        this.renderer["runners"] as Record<string, MockRunner>,
      )) {
        runner.destroy();
      }
      this.destroyCalled = true;
    }
  }

  return {
    mocks: {
      MockContainer,
      MockTicker,
      MockApplication,
      MockRunner,
      rendererShape,
    },
  };
});

vi.mock("pixi.js", () => {
  class MockFilter {
    enabled = true;
    constructor(public label = "filter") {}
  }
  class MockGraphics extends mocks.MockContainer {
    /** Union of every drawn rectangle, as Pixi measures local bounds. */
    bounds = { x: 0, y: 0, width: 0, height: 0 };
    clear(): this {
      this.bounds = { x: 0, y: 0, width: 0, height: 0 };
      return this;
    }
    rect(x: number, y: number, width: number, height: number): this {
      const right = Math.max(this.bounds.x + this.bounds.width, x + width);
      const bottom = Math.max(this.bounds.y + this.bounds.height, y + height);
      const left = this.bounds.width === 0 ? x : Math.min(this.bounds.x, x);
      const top = this.bounds.height === 0 ? y : Math.min(this.bounds.y, y);
      this.bounds = {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
      };
      return this;
    }
    fill(): this {
      return this;
    }
    getLocalBounds(): {
      rectangle: { x: number; y: number; width: number; height: number };
    } {
      return { rectangle: this.bounds };
    }
    destroy(): void {
      // mirror Pixi v8: just a no-op marker, parent removeChild already
      // detaches us from any container.
    }
  }
  /** Enough of a Pixi render texture for the buffer code paths. */
  class MockRenderTexture {
    static created: MockRenderTexture[] = [];
    source: { resolution: number; destroyed: boolean };
    private readonly handlers = new Map<string, Array<() => void>>();
    constructor(
      public width: number,
      public height: number,
      resolution: number,
      public antialias: boolean,
    ) {
      this.source = { resolution, destroyed: false };
    }
    once(event: string, fn: () => void): void {
      const list = this.handlers.get(event) ?? [];
      list.push(fn);
      this.handlers.set(event, list);
    }
    emit(event: string): void {
      for (const fn of this.handlers.get(event) ?? []) fn();
      this.handlers.delete(event);
    }
    static create(options: {
      width: number;
      height: number;
      resolution: number;
      antialias?: boolean;
    }): MockRenderTexture {
      const texture = new MockRenderTexture(
        options.width,
        options.height,
        options.resolution,
        options.antialias ?? false,
      );
      MockRenderTexture.created.push(texture);
      return texture;
    }
    resize(width: number, height: number, resolution: number): void {
      this.width = width;
      this.height = height;
      this.source.resolution = resolution;
    }
    destroy(): void {
      this.source.destroyed = true;
      this.emit("destroy");
    }
  }
  /** A canvas text: its style, and what the renderer does to redraw it. */
  class MockTextStyle {
    updates = 0;
    constructor(readonly fontFamily: string | string[]) {}
    update(): void {
      this.updates++;
    }
  }
  class MockText extends mocks.MockContainer {
    destroyed = false;
    readonly style: MockTextStyle;
    constructor(options: { fontFamily: string | string[] }) {
      super();
      this.style = new MockTextStyle(options.fontFamily);
    }
  }
  class MockSplitText extends MockText {}
  return {
    extensions: { add: vi.fn() },
    UPDATE_PRIORITY: { LOW: -25 },
    Application: mocks.MockApplication,
    Container: mocks.MockContainer,
    Text: MockText,
    SplitText: MockSplitText,
    CanvasTextMetrics: { clearMetrics: vi.fn() },
    Graphics: MockGraphics,
    Filter: MockFilter,
    AlphaFilter: class extends MockFilter {
      alpha: number;
      constructor(opts?: { alpha?: number }) {
        super("alpha");
        this.alpha = opts?.alpha ?? 1;
      }
    },
    TextureStyle: { defaultOptions: { scaleMode: "linear" } },
    RenderTexture: MockRenderTexture,
    Color: class {
      constructor(private readonly value: number) {}
      toArray(): number[] {
        return [this.value, 0, 0, 1];
      }
    },
    Rectangle: class {
      constructor(
        public x: number,
        public y: number,
        public width: number,
        public height: number,
      ) {}
    },
  };
});

import {
  Component,
  Engine,
  EngineContext,
  GameLoop,
  GameLoopKey,
  ProcessSystem,
  ProcessSystemKey,
  Scene,
  SceneManager,
  SceneManagerKey,
  Phase,
  System,
  SystemScheduler,
  SystemSchedulerKey,
  QueryCache,
  QueryCacheKey,
  EventBus,
  EventBusKey,
  ErrorBoundary,
  ErrorBoundaryKey,
  InspectorKey,
  Logger,
  LogLevel,
  SceneHookRegistry,
  SceneHookRegistryKey,
  markPointerConsumeContainer,
  unmarkPointerConsumeContainer,
} from "@yagejs/core";
import type { EngineEvents, HostSupport, SceneTransition } from "@yagejs/core";
import { RendererPlugin } from "./RendererPlugin.js";
import { HostDisplayKey } from "./HostDisplay.js";
import type { HostDisplay } from "./HostDisplay.js";
import { TestHostDisplay } from "./TestHostDisplay.js";
import { RenderFacetContributor } from "./RenderFacetContributor.js";
import { RendererKey } from "./types.js";
import { CameraEntity } from "./CameraEntity.js";
import { CameraComponent } from "./CameraComponent.js";
import {
  SceneRenderTreeKey,
  SceneRenderTreeProviderKey,
} from "./SceneRenderTree.js";
import type { RendererConfig } from "./types.js";
import type { GraphicsDiagnostics } from "./GraphicsDiagnostics.js";
import type { DisplayContainer } from "./public-types.js";

function createInstallContext(): {
  context: EngineContext;
  gameLoop: GameLoop;
  scheduler: SystemScheduler;
} {
  const context = new EngineContext();
  const gameLoop = new GameLoop();
  const scheduler = new SystemScheduler();
  const queryCache = new QueryCache();
  const bus = new EventBus<EngineEvents>();
  const logger = new Logger({ level: LogLevel.Debug });
  const boundary = new ErrorBoundary(logger);

  context.register(GameLoopKey, gameLoop);
  context.register(SystemSchedulerKey, scheduler);
  context.register(ProcessSystemKey, new ProcessSystem());
  context.register(QueryCacheKey, queryCache);
  context.register(EventBusKey, bus);
  context.register(ErrorBoundaryKey, boundary);
  context.register(SceneHookRegistryKey, new SceneHookRegistry());
  scheduler.setErrorBoundary(boundary);

  return { context, gameLoop, scheduler };
}

const defaultConfig: RendererConfig = {
  width: 800,
  height: 600,
};

describe("RendererPlugin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // The two cases run in order: the mock of the no-eval module is evaluated
  // the first time something imports it, so the case that forbids string
  // evaluation has to be the one that triggers that import.
  describe("a page that forbids turning strings into code", () => {
    afterEach(() => {
      policy.stringEvaluation = true;
      policy.steps.length = 0;
    });

    it("leaves PixiJS its generated code where the page allows it", async () => {
      const { context } = createInstallContext();
      policy.steps.length = 0;
      await new RendererPlugin(defaultConfig).install(context);
      expect(policy.steps).toEqual(["application"]);
    });

    it("loads PixiJS's prebuilt code before the application exists", async () => {
      const { context } = createInstallContext();
      policy.stringEvaluation = false;
      policy.steps.length = 0;
      await new RendererPlugin(defaultConfig).install(context);
      expect(policy.steps).toEqual(["no-eval module", "application"]);
    });
  });

  it("has correct name and version", () => {
    const plugin = new RendererPlugin(defaultConfig);
    expect(plugin.name).toBe("renderer");
    expect(plugin.version).toBe("4.0.0");
  });

  describe("install", () => {
    it("registers all services in context", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      expect(context.has(RendererKey)).toBe(true);
      expect(context.has(SceneRenderTreeProviderKey)).toBe(true);
    });

    it("registers self as RendererKey", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      expect(context.resolve(RendererKey)).toBe(plugin);
    });

    it("attaches ticker to GameLoop", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      // GameLoop should have a ticker attached (check that loop doesn't use rAF)
      // The ticker was attached via attachTicker(), so starting the loop
      // should not throw. We can verify by checking the app ticker callbacks.
      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      expect(app.ticker.callbacks).toHaveLength(2);
    });

    it("appends canvas to container when specified", async () => {
      const container = {
        appendChild: vi.fn(),
        getBoundingClientRect: () => ({ width: 800, height: 600 }),
      } as unknown as HTMLElement;
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({ ...defaultConfig, container });
      await plugin.install(context);

      expect(
        (container as unknown as { appendChild: ReturnType<typeof vi.fn> })
          .appendChild,
      ).toHaveBeenCalledWith(plugin.canvas);
    });

    it("initializes PixiJS Application", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      expect(app.initialized).toBe(true);
    });
  });

  describe("registerSystems", () => {
    it("adds DisplaySystem to scheduler", async () => {
      const { context, scheduler } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      plugin.registerSystems(scheduler);

      const renderSystems = scheduler.getSystems("render" as never);
      expect(renderSystems).toHaveLength(1);
    });
  });

  describe("onStart", () => {
    it("registers the render facet with an Inspector installed after the renderer, and removes it on destroy", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      // Registered after install, the order a game gets when DebugPlugin
      // (which installs the Inspector) comes after the renderer.
      const unregister = vi.fn();
      const registerFacetContributor = vi.fn(() => unregister);
      const addExtension = vi.fn();
      const removeExtension = vi.fn();
      context.register(InspectorKey, {
        registerFacetContributor,
        addExtension,
        removeExtension,
      } as never);

      plugin.onStart();
      expect(registerFacetContributor).toHaveBeenCalledWith(
        expect.any(RenderFacetContributor),
      );
      plugin.onDestroy();
      expect(unregister).toHaveBeenCalledOnce();
    });

    it("reports the graphics context through the Inspector, and removes the reader on destroy", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      const extensions = new Map<string, GraphicsDiagnostics>();
      context.register(InspectorKey, {
        registerFacetContributor: () => () => {},
        addExtension: (namespace: string, api: GraphicsDiagnostics) => {
          extensions.set(namespace, api);
        },
        removeExtension: (namespace: string) => {
          extensions.delete(namespace);
        },
      } as never);

      plugin.onStart();
      const graphics = extensions.get("graphics");
      expect(graphics?.capabilities().backend).toBe("webgl2");
      expect(graphics?.contextLost()).toBe(false);

      const scene = {
        name: "town",
        layers: [{ name: "radar", renderTarget: { width: 8, height: 8 } }],
      } as unknown as Scene;
      const tree = plugin.sceneRenderTrees.createForScene(scene);
      const atlas = tree.createTexture(() => {}, { width: 8, height: 8 });
      const radar = tree.get("radar").renderTarget?.texture;
      const loose = plugin.createTexture(() => {}, { width: 8, height: 8 });
      if (!radar) throw new Error("Missing radar texture");
      [atlas, radar, loose].forEach((texture, uid) =>
        Object.assign(texture.source, {
          uid,
          format: "rgba8unorm",
          pixelWidth: 8,
          pixelHeight: 8,
          depthOrArrayLayers: 1,
        }),
      );
      Object.assign(plugin.application.renderer, {
        texture: {
          managedTextures: [atlas.source, radar.source, loose.source],
        },
      });
      const budget = graphics?.textureBudget();
      expect(budget?.estimatedBytes).toBe(3 * 8 * 8 * 4);
      expect(budget?.sources.map((row) => row.owner)).toEqual([
        "scene:town",
        "scene:town/layer:radar",
        "game",
      ]);
      plugin.sceneRenderTrees.destroyForScene(scene);
      expect(graphics?.textureBudget().sources.map((row) => row.owner)).toEqual(
        ["game"],
      );
      loose.destroy();
      expect(graphics?.textureBudget().sources).toEqual([]);

      plugin.onDestroy();
      expect(() => graphics?.textureBudget()).toThrow(/destroy/);
      expect(extensions.has("graphics")).toBe(false);
    });

    it("starts without an Inspector", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      expect(() => plugin.onStart()).not.toThrow();
      plugin.onDestroy();
    });
  });

  describe("onDestroy", () => {
    it("destroys PixiJS Application", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      plugin.onDestroy?.();
      expect(app.destroyCalled).toBe(true);
    });

    it("removes ticker callback before destroying app", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      expect(app.ticker.callbacks).toHaveLength(2);

      plugin.onDestroy?.();
      expect(app.ticker.callbacks).toHaveLength(0);
    });
  });

  describe("virtual resolution", () => {
    it("defaults virtualSize to canvas size", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      expect(plugin.virtualSize).toEqual({ width: 800, height: 600 });
    });

    it("uses custom virtual dimensions", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        virtualWidth: 1920,
        virtualHeight: 1080,
      });
      await plugin.install(context);

      expect(plugin.virtualSize).toEqual({ width: 1920, height: 1080 });
    });

    it("computes correct scale for same aspect ratio", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        width: 800,
        height: 600,
        virtualWidth: 400,
        virtualHeight: 300,
      });
      await plugin.install(context);

      // scale = min(800/400, 600/300) = min(2, 2) = 2
      // The fit transform lives on the renderer's `_worldRoot` (first child
      // of stage), not on stage itself — see RendererPlugin._worldRoot.
      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      const worldRoot = app.stage.children[0]!;
      expect(worldRoot.scale.x).toBe(2);
      expect(worldRoot.scale.y).toBe(2);
      // Stage itself stays at identity so `@pixi/tilemap` doesn't double-apply.
      expect(app.stage.scale.x).toBe(1);
      expect(app.stage.scale.y).toBe(1);
    });

    it("computes correct scale for wider canvas (pillarbox)", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        width: 1000,
        height: 600,
        virtualWidth: 400,
        virtualHeight: 300,
      });
      await plugin.install(context);

      // scale = min(1000/400, 600/300) = min(2.5, 2) = 2
      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      const worldRoot = app.stage.children[0]!;
      expect(worldRoot.scale.x).toBe(2);
      expect(worldRoot.scale.y).toBe(2);
      // offsetX = (1000 - 400*2) / 2 = 100; position is in screen space
      expect(worldRoot.position.x).toBe(100);
    });

    it("computes correct scale for taller canvas (letterbox)", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        width: 800,
        height: 800,
        virtualWidth: 400,
        virtualHeight: 300,
      });
      await plugin.install(context);

      // scale = min(800/400, 800/300) = min(2, 2.667) = 2
      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      const worldRoot = app.stage.children[0]!;
      expect(worldRoot.scale.x).toBe(2);
      expect(worldRoot.scale.y).toBe(2);
      // offsetY = (800 - 300*2) / 2 = 100; position is in screen space
      expect(worldRoot.position.y).toBe(100);
    });
  });

  describe("canvas handling", () => {
    it("exposes canvas element", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      expect(plugin.canvas).toBeDefined();
    });

    it("reports the graphics API Pixi picked", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      expect(plugin.backend).toBe("webgl");
    });

    it("passes canvas option to PixiJS when provided", async () => {
      const canvas = { tagName: "CANVAS" } as unknown as HTMLCanvasElement;
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({ ...defaultConfig, canvas });
      await plugin.install(context);

      // Application was initialized (no error), canvas option was accepted
      expect(plugin.application).toBeDefined();
    });
  });

  describe("fit configuration", () => {
    class StubResizeObserver {
      static latest: StubResizeObserver;
      disconnected = false;
      constructor(
        private readonly callback: (
          entries: { contentRect: { width: number; height: number } }[],
        ) => void,
      ) {
        StubResizeObserver.latest = this;
      }
      observe(): void {}
      disconnect(): void {
        this.disconnected = true;
      }
      fire(width: number, height: number): void {
        this.callback([{ contentRect: { width, height } }]);
      }
    }

    function makeHost(width: number, height: number): HTMLElement {
      return {
        getBoundingClientRect: () => ({
          width,
          height,
          top: 0,
          left: 0,
          right: width,
          bottom: height,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
      } as unknown as HTMLElement;
    }

    let originalRO: typeof globalThis.ResizeObserver | undefined;

    beforeEach(() => {
      originalRO = globalThis.ResizeObserver;
      globalThis.ResizeObserver =
        StubResizeObserver as unknown as typeof globalThis.ResizeObserver;
    });

    afterEach(() => {
      if (originalRO) globalThis.ResizeObserver = originalRO;
      else
        delete (globalThis as unknown as { ResizeObserver?: unknown })
          .ResizeObserver;
    });

    it("changes backing density without moving the viewport or a pointer", async () => {
      const plugin = new RendererPlugin({
        ...defaultConfig,
        resolution: 2,
        fit: { mode: "expand", target: makeHost(1000, 500) },
      });
      expect(() => plugin.setResolution(1)).toThrow(/install/);
      await plugin.install(createInstallContext().context);
      expect(plugin.resolution).toBe(2);
      const visible = plugin.visibleCanvasRect;
      const cursor = plugin.canvasToVirtual(12, 73);
      const resize = vi.spyOn(plugin.application.renderer, "resize");
      plugin.setResolution(1.5);
      plugin.setResolution(1.5);
      expect(resize).toHaveBeenCalledTimes(1);
      expect(resize).toHaveBeenCalledWith(1000, 500, 1.5);
      expect(plugin.resolution).toBe(1.5);
      expect(plugin.visibleCanvasRect).toEqual(visible);
      expect(plugin.canvasToVirtual(12, 73)).toEqual(cursor);
      plugin.setFit({ mode: "cover" });
      expect(plugin.resolution).toBe(1.5);
      for (const n of [
        0,
        -1,
        NaN,
        Infinity,
        Number.MAX_VALUE,
        Number.MIN_VALUE,
      ]) {
        expect(() => plugin.setResolution(n)).toThrow(/setResolution/);
      }
      expect(plugin.resolution).toBe(1.5);
      plugin.onDestroy();
      expect(() => plugin.setResolution(1)).toThrow(/destroy/);
      expect(() => plugin.resolution).toThrow(/destroy/);
    });

    it("keeps the configured target when only the mode changes", async () => {
      const host = makeHost(1000, 500);
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        fit: { mode: "letterbox", target: host },
      });
      await plugin.install(context);
      expect(plugin.fit.target).toBe(host);

      plugin.setFit({ mode: "cover" });

      expect(plugin.fit.mode).toBe("cover");
      expect(plugin.fit.target).toBe(host);
    });

    it("switches target when a new one is passed", async () => {
      const host = makeHost(1000, 500);
      const other = makeHost(400, 400);
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        fit: { mode: "letterbox", target: host },
      });
      await plugin.install(context);

      plugin.setFit({ mode: "letterbox", target: other });

      expect(plugin.fit.target).toBe(other);
    });

    it("publishes applied CSS and virtual geometry once, even without a game frame", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        fit: { mode: "expand", target: makeHost(800, 600) },
      });
      const seen: EngineEvents["screen:resize"][] = [];
      context.resolve(EventBusKey).on("screen:resize", (event) => {
        expect(event.canvas).toEqual(plugin.canvasSize);
        expect(event.visible).toEqual(plugin.visibleCanvasRect);
        seen.push(event);
      });
      await plugin.install(context);
      const observer = StubResizeObserver.latest;
      observer.fire(0, 0);
      observer.fire(800, 600);
      expect(seen).toHaveLength(0);
      observer.fire(1600, 1200); // same visible rectangle, new CSS size
      observer.fire(1600, 1200);
      observer.fire(2000, 1200);
      expect(seen).toEqual([
        {
          canvas: { width: 1600, height: 1200 },
          visible: { x: 0, y: 0, width: 800, height: 600 },
        },
        {
          canvas: { width: 2000, height: 1200 },
          visible: { x: -100, y: 0, width: 1000, height: 600 },
        },
      ]);
      expect(Object.isFrozen(seen[0]?.visible)).toBe(true);
      plugin.onDestroy();
      observer.fire(300, 200);
      expect(seen).toHaveLength(2);
      expect(plugin.canvasSize).toEqual({ width: 2000, height: 1200 });
    });

    it("reports setFit only when the geometry changes, including a reentrant fit", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        fit: { mode: "expand", target: makeHost(1000, 600) },
      });
      await plugin.install(context);
      const seen: EngineEvents["screen:resize"][] = [];
      context.resolve(EventBusKey).on("screen:resize", (event) => {
        seen.push(event);
        plugin.setFit({ mode: "cover" });
      });
      plugin.setFit({ mode: "letterbox" });
      expect(seen).toHaveLength(0);
      plugin.setFit({ mode: "cover" });
      expect(seen).toEqual([
        {
          canvas: { width: 1000, height: 600 },
          visible: { x: 0, y: 60, width: 800, height: 480 },
        },
      ]);
      plugin.onDestroy();
      expect(StubResizeObserver.latest.disconnected).toBe(true);
    });
  });

  describe("scene render trees", () => {
    it("exposes the per-scene render tree provider", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      expect(plugin.sceneRenderTrees).toBeDefined();
    });
  });

  describe("pointerCamera", () => {
    class Level extends Scene {
      readonly name = "level";
    }
    class Overlay extends Scene {
      readonly name = "overlay";
      override readonly pauseBelow = false;
    }
    class Menu extends Scene {
      readonly name = "menu";
    }

    async function setup(): Promise<{
      plugin: RendererPlugin;
      scenes: SceneManager;
    }> {
      const { context } = createInstallContext();
      const scenes = new SceneManager();
      context.register(SceneManagerKey, scenes);
      scenes._setContext(context);
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      return { plugin, scenes };
    }

    it("is null while no scene on the stack has a camera", async () => {
      const { plugin, scenes } = await setup();
      expect(plugin.pointerCamera()).toBeNull();
      await scenes.push(new Level());
      expect(plugin.pointerCamera()).toBeNull();
    });

    it("picks the highest-priority enabled camera, the newest entity among equals", async () => {
      const { plugin, scenes } = await setup();
      const level = new Level();
      await scenes.push(level);
      level.spawn(CameraEntity, { priority: 1 });
      const second = level.spawn(CameraEntity, { priority: 1 });
      const top = level.spawn(CameraEntity, { priority: 5 });
      level.spawn(CameraEntity, { priority: 0 });

      expect(plugin.pointerCamera()).toBe(top.get(CameraComponent));
      top.get(CameraComponent).enabled = false;
      expect(plugin.pointerCamera()).toBe(second.get(CameraComponent));
    });

    it("keeps the newest entity first among equals after a reactivation", async () => {
      const { plugin, scenes } = await setup();
      const level = new Level();
      await scenes.push(level);
      const older = level.spawn(CameraEntity);
      const newer = level.spawn(CameraEntity);
      // Leaving and rejoining the camera query moves `newer` behind `older`
      // in query order; the pick must not depend on that order.
      newer.setActive(false);
      newer.setActive(true);
      expect(plugin.pointerCamera()).toBe(newer.get(CameraComponent));
      older.setActive(false);
      older.setActive(true);
      expect(plugin.pointerCamera()).toBe(newer.get(CameraComponent));
    });

    it("uses the topmost scene on the stack that has a camera", async () => {
      const { plugin, scenes } = await setup();
      const level = new Level();
      await scenes.push(level);
      const levelCam = level.spawn(CameraEntity);

      // An overlay without a camera keeps the level's camera.
      const overlay = new Overlay();
      await scenes.push(overlay);
      expect(plugin.pointerCamera()).toBe(levelCam.get(CameraComponent));

      // An overlay with its own camera takes over while it is on top.
      const overlayCam = overlay.spawn(CameraEntity);
      expect(plugin.pointerCamera()).toBe(overlayCam.get(CameraComponent));
      await scenes.pop();
      expect(plugin.pointerCamera()).toBe(levelCam.get(CameraComponent));

      // A pause menu without a camera keeps the paused level's camera, as
      // the level is still what is drawn under it.
      await scenes.push(new Menu());
      expect(level.isPaused).toBe(true);
      expect(plugin.pointerCamera()).toBe(levelCam.get(CameraComponent));
    });
  });

  describe("transparentBelow visibility", () => {
    function makeScene(name: string, transparentBelow = false): Scene {
      // Bypass the `readonly` compile-time guard so tests can spin up scenes
      // with arbitrary flag combinations without dedicated subclasses.
      class TestScene extends Scene {
        readonly name = name;
      }
      const scene = new TestScene();
      (scene as { transparentBelow: boolean }).transparentBelow =
        transparentBelow;
      return scene;
    }

    async function setupWithSceneManager(): Promise<{
      plugin: RendererPlugin;
      scenes: SceneManager;
      bus: EventBus<EngineEvents>;
    }> {
      const { context } = createInstallContext();
      const scenes = new SceneManager();
      context.register(SceneManagerKey, scenes);
      scenes._setContext(context);
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      const bus = context.resolve(EventBusKey);
      return { plugin, scenes, bus };
    }

    it("refits a paused scene underneath a menu through its component subscription", async () => {
      const { plugin, scenes } = await setupWithSceneManager();
      const widths: number[] = [];
      class Backdrop extends Component {
        onAdd(): void {
          this.listenBus("screen:resize", ({ visible }) =>
            widths.push(visible.width),
          );
        }
      }
      const below = makeScene("below");
      await scenes.push(below);
      below.spawn("sky").add(new Backdrop());
      await scenes.push(makeScene("menu", true));
      expect(below.isPaused).toBe(true);
      const target = {
        getBoundingClientRect: () => ({ width: 1200, height: 600 }),
      } as HTMLElement;
      plugin.setFit({ mode: "expand", target });
      expect(widths).toEqual([1200]);
      await scenes.pop();
      await scenes.pop();
      plugin.setFit({ mode: "cover" });
      expect(widths).toEqual([1200]);
    });

    it("hides the below scene when an opaque scene is pushed on top", async () => {
      const { plugin, scenes } = await setupWithSceneManager();
      const below = makeScene("below");
      const top = makeScene("top", false);

      await scenes.push(below);
      const belowTree = plugin.sceneRenderTrees.getTree(below)!;
      expect((belowTree.root as unknown as { visible: boolean }).visible).toBe(
        true,
      );

      await scenes.push(top);
      expect((belowTree.root as unknown as { visible: boolean }).visible).toBe(
        false,
      );
    });

    it("keeps the below scene visible when the top scene is transparentBelow=true", async () => {
      const { plugin, scenes } = await setupWithSceneManager();
      const below = makeScene("below");
      const top = makeScene("top", true);

      await scenes.push(below);
      await scenes.push(top);

      const belowTree = plugin.sceneRenderTrees.getTree(below)!;
      expect((belowTree.root as unknown as { visible: boolean }).visible).toBe(
        true,
      );
    });

    it("re-shows a hidden below scene when the opaque cover is popped", async () => {
      const { plugin, scenes } = await setupWithSceneManager();
      const below = makeScene("below");
      const top = makeScene("top", false);

      await scenes.push(below);
      await scenes.push(top);
      const belowTree = plugin.sceneRenderTrees.getTree(below)!;
      expect((belowTree.root as unknown as { visible: boolean }).visible).toBe(
        false,
      );

      await scenes.pop();
      expect((belowTree.root as unknown as { visible: boolean }).visible).toBe(
        true,
      );
    });

    it("keeps the outgoing scene visible during a push-with-transition", async () => {
      // Pins the event-ordering invariant `installSceneVisibilityListeners`
      // depends on: `scene:pushed` must fire BEFORE `scene:transition:started`
      // for any push-with-transition, so the start-of-transition `resetVisibility`
      // can re-show the outgoing scene that the prior `applyTransparentBelow`
      // hid. If `SceneManager` ever flipped that order, this test would catch
      // the regression — the outgoing scene would cut to black mid-transition
      // instead of dissolving.
      const { plugin, scenes } = await setupWithSceneManager();
      const below = makeScene("below");
      const top = makeScene("top", false);
      await scenes.push(below);

      const belowTree = plugin.sceneRenderTrees.getTree(below)!;

      let visibleAtBegin: boolean | null = null;
      const transition: SceneTransition = {
        duration: 100,
        begin: () => {
          visibleAtBegin = (belowTree.root as unknown as { visible: boolean })
            .visible;
        },
        tick: () => {},
      };

      const pushPromise = scenes.push(top, { transition });
      // Flush microtasks so SceneManager.push gets past _pushScene's awaits
      // and runs _runTransition's synchronous emit + begin().
      await new Promise<void>((r) => setTimeout(r, 0));

      expect(visibleAtBegin).toBe(true);

      scenes._tickTransition(100);
      await pushPromise;

      // After scene:transition:ended fires recompute, the chain settles
      // with `below` hidden under the opaque `top`.
      expect((belowTree.root as unknown as { visible: boolean }).visible).toBe(
        false,
      );
    });

    it("does not re-show the outgoing scene on the frame a pop transition ends (#102)", async () => {
      // Regression: the end-of-transition recompute must run against the
      // post-pop stack. If it sees the stale stack (outgoing scene still on
      // top), `applyTransparentBelow` re-shows the outgoing root for the
      // frame that renders right as the transition ends — a one-frame flash.
      const { plugin, scenes, bus } = await setupWithSceneManager();
      const a = makeScene("a", false);
      const b = makeScene("b", false);
      await scenes.push(a);
      await scenes.push(b);

      const aTree = plugin.sceneRenderTrees.getTree(a)!;

      // Capture the world state at the instant `scene:transition:ended` fires
      // — this is the frame that would have flashed.
      let bStillOnStackAtEnd: boolean | null = null;
      let aVisibleAtEnd: boolean | null = null;
      bus.on("scene:transition:ended", () => {
        bStillOnStackAtEnd = scenes.all.includes(b);
        aVisibleAtEnd = (aTree.root as unknown as { visible: boolean }).visible;
      });

      const transition: SceneTransition = { duration: 100, tick: () => {} };
      const popPromise = scenes.pop({ transition });
      await new Promise<void>((r) => setTimeout(r, 0));

      scenes._tickTransition(100);
      await popPromise;

      expect(bStillOnStackAtEnd).toBe(false);
      expect(aVisibleAtEnd).toBe(true);
      expect((aTree.root as unknown as { visible: boolean }).visible).toBe(
        true,
      );
    });
  });

  describe("screen-scope fx.addEffect", () => {
    it("attaches the filter to app.stage", async () => {
      const { rawFilter } = await import("./effects/rawFilter.js");
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      const f = { enabled: true, label: "screen-vignette" };
      plugin.fx.addEffect(rawFilter(f as never));

      const stage = plugin.application.stage as unknown as {
        filters: unknown;
      };
      expect(stage.filters).toEqual([f]);
    });

    it("strips owned filters but preserves user-assigned filters on destroy", async () => {
      const { rawFilter } = await import("./effects/rawFilter.js");
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      const userFilter = { enabled: true, label: "user" };
      const ownedFilter = { enabled: true, label: "screen-vignette" };
      plugin.fx.addEffect(rawFilter(ownedFilter as never));

      const stage = plugin.application.stage as unknown as {
        filters: unknown[] | null;
      };
      // Simulate a caller appending their own filter alongside the host's
      // owned one (real callers would do `stage.filters = [...stage.filters,
      // userFilter]`). The overwrite makes the post-onDestroy assertion
      // independent of any prior state EffectsHost may have left behind.
      stage.filters = [userFilter, ownedFilter];

      plugin.onDestroy();
      expect(stage.filters).toEqual([userFilter]);
    });

    it("fx is undefined before install (no ProcessSystem yet)", () => {
      const plugin = new RendererPlugin(defaultConfig);
      // Plugin must be installed before its screen-scope EffectsHost exists;
      // accessing `.fx` before that is a programmer error.
      expect(plugin.fx).toBeUndefined();
    });
  });

  describe("display", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    /** The eight members, with the message each reports outside the run. */
    const DISPLAY_MEMBERS = [
      "isFullscreen",
      "fullscreenSupport",
      "orientation",
      "orientationLockSupport",
      "requestFullscreen",
      "exitFullscreen",
      "lockOrientation",
      "unlockOrientation",
    ] as const;

    function unavailableMessage(member: string): string {
      return (
        `RendererPlugin.${member}: the display is only available from the ` +
        "renderer's onStart to engine.destroy(). A plugin that reads it in " +
        "its own onStart must be registered after RendererPlugin."
      );
    }

    /** Read every display member, collecting the failure each one reports. */
    async function readAll(plugin: RendererPlugin): Promise<string[]> {
      const reads: Record<(typeof DISPLAY_MEMBERS)[number], () => unknown> = {
        isFullscreen: () => plugin.isFullscreen,
        fullscreenSupport: () => plugin.fullscreenSupport,
        orientation: () => plugin.orientation,
        orientationLockSupport: () => plugin.orientationLockSupport,
        requestFullscreen: () => plugin.requestFullscreen(),
        exitFullscreen: () => plugin.exitFullscreen(),
        lockOrientation: () => plugin.lockOrientation("portrait"),
        unlockOrientation: () => plugin.unlockOrientation(),
      };
      const failures: string[] = [];
      for (const member of DISPLAY_MEMBERS) {
        try {
          await reads[member]();
          failures.push(`${member}: no failure`);
        } catch (error) {
          failures.push((error as Error).message);
        }
      }
      return failures;
    }

    interface HarnessOptions {
      readonly display?: HostDisplay;
      readonly config?: Partial<RendererConfig>;
    }

    interface Harness {
      readonly plugin: RendererPlugin;
      readonly boundary: ErrorBoundary;
      readonly fullscreenEvents: boolean[];
      readonly orientationEvents: OrientationType[];
      /** Both events in the order they were emitted, by name. */
      readonly order: string[];
    }

    /** Install and start a renderer, recording both display events. */
    async function startRenderer(
      options: HarnessOptions = {},
    ): Promise<Harness> {
      const { context } = createInstallContext();
      const bus = context.resolve(EventBusKey);
      const boundary = context.resolve(ErrorBoundaryKey);
      bus._setErrorBoundary(boundary);
      if (options.display) context.register(HostDisplayKey, options.display);
      const fullscreenEvents: boolean[] = [];
      const orientationEvents: OrientationType[] = [];
      const order: string[] = [];
      bus.on("screen:fullscreen", ({ active }) => {
        fullscreenEvents.push(active);
        order.push("fullscreen");
      });
      bus.on("screen:orientation", ({ type }) => {
        orientationEvents.push(type);
        order.push("orientation");
      });
      const plugin = new RendererPlugin({
        ...defaultConfig,
        ...options.config,
      });
      await plugin.install(context);
      plugin.onStart();
      return { plugin, boundary, fullscreenEvents, orientationEvents, order };
    }

    /** The state a {@link manualDisplay} reports, before validation. */
    interface ManualState {
      active: unknown;
      support: unknown;
      current: unknown;
      lockSupport: unknown;
    }

    /**
     * A display whose fullscreen transitions settle when the test says so, so
     * a test can observe what the renderer does while one is in flight and in
     * which order it publishes the result.
     */
    function manualDisplay(initial: Partial<ManualState> = {}): {
      display: HostDisplay;
      state: ManualState;
      calls: string[];
      rejectWith: { error: Error | null };
      settle: () => void;
      notify: () => void;
      notifyDetached: () => void;
      stops: () => number;
    } {
      const state: ManualState = {
        active: false,
        support: "supported",
        current: "landscape-primary",
        lockSupport: "supported",
        ...initial,
      };
      const calls: string[] = [];
      const rejectWith: { error: Error | null } = { error: null };
      let pending: (() => void) | null = null;
      let changed: (() => void) | null = null;
      // Kept past the stop function, so a test can report a change the way a
      // host whose own listener outlives the engine does.
      let detached: (() => void) | null = null;
      let stops = 0;
      const transition = (to: boolean): Promise<void> =>
        new Promise<void>((resolve, reject) => {
          pending = () => {
            pending = null;
            if (rejectWith.error) {
              reject(rejectWith.error);
              return;
            }
            state.active = to;
            resolve();
          };
        });
      const display: HostDisplay = {
        fullscreen: {
          get support(): HostSupport {
            return state.support as HostSupport;
          },
          get active(): boolean {
            return state.active as boolean;
          },
          request(): Promise<void> {
            calls.push("request");
            return transition(true);
          },
          exit(): Promise<void> {
            calls.push("exit");
            return transition(false);
          },
        },
        orientation: {
          get current(): OrientationType | null {
            return state.current as OrientationType | null;
          },
          get lockSupport(): HostSupport {
            return state.lockSupport as HostSupport;
          },
          lock(lock): Promise<void> {
            calls.push(`lock:${lock}`);
            state.current = lock === "portrait" ? "portrait-primary" : lock;
            return Promise.resolve();
          },
          unlock(): Promise<void> {
            calls.push("unlock");
            return Promise.resolve();
          },
        },
        watch(fn): () => void {
          changed = fn;
          detached = fn;
          return () => {
            stops += 1;
            changed = null;
          };
        },
      };
      return {
        display,
        state,
        calls,
        rejectWith,
        settle: () => pending?.(),
        notify: () => changed?.(),
        notifyDetached: () => detached?.(),
        stops: () => stops,
      };
    }

    it("reports every member as unavailable before the engine starts", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      expect(await readAll(plugin)).toEqual(
        DISPLAY_MEMBERS.map(unavailableMessage),
      );
    });

    it("reports every member as unavailable after the engine is destroyed", async () => {
      const { plugin } = await startRenderer({
        display: new TestHostDisplay(),
      });
      plugin.onDestroy();

      expect(await readAll(plugin)).toEqual(
        DISPLAY_MEMBERS.map(unavailableMessage),
      );
    });

    it("reads a registered display and leaves the page alone", async () => {
      const documentAddEventListener = vi.fn();
      const orientationAddEventListener = vi.fn();
      vi.stubGlobal("document", {
        fullscreenElement: null,
        fullscreenEnabled: true,
        addEventListener: documentAddEventListener,
        removeEventListener: vi.fn(),
      });
      vi.stubGlobal("window", {
        screen: {
          orientation: {
            type: "portrait-primary",
            addEventListener: orientationAddEventListener,
            removeEventListener: vi.fn(),
          },
        },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      });
      const display = new TestHostDisplay({ orientation: "landscape-primary" });

      const { plugin } = await startRenderer({ display });

      expect(plugin.fullscreenSupport).toBe("supported");
      expect(plugin.orientation).toBe("landscape-primary");
      const attached = documentAddEventListener.mock.calls.map(
        (args: unknown[]) => args[0],
      );
      expect(attached).not.toContain("fullscreenchange");
      expect(attached).not.toContain("webkitfullscreenchange");
      expect(orientationAddEventListener).not.toHaveBeenCalled();
    });

    it("asks the configured container for fullscreen with no display registered", async () => {
      const requestFullscreen = vi.fn().mockResolvedValue(undefined);
      const container = {
        requestFullscreen,
        appendChild: vi.fn(),
        getBoundingClientRect: () => ({ width: 800, height: 600 }),
      } as unknown as HTMLElement;
      vi.stubGlobal("document", {
        fullscreenElement: null,
        fullscreenEnabled: true,
        exitFullscreen: vi.fn().mockResolvedValue(undefined),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      });

      const { plugin } = await startRenderer({ config: { container } });
      await plugin.requestFullscreen();

      expect(requestFullscreen).toHaveBeenCalledOnce();
    });

    it("asks the canvas for fullscreen when there is no container", async () => {
      vi.stubGlobal("document", {
        fullscreenElement: null,
        fullscreenEnabled: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      });
      const { plugin } = await startRenderer();
      const canvas = plugin.canvas as unknown as {
        requestFullscreen: () => Promise<void>;
      };
      canvas.requestFullscreen = vi.fn().mockResolvedValue(undefined);

      await plugin.requestFullscreen();

      expect(canvas.requestFullscreen).toHaveBeenCalledOnce();
    });

    it("takes the part a display leaves out from the page", async () => {
      vi.stubGlobal("window", {
        screen: { orientation: { type: "portrait-secondary" } },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      });
      const fullscreenOnly: HostDisplay = {
        fullscreen: {
          support: "unsupported",
          active: false,
          request: () => Promise.resolve(),
          exit: () => Promise.resolve(),
        },
        watch: () => () => {},
      };

      const { plugin } = await startRenderer({ display: fullscreenOnly });

      expect(plugin.fullscreenSupport).toBe("unsupported");
      expect(plugin.orientation).toBe("portrait-secondary");
      expect(plugin.orientationLockSupport).toBe("unsupported");
    });

    it("takes fullscreen from the page for a display that only reports orientation", async () => {
      const orientationOnly: HostDisplay = {
        orientation: {
          current: "portrait-primary",
          lockSupport: "supported",
          lock: () => Promise.resolve(),
          unlock: () => Promise.resolve(),
        },
        watch: () => () => {},
      };

      const { plugin } = await startRenderer({ display: orientationOnly });

      // No document in this environment, so the page reports no fullscreen.
      expect(plugin.fullscreenSupport).toBe("unsupported");
      expect(plugin.orientation).toBe("portrait-primary");
      expect(plugin.orientationLockSupport).toBe("supported");
    });

    it("emits nothing when the display reports from inside its watch", async () => {
      const display = new TestHostDisplay({
        fullscreen: true,
        orientation: "landscape-primary",
      });
      const watch = display.watch.bind(display);
      display.watch = (changed) => {
        const stop = watch(changed);
        changed();
        return stop;
      };

      const { fullscreenEvents, orientationEvents } = await startRenderer({
        display,
      });

      expect(fullscreenEvents).toEqual([]);
      expect(orientationEvents).toEqual([]);
    });

    it("emits one event per state that moved", async () => {
      const display = new TestHostDisplay({ orientation: "portrait-primary" });
      const { plugin, fullscreenEvents, orientationEvents, order } =
        await startRenderer({ display });

      // The state at start is the baseline, not a change.
      expect(plugin.isFullscreen).toBe(false);
      expect(fullscreenEvents).toEqual([]);
      expect(orientationEvents).toEqual([]);

      display.set({ fullscreen: false });
      expect(fullscreenEvents).toEqual([]);
      expect(orientationEvents).toEqual([]);

      display.set({ orientation: "landscape-primary" });
      expect(orientationEvents).toEqual(["landscape-primary"]);

      display.set({ orientation: null });
      expect(orientationEvents).toEqual(["landscape-primary"]);

      order.length = 0;
      display.set({ fullscreen: true, orientation: "portrait-secondary" });
      expect(fullscreenEvents).toEqual([true]);
      expect(orientationEvents).toEqual([
        "landscape-primary",
        "portrait-secondary",
      ]);
      // One change of both states publishes fullscreen first.
      expect(order).toEqual(["fullscreen", "orientation"]);
    });

    it("resolves a request that changes nothing without asking the host", async () => {
      const { display, calls } = manualDisplay({ active: true });
      const { plugin, fullscreenEvents } = await startRenderer({ display });

      await expect(plugin.requestFullscreen()).resolves.toBeUndefined();

      expect(calls).toEqual([]);
      expect(fullscreenEvents).toEqual([]);
    });

    it("rejects a request on a host that cannot change to fullscreen", async () => {
      const { display, calls } = manualDisplay({ support: "unsupported" });
      const { plugin } = await startRenderer({ display });

      await expect(plugin.requestFullscreen()).rejects.toThrow(
        "RendererPlugin.requestFullscreen: this host cannot change to " +
          'fullscreen (fullscreenSupport is "unsupported").',
      );
      expect(calls).toEqual([]);
    });

    it("asks a host that cannot tell whether it supports fullscreen", async () => {
      const { display, calls, settle } = manualDisplay({ support: "unknown" });
      const { plugin } = await startRenderer({ display });

      const pending = plugin.requestFullscreen();
      settle();
      await pending;

      expect(calls).toEqual(["request"]);
      expect(plugin.isFullscreen).toBe(true);
    });

    it("emits the change before the request resolves", async () => {
      const { display, settle } = manualDisplay();
      const { plugin, fullscreenEvents } = await startRenderer({ display });

      const pending = plugin.requestFullscreen();
      expect(fullscreenEvents).toEqual([]);
      settle();
      await pending;

      expect(fullscreenEvents).toEqual([true]);
    });

    it("passes a host's refusal on and emits nothing", async () => {
      const refusal = new TypeError("Permissions check failed");
      const { display, rejectWith, settle } = manualDisplay();
      rejectWith.error = refusal;
      const { plugin, fullscreenEvents } = await startRenderer({ display });

      const pending = plugin.requestFullscreen();
      settle();

      await expect(pending).rejects.toBe(refusal);
      expect(fullscreenEvents).toEqual([]);
    });

    it("shares one request between callers", async () => {
      const { display, calls, settle } = manualDisplay();
      const { plugin } = await startRenderer({ display });

      const first = plugin.requestFullscreen();
      const second = plugin.requestFullscreen();
      expect(second).toBe(first);
      settle();
      await Promise.all([first, second]);

      expect(calls).toEqual(["request"]);
    });

    it("shares one exit between callers", async () => {
      const { display, calls, settle } = manualDisplay({ active: true });
      const { plugin } = await startRenderer({ display });

      const first = plugin.exitFullscreen();
      const second = plugin.exitFullscreen();
      expect(second).toBe(first);
      settle();
      await Promise.all([first, second]);

      expect(calls).toEqual(["exit"]);
    });

    it("runs an exit after the request it interrupts", async () => {
      const { display, calls, settle } = manualDisplay();
      const { plugin, fullscreenEvents } = await startRenderer({ display });

      const request = plugin.requestFullscreen();
      const exit = plugin.exitFullscreen();
      settle();
      await request;
      settle();
      await exit;

      expect(calls).toEqual(["request", "exit"]);
      expect(fullscreenEvents).toEqual([true, false]);
      expect(plugin.isFullscreen).toBe(false);
    });

    it("runs a request after the exit it interrupts", async () => {
      const { display, calls, settle } = manualDisplay({ active: true });
      const { plugin, fullscreenEvents } = await startRenderer({ display });

      const exit = plugin.exitFullscreen();
      const request = plugin.requestFullscreen();
      settle();
      await exit;
      settle();
      await request;

      expect(calls).toEqual(["exit", "request"]);
      expect(fullscreenEvents).toEqual([false, true]);
      expect(plugin.isFullscreen).toBe(true);
    });

    it("leaves fullscreen after exit, request, exit, the last call winning", async () => {
      const { display, calls, settle } = manualDisplay({ active: true });
      const { plugin, fullscreenEvents } = await startRenderer({ display });

      const first = plugin.exitFullscreen();
      const overridden = plugin.requestFullscreen();
      const last = plugin.exitFullscreen();
      settle();
      await Promise.all([first, overridden, last]);

      expect(calls).toEqual(["exit"]);
      expect(fullscreenEvents).toEqual([false]);
      expect(plugin.isFullscreen).toBe(false);
    });

    it("stays fullscreen after request, exit, request, the last call winning", async () => {
      const { display, calls, settle } = manualDisplay();
      const { plugin, fullscreenEvents } = await startRenderer({ display });

      const first = plugin.requestFullscreen();
      const overridden = plugin.exitFullscreen();
      const last = plugin.requestFullscreen();
      settle();
      await Promise.all([first, overridden, last]);

      expect(calls).toEqual(["request"]);
      expect(fullscreenEvents).toEqual([true]);
      expect(plugin.isFullscreen).toBe(true);
    });

    it("runs the latest direction once the step in flight settles", async () => {
      const { display, calls, settle } = manualDisplay({ active: true });
      const { plugin, fullscreenEvents } = await startRenderer({ display });

      const first = plugin.exitFullscreen();
      const queued = [
        plugin.requestFullscreen(),
        plugin.exitFullscreen(),
        plugin.requestFullscreen(),
      ];
      settle();
      await first;
      settle();
      await Promise.all(queued);

      expect(calls).toEqual(["exit", "request"]);
      expect(fullscreenEvents).toEqual([false, true]);
      expect(plugin.isFullscreen).toBe(true);
    });

    it("rejects the queued calls with a refusal they asked for, without asking again", async () => {
      const refusal = new TypeError("Permissions check failed");
      const { display, calls, rejectWith, settle } = manualDisplay();
      rejectWith.error = refusal;
      const { plugin } = await startRenderer({ display });

      const first = plugin.requestFullscreen();
      const overridden = plugin.exitFullscreen();
      const last = plugin.requestFullscreen();
      settle();

      await expect(first).rejects.toBe(refusal);
      await expect(overridden).rejects.toBe(refusal);
      await expect(last).rejects.toBe(refusal);
      expect(calls).toEqual(["request"]);
    });

    it("resolves an exit that changes nothing without asking the host", async () => {
      const { display, calls } = manualDisplay();
      const { plugin, fullscreenEvents } = await startRenderer({ display });

      await expect(plugin.exitFullscreen()).resolves.toBeUndefined();

      expect(calls).toEqual([]);
      expect(fullscreenEvents).toEqual([]);
    });

    it("rejects an orientation lock on a host that cannot lock", async () => {
      const { display, calls } = manualDisplay({ lockSupport: "unsupported" });
      const { plugin } = await startRenderer({ display });

      await expect(plugin.lockOrientation("landscape")).rejects.toThrow(
        "RendererPlugin.lockOrientation: this host cannot lock the screen " +
          'orientation (orientationLockSupport is "unsupported").',
      );
      expect(calls).toEqual([]);
    });

    it("resolves a lock with the orientation the host reports afterwards", async () => {
      const { display, calls } = manualDisplay();
      const { plugin, orientationEvents } = await startRenderer({ display });

      await expect(plugin.lockOrientation("portrait")).resolves.toBe(
        "portrait-primary",
      );

      expect(calls).toEqual(["lock:portrait"]);
      expect(orientationEvents).toEqual(["portrait-primary"]);
    });

    it("resolves the release on a host that cannot lock", async () => {
      const { display, calls } = manualDisplay({ lockSupport: "unsupported" });
      const { plugin } = await startRenderer({ display });

      await expect(plugin.unlockOrientation()).resolves.toBeUndefined();

      expect(calls).toEqual([]);
    });

    it("releases the lock through the host", async () => {
      const { display, calls } = manualDisplay();
      const { plugin } = await startRenderer({ display });

      await plugin.unlockOrientation();

      expect(calls).toEqual(["unlock"]);
    });

    it.each([
      [
        { active: "yes" },
        'HostFullscreen.active must be a boolean, got "yes".',
      ],
      [
        { support: "maybe" },
        "HostFullscreen.support must be one of supported, unsupported, " +
          'unknown, got "maybe".',
      ],
      [
        { current: "up" },
        "HostOrientation.current must be one of portrait-primary, " +
          "portrait-secondary, landscape-primary, landscape-secondary or " +
          'null, got "up".',
      ],
      [
        { lockSupport: 7 },
        "HostOrientation.lockSupport must be one of supported, unsupported, " +
          "unknown, got 7.",
      ],
    ])("rejects the value %o a host reports", async (broken, message) => {
      const { display, state } = manualDisplay();
      const { plugin, fullscreenEvents, orientationEvents } =
        await startRenderer({ display });
      Object.assign(state, broken);

      expect(() => {
        if ("active" in broken) return plugin.isFullscreen;
        if ("support" in broken) return plugin.fullscreenSupport;
        if ("current" in broken) return plugin.orientation;
        return plugin.orientationLockSupport;
      }).toThrow(message);
      expect(fullscreenEvents).toEqual([]);
      expect(orientationEvents).toEqual([]);
    });

    it("passes a host's refusal of an exit on and emits nothing", async () => {
      const refusal = new TypeError("Document not active");
      const { display, rejectWith, settle } = manualDisplay({ active: true });
      rejectWith.error = refusal;
      const { plugin, fullscreenEvents } = await startRenderer({ display });

      const pending = plugin.exitFullscreen();
      settle();

      await expect(pending).rejects.toBe(refusal);
      expect(fullscreenEvents).toEqual([]);
    });

    it("rejects a request that reads a broken value from the host", async () => {
      const { display, state } = manualDisplay();
      const { plugin } = await startRenderer({ display });
      state.active = "yes";

      await expect(plugin.requestFullscreen()).rejects.toThrow(
        'HostFullscreen.active must be a boolean, got "yes".',
      );
    });

    it("rejects an exit that reads a broken value from the host", async () => {
      const { display, state } = manualDisplay();
      const { plugin } = await startRenderer({ display });
      state.active = 1;

      await expect(plugin.exitFullscreen()).rejects.toThrow(
        "HostFullscreen.active must be a boolean, got 1.",
      );
    });

    it("rejects a lock and a release that read a broken value", async () => {
      const { display, state } = manualDisplay();
      const { plugin } = await startRenderer({ display });
      state.lockSupport = null;
      const message =
        "HostOrientation.lockSupport must be one of supported, unsupported, " +
        "unknown, got null.";

      await expect(plugin.lockOrientation("portrait")).rejects.toThrow(message);
      await expect(plugin.unlockOrientation()).rejects.toThrow(message);
    });

    it("stops watching the display once, on destroy", async () => {
      const { display, state, stops, notifyDetached } = manualDisplay();
      const { plugin, fullscreenEvents } = await startRenderer({ display });

      plugin.onDestroy();
      expect(stops()).toBe(1);

      state.active = true;
      expect(() => notifyDetached()).not.toThrow();
      expect(fullscreenEvents).toEqual([]);
    });

    it("records a throwing event handler and reports it to the caller", async () => {
      const failure = new Error("handler failed");
      const { display, settle, notifyDetached } = manualDisplay();
      const { context } = createInstallContext();
      const bus = context.resolve(EventBusKey);
      const boundary = context.resolve(ErrorBoundaryKey);
      bus._setErrorBoundary(boundary);
      context.register(HostDisplayKey, display);
      bus.on("screen:fullscreen", () => {
        throw failure;
      });
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      plugin.onStart();

      const pending = plugin.requestFullscreen();
      settle();
      await expect(pending).rejects.toBe(failure);

      expect(boundary.getCallbackErrors()).toHaveLength(1);
      expect(boundary.getCallbackErrors()[0]?.event).toBe("screen:fullscreen");
      // The state was stored before the handler ran, so the same state is not
      // a change: the handler, which throws on every emit, is not called
      // again.
      expect(plugin.isFullscreen).toBe(true);
      expect(() => notifyDetached()).not.toThrow();
      expect(boundary.getCallbackErrors()).toHaveLength(1);
    });

    it("follows the display's pixel ratio unless the game fixed the resolution", async () => {
      const matchMedia = vi.fn(() => ({
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      vi.stubGlobal("window", {
        devicePixelRatio: 2,
        matchMedia,
        screen: {},
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      });

      const { plugin } = await startRenderer();
      expect(matchMedia).toHaveBeenCalledWith("(resolution: 2dppx)");

      matchMedia.mockClear();
      plugin.setResolution(2); // pin even if the current density matches
      plugin.setFit({ mode: "expand" });
      expect(matchMedia).not.toHaveBeenCalled();
      plugin.setResolution(1);
      plugin.setResolution("auto");
      expect(plugin.resolution).toBe(2);
      expect(matchMedia).toHaveBeenCalledTimes(1);
      matchMedia.mockClear();
      await startRenderer({ config: { resolution: 1 } });
      expect(matchMedia).not.toHaveBeenCalled();

      await startRenderer({ config: { pixi: { resolution: 1 } } });
      expect(matchMedia).not.toHaveBeenCalled();
    });
  });

  describe("backgroundColor", () => {
    async function initOptions(
      config: RendererConfig,
    ): Promise<Record<string, unknown>> {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(config);
      await plugin.install(context);
      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      return app.initOptions;
    }

    it("clears to opaque black when left out", async () => {
      const options = await initOptions(defaultConfig);
      expect(options["backgroundColor"]).toBe(0x000000);
      expect(options["backgroundAlpha"]).toBeUndefined();
    });

    it("clears to the given color, opaque", async () => {
      const options = await initOptions({
        ...defaultConfig,
        backgroundColor: 0x1a1a2e,
      });
      expect(options["backgroundColor"]).toBe(0x1a1a2e);
      expect(options["backgroundAlpha"]).toBeUndefined();
    });

    it('clears to transparent pixels with "transparent"', async () => {
      const options = await initOptions({
        ...defaultConfig,
        backgroundColor: "transparent",
      });
      expect(options["backgroundAlpha"]).toBe(0);
    });

    it("lets an explicit pixi.backgroundAlpha win", async () => {
      const options = await initOptions({
        ...defaultConfig,
        backgroundColor: "transparent",
        pixi: { backgroundAlpha: 0.5 },
      });
      expect(options["backgroundAlpha"]).toBe(0.5);
    });

    it.each([Number.NaN, Number.POSITIVE_INFINITY, "none", "#000000"])(
      "throws at construction for %s",
      (value) => {
        expect(
          () =>
            new RendererPlugin({
              ...defaultConfig,
              backgroundColor: value as number,
            }),
        ).toThrow(/backgroundColor must be a hex number or "transparent"/);
      },
    );
  });

  describe("pixelArtPreset", () => {
    // The mocked TextureStyle module is shared across tests in this file —
    // every assertion below either resets it explicitly or only inspects
    // values it just wrote. Without the reset, an earlier test setting
    // `nearest` would make the "doesn't touch defaults" assertion in the
    // next test trivially pass.
    beforeEach(async () => {
      const pixi = (await import("pixi.js")) as unknown as {
        TextureStyle: { defaultOptions: { scaleMode: string } };
      };
      pixi.TextureStyle.defaultOptions.scaleMode = "linear";
    });

    it("flips TextureStyle.defaultOptions.scaleMode to 'nearest' when enabled", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        pixelArtPreset: true,
      });
      await plugin.install(context);

      const pixi = (await import("pixi.js")) as unknown as {
        TextureStyle: { defaultOptions: { scaleMode: string } };
      };
      expect(pixi.TextureStyle.defaultOptions.scaleMode).toBe("nearest");
    });

    it("leaves TextureStyle.defaultOptions alone when disabled (default)", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      const pixi = (await import("pixi.js")) as unknown as {
        TextureStyle: { defaultOptions: { scaleMode: string } };
      };
      expect(pixi.TextureStyle.defaultOptions.scaleMode).toBe("linear");
    });

    it("passes roundPixels: true to Application.init when enabled", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        pixelArtPreset: true,
      });
      await plugin.install(context);

      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      expect(app.initOptions.roundPixels).toBe(true);
    });

    it("lets explicit pixi.roundPixels override the preset", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        pixelArtPreset: true,
        pixi: { roundPixels: false },
      });
      await plugin.install(context);

      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      expect(app.initOptions.roundPixels).toBe(false);
    });

    it("keeps Tab from turning on Pixi's accessibility layer", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      expect(app.initOptions["accessibilityOptions"]).toEqual({
        activateOnTab: false,
      });
    });

    it("keeps the game's accessibility options, a Tab opt-in included", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        pixi: { accessibilityOptions: { debug: true, activateOnTab: true } },
      });
      await plugin.install(context);

      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      expect(app.initOptions["accessibilityOptions"]).toEqual({
        debug: true,
        activateOnTab: true,
      });
    });

    it("applies image-rendering CSS to the canvas when enabled", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        pixelArtPreset: true,
      });
      await plugin.install(context);

      const canvas = plugin.canvas as unknown as { style: { cssText: string } };
      // Both declarations land in order — Safari keeps the optimize-contrast
      // value, modern browsers keep `pixelated`. Asserting on substrings
      // avoids over-specifying whitespace.
      expect(canvas.style.cssText).toContain("-webkit-optimize-contrast");
      expect(canvas.style.cssText).toContain("pixelated");
    });

    it("leaves the canvas style untouched when disabled", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);

      const canvas = plugin.canvas as unknown as { style: { cssText: string } };
      expect(canvas.style.cssText).toBe("");
    });

    it("restores TextureStyle.defaultOptions.scaleMode on destroy", async () => {
      // Pixi's TextureStyle.defaultOptions is a module-level singleton; if
      // we don't restore it, later plugin instances and any texture loaded
      // after teardown inherit nearest sampling silently.
      const pixi = (await import("pixi.js")) as unknown as {
        TextureStyle: { defaultOptions: { scaleMode: string } };
      };
      pixi.TextureStyle.defaultOptions.scaleMode = "linear";

      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        pixelArtPreset: true,
      });
      await plugin.install(context);
      expect(pixi.TextureStyle.defaultOptions.scaleMode).toBe("nearest");

      plugin.onDestroy();
      expect(pixi.TextureStyle.defaultOptions.scaleMode).toBe("linear");
    });

    it("does not touch TextureStyle on destroy when preset was off", async () => {
      const pixi = (await import("pixi.js")) as unknown as {
        TextureStyle: { defaultOptions: { scaleMode: string } };
      };
      pixi.TextureStyle.defaultOptions.scaleMode = "nearest"; // simulate a value set externally

      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      plugin.onDestroy();

      // Plugin had no preset on, so destroy shouldn't clobber externally-set values.
      expect(pixi.TextureStyle.defaultOptions.scaleMode).toBe("nearest");
    });
  });

  describe("UI hit testing and pointer dispatch", () => {
    /** A container chain the hit test can walk, innermost first. */
    function chain(depth: number): Array<{ parent: object | null }> {
      const nodes: Array<{ parent: object | null }> = [];
      for (let i = 0; i < depth; i++) nodes.push({ parent: null });
      for (let i = 0; i < depth - 1; i++) {
        nodes[i]!.parent = nodes[i + 1]!;
      }
      return nodes;
    }

    /** Give the mock renderer an event boundary that reports `hit`. */
    function attachBoundary(
      plugin: RendererPlugin,
      hit: object | null,
    ): { rootTarget: unknown; hitTest: ReturnType<typeof vi.fn> } {
      const boundary = {
        rootTarget: null as unknown,
        hitTest: vi.fn(() => hit),
      };
      const renderer = plugin.application.renderer as unknown as {
        events?: { rootBoundary: unknown };
      };
      renderer.events = { rootBoundary: boundary };
      return boundary;
    }

    async function installed(): Promise<RendererPlugin> {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      return plugin;
    }

    /** Installed into a host half the virtual size, so the fit scales by 0.5. */
    async function installedHalfScale(): Promise<RendererPlugin> {
      class StubResizeObserver {
        observe(): void {}
        disconnect(): void {}
      }
      globalThis.ResizeObserver =
        StubResizeObserver as unknown as typeof globalThis.ResizeObserver;
      const host = {
        getBoundingClientRect: () => ({
          width: 400,
          height: 300,
          top: 0,
          left: 0,
          right: 400,
          bottom: 300,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
      } as unknown as HTMLElement;
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        fit: { mode: "letterbox", target: host },
      });
      await plugin.install(context);
      return plugin;
    }

    let originalResizeObserver: typeof globalThis.ResizeObserver | undefined;

    beforeEach(() => {
      originalResizeObserver = globalThis.ResizeObserver;
    });

    afterEach(() => {
      if (originalResizeObserver) {
        globalThis.ResizeObserver = originalResizeObserver;
      } else {
        delete (globalThis as unknown as { ResizeObserver?: unknown })
          .ResizeObserver;
      }
    });

    it("returns the hit container and its ancestors, innermost first", async () => {
      const plugin = await installed();
      const nodes = chain(3);
      attachBoundary(plugin, nodes[0]!);

      expect(plugin.hitTestUIPath(10, 20)).toEqual({
        path: [nodes[0], nodes[1], nodes[2]],
        consumed: false,
      });
    });

    it("marks the path consumed when any ancestor is a consume surface", async () => {
      const plugin = await installed();
      const nodes = chain(3);
      markPointerConsumeContainer(nodes[2]!);
      attachBoundary(plugin, nodes[0]!);

      expect(plugin.hitTestUIPath(10, 20)?.consumed).toBe(true);
      expect(plugin.hitTestUI(10, 20)).toBe(true);
    });

    it.each([
      { policies: ["inherit", "inherit", false], expected: false },
      { policies: ["inherit", true, false], expected: true },
      { policies: ["inherit", false, true], expected: false },
      { policies: [false, true, true], expected: false },
      { policies: [true, false, true], expected: true },
      { policies: ["inherit", "inherit", "inherit"], expected: true },
    ] as const)(
      "resolves the nearest explicit setting: $policies",
      async ({ policies, expected }) => {
        const plugin = await installed();
        const nodes = chain(3);
        policies.forEach((policy, index) =>
          markPointerConsumeContainer(nodes[index]!, policy),
        );
        attachBoundary(plugin, nodes[0]!);
        expect(plugin.hitTestUIPath(10, 20)).toEqual({
          path: nodes,
          consumed: expected,
        });
      },
    );

    it("reads ancestor changes and clearing an override on the next hit", async () => {
      const plugin = await installed();
      const nodes = chain(3);
      markPointerConsumeContainer(nodes[0]!, "inherit");
      markPointerConsumeContainer(nodes[1]!, true);
      markPointerConsumeContainer(nodes[2]!, false);
      attachBoundary(plugin, nodes[0]!);
      expect(plugin.hitTestUI(10, 20)).toBe(true);
      unmarkPointerConsumeContainer(nodes[1]!);
      expect(plugin.hitTestUI(10, 20)).toBe(false);
      markPointerConsumeContainer(nodes[2]!, true);
      expect(plugin.hitTestUI(10, 20)).toBe(true);
    });

    it("resolves an inheriting element against its current parent after reparenting", async () => {
      const plugin = await installed();
      const nodes = chain(2);
      const otherParent = {};
      markPointerConsumeContainer(nodes[0]!, "inherit");
      markPointerConsumeContainer(nodes[1]!, false);
      markPointerConsumeContainer(otherParent, true);
      attachBoundary(plugin, nodes[0]!);
      expect(plugin.hitTestUI(10, 20)).toBe(false);
      nodes[0]!.parent = otherParent;
      expect(plugin.hitTestUI(10, 20)).toBe(true);
      nodes[0]!.parent = null;
      expect(plugin.hitTestUI(10, 20)).toBe(true);
      unmarkPointerConsumeContainer(nodes[0]!);
      expect(plugin.hitTestUI(10, 20)).toBe(false);
    });

    it("reports no hit when nothing interactive is under the point", async () => {
      const plugin = await installed();
      attachBoundary(plugin, null);

      expect(plugin.hitTestUIPath(10, 20)).toBeNull();
      expect(plugin.hitTestUI(10, 20)).toBe(false);
    });

    it("reports no hit without an event system", async () => {
      const plugin = await installed();

      expect(plugin.hitTestUIPath(10, 20)).toBeNull();
      expect(plugin.hitTestUI(10, 20)).toBe(false);
    });

    it("hit-tests in canvas coordinates", async () => {
      const plugin = await installedHalfScale();
      const boundary = attachBoundary(plugin, chain(1)[0]!);

      plugin.hitTestUIPath(120, 90);

      // The canvas is half virtual size here, so the point the boundary is
      // asked about is half the one the caller named. Forwarding the virtual
      // point unconverted would land somewhere else on every scaled canvas.
      expect(boundary.hitTest).toHaveBeenCalledWith(60, 45);
    });

    it("binds the boundary root before the first frame", async () => {
      const plugin = await installed();
      const boundary = attachBoundary(plugin, chain(1)[0]!);

      plugin.hitTestUIPath(10, 20);

      expect(boundary.rootTarget).toBe(plugin.worldRoot);
    });

    it("reports whether a frame has been rendered", async () => {
      const plugin = await installed();
      const renderer = plugin.application.renderer as unknown as {
        lastObjectRendered?: unknown;
      };

      expect(plugin.hasRenderedFrame()).toBe(false);

      renderer.lastObjectRendered = plugin.application.stage;
      expect(plugin.hasRenderedFrame()).toBe(true);
    });

    /** Stands in for the DOM constructor, which node's runtime lacks. */
    class StubPointerEvent {
      constructor(
        readonly type: string,
        readonly init: PointerEventInit,
      ) {}
    }

    /**
     * Give the mock canvas a page position and an event sink, and mark a
     * frame as drawn so dispatch is allowed.
     */
    function instrument(plugin: RendererPlugin): StubPointerEvent[] {
      const dispatched: StubPointerEvent[] = [];
      const canvas = plugin.application.canvas as unknown as Record<
        string,
        unknown
      >;
      canvas["getBoundingClientRect"] = (): { left: number; top: number } => ({
        left: 12,
        top: 8,
      });
      canvas["dispatchEvent"] = (event: StubPointerEvent): boolean => {
        dispatched.push(event);
        return true;
      };
      const renderer = plugin.application.renderer as unknown as {
        lastObjectRendered?: unknown;
      };
      renderer.lastObjectRendered = plugin.application.stage;
      return dispatched;
    }

    beforeEach(() => {
      vi.stubGlobal("PointerEvent", StubPointerEvent);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("dispatches at the canvas, in client pixels", async () => {
      const plugin = await installedHalfScale();
      const dispatched = instrument(plugin);

      plugin.dispatchPointerEvent("down", { x: 120, y: 90 }, 0);

      // The canvas is half virtual size here and sits at (12, 8) in the page:
      // virtual (120, 90) is canvas (60, 45) is client (72, 53). Dispatching
      // the virtual point unconverted would land at (132, 98).
      const [event] = dispatched;
      expect(event?.type).toBe("pointerdown");
      expect(event?.init.clientX).toBe(72);
      expect(event?.init.clientY).toBe(53);
      expect(event?.init.bubbles).toBe(true);
      expect(event?.init.pointerId).toBe(1);
      expect(event?.init.pointerType).toBe("mouse");
      expect(event?.init.isPrimary).toBe(true);
    });

    it("keeps a pressed button held across a move, until its release", async () => {
      const plugin = await installed();
      const dispatched = instrument(plugin);

      plugin.dispatchPointerEvent("down", { x: 10, y: 10 }, 0);
      plugin.dispatchPointerEvent("move", { x: 20, y: 20 });
      plugin.dispatchPointerEvent("up", { x: 20, y: 20 }, 0);
      plugin.dispatchPointerEvent("move", { x: 30, y: 30 });

      // A drag reports the held button on every move it is made of, and a
      // move presses and releases nothing, which the DOM writes as -1.
      expect(
        dispatched.map((event) => [
          event.type,
          event.init.button,
          event.init.buttons,
        ]),
      ).toEqual([
        ["pointerdown", 0, 1],
        ["pointermove", -1, 1],
        ["pointerup", 0, 0],
        ["pointermove", -1, 0],
      ]);
    });

    it("maps each mouse button to its DOM bit", async () => {
      const plugin = await installed();
      const dispatched = instrument(plugin);

      plugin.dispatchPointerEvent("down", { x: 1, y: 1 }, 1);
      plugin.dispatchPointerEvent("up", { x: 1, y: 1 }, 1);
      plugin.dispatchPointerEvent("down", { x: 1, y: 1 }, 2);

      expect(
        dispatched.map((event) => [event.init.button, event.init.buttons]),
      ).toEqual([
        [1, 4],
        [1, 0],
        [2, 2],
      ]);
    });

    it("refuses to dispatch before the first rendered frame", async () => {
      const plugin = await installed();
      const dispatched = instrument(plugin);
      const renderer = plugin.application.renderer as unknown as {
        lastObjectRendered?: unknown;
      };
      renderer.lastObjectRendered = null;

      expect(() =>
        plugin.dispatchPointerEvent("down", { x: 10, y: 10 }, 0),
      ).toThrow(/needs a rendered frame/);
      expect(dispatched).toEqual([]);
    });
  });

  describe("graphics context", () => {
    interface MockPixi {
      name: string;
      resolution: number;
      gl: {
        contextLost: boolean;
        getParameter: (name: number) => unknown;
        getExtension: (name: string) => unknown;
      };
      context: { webGLVersion: number };
      gpu?: { device: unknown };
      runners: {
        contextChange: { emit(): void };
        prerender: { emit(options: { container: unknown }): void };
      };
    }

    /** A started engine drawing with a renderer, and one frame of its loop. */
    async function installed(config: RendererConfig = defaultConfig): Promise<{
      engine: Engine;
      plugin: RendererPlugin;
      bus: EventBus<EngineEvents>;
      pixi: MockPixi;
      canvas: { listeners: Map<string, Set<() => void>> };
      tick: () => void;
    }> {
      const engine = new Engine();
      const plugin = new RendererPlugin(config);
      await engine.use(plugin).start();
      const app = plugin.application as unknown as InstanceType<
        typeof mocks.MockApplication
      >;
      // The game loop's ticker function, attached after Pixi's own render.
      const frame = app.ticker.callbacks[app.ticker.callbacks.length - 1]!;
      return {
        engine,
        plugin,
        bus: engine.events,
        pixi: plugin.application.renderer as unknown as MockPixi,
        canvas: plugin.canvas as unknown as {
          listeners: Map<string, Set<() => void>>;
        },
        tick: () => frame(),
      };
    }

    /** Fire the DOM event a browser sends when it takes the context away. */
    function loseContext(canvas: {
      listeners: Map<string, Set<() => void>>;
    }): void {
      for (const fn of canvas.listeners.get("webglcontextlost") ?? []) fn();
    }

    it("reports the context only while one exists", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      const message =
        "the graphics context is only known from the renderer's install to engine.destroy().";

      expect(() => plugin.capabilities).toThrow(
        `RendererPlugin.capabilities: ${message}`,
      );
      expect(() => plugin.contextLost).toThrow(
        `RendererPlugin.contextLost: ${message}`,
      );

      await plugin.install(context);
      expect(plugin.capabilities.backend).toBe("webgl2");
      plugin.onDestroy();

      expect(() => plugin.capabilities).toThrow(
        `RendererPlugin.capabilities: ${message}`,
      );
      expect(() => plugin.contextLost).toThrow(
        `RendererPlugin.contextLost: ${message}`,
      );
    });

    it("reads what the context reports once, not every frame", async () => {
      const { plugin, pixi, tick } = await installed();
      const first = plugin.capabilities;
      expect(first).toMatchObject({
        backend: "webgl2",
        maxTextureSize: 8192,
        maxRenderTargetSize: 8192,
        maxViewportWidth: 8192,
        maxViewportHeight: 8192,
        maxSamples: 4,
        highpFragment: "supported",
        blendMinMax: "supported",
      });
      const reads = vi.spyOn(pixi.gl, "getParameter");

      for (let i = 0; i < 60; i++) tick();

      expect(reads).not.toHaveBeenCalled();
      expect(plugin.capabilities).toBe(first);
    });

    it("asks pixi for the backends it draws with", async () => {
      const cases: Array<[unknown, string[]]> = [
        [undefined, ["webgl", "webgpu"]],
        ["webgl", ["webgl", "webgpu"]],
        ["webgpu", ["webgpu", "webgl"]],
        [["webgpu"], ["webgpu"]],
      ];
      for (const [preference, expected] of cases) {
        const { context } = createInstallContext();
        const plugin = new RendererPlugin({
          ...defaultConfig,
          ...(preference === undefined
            ? {}
            : { pixi: { preference } as never }),
        });
        await plugin.install(context);
        const app = plugin.application as unknown as InstanceType<
          typeof mocks.MockApplication
        >;
        expect(app.initOptions["preference"]).toEqual(expected);
      }
    });

    it("rejects a backend it does not draw with, before anything is built", () => {
      const message =
        'RendererPlugin: pixi.preference must name "webgl" or "webgpu"; YAGE does not draw with Pixi\'s Canvas 2D renderer. Got ';
      for (const preference of ["canvas", ["webgl", "canvas"], [], "metal"]) {
        expect(
          () =>
            new RendererPlugin({
              ...defaultConfig,
              pixi: { preference } as never,
            }),
        ).toThrow(`${message}${JSON.stringify(preference)}.`);
      }
    });

    it("reports a lost context at once and tells the game in the next frame's Render phase", async () => {
      const { engine, plugin, bus, canvas, tick } = await installed();
      const seen: boolean[] = [];
      const order: string[] = [];
      bus.on("graphics:context", ({ lost }) => {
        seen.push(lost);
        order.push("event");
      });
      class UpdateProbe extends System {
        readonly phase = Phase.Update;
        update(): void {
          order.push("update");
        }
      }
      class LateRenderProbe extends System {
        readonly phase = Phase.Render;
        readonly priority = 100;
        update(): void {
          order.push("render");
        }
      }
      const scheduler = engine.context.resolve(SystemSchedulerKey);
      scheduler.add(new UpdateProbe());
      scheduler.add(new LateRenderProbe());

      loseContext(canvas);
      expect(plugin.contextLost).toBe(true);
      expect(seen).toEqual([]);

      tick();
      expect(seen).toEqual([true]);
      expect(order).toEqual(["update", "event", "render"]);

      tick();
      expect(seen).toEqual([true]);
    });

    it("stops the game loop when a handler throws, recording the handler", async () => {
      const { engine, bus, canvas, tick } = await installed();
      const failure = new Error("handler failed");
      bus.on("graphics:context", () => {
        throw failure;
      });

      loseContext(canvas);

      expect(() => tick()).toThrow(failure);
      expect(engine.loop.isRunning).toBe(false);
      expect(
        engine.context.resolve(ErrorBoundaryKey).getCallbackErrors(),
      ).toEqual([expect.objectContaining({ event: "graphics:context" })]);
    });

    it("waits for a frame while the loop is stopped", async () => {
      const { engine, bus, canvas, tick } = await installed();
      const seen: boolean[] = [];
      bus.on("graphics:context", ({ lost }) => seen.push(lost));

      engine.loop.stop();
      loseContext(canvas);
      tick();
      expect(seen).toEqual([]);

      engine.loop.start();
      engine.loop.tick(16);
      expect(seen).toEqual([true]);
    });

    it("reads the replacement context and reports the restore", async () => {
      const { plugin, bus, pixi, canvas, tick } = await installed();
      const seen: boolean[] = [];
      bus.on("graphics:context", ({ lost }) => seen.push(lost));
      const before = plugin.capabilities;

      loseContext(canvas);
      pixi.runners.contextChange.emit();

      expect(plugin.contextLost).toBe(false);
      expect(plugin.capabilities).not.toBe(before);
      expect(plugin.capabilities).toEqual(before);

      tick();
      expect(seen).toEqual([true, false]);
    });

    function fakeDevice(): {
      device: Record<string, unknown>;
      lose: (reason: string) => void;
    } {
      let settle: (info: { reason: string }) => void = () => {};
      const lost = new Promise<{ reason: string }>((resolve) => {
        settle = resolve;
      });
      return {
        device: {
          limits: { maxTextureDimension2D: 4096 },
          features: new Set<string>(["float32-filterable"]),
          lost,
        },
        lose: (reason: string) => settle({ reason }),
      };
    }

    /** Install a renderer whose pixi settled on WebGPU with `device`. */
    async function installedOnWebGPU(
      device: Record<string, unknown>,
    ): Promise<Awaited<ReturnType<typeof installed>>> {
      mocks.rendererShape.build = () => ({
        name: "webgpu",
        gpu: { device },
      });
      try {
        return await installed();
      } finally {
        mocks.rendererShape.build = null;
      }
    }

    it("reports webgpu as its backend on a webgpu device", async () => {
      const { plugin } = await installedOnWebGPU(fakeDevice().device);
      expect(plugin.backend).toBe("webgpu");
    });

    it("reads what a webgpu device reports", async () => {
      const device = fakeDevice();
      const { plugin } = await installedOnWebGPU(device.device);

      expect(plugin.capabilities).toMatchObject({
        backend: "webgpu",
        maxTextureSize: 4096,
        maxRenderTargetSize: 4096,
        maxSamples: 4,
        blendMinMax: "supported",
        rgba32float: { filter: "supported" },
      });
    });

    it("takes the engine tearing its own device down for what it is", async () => {
      const device = fakeDevice();
      const { plugin } = await installedOnWebGPU(device.device);

      device.lose("destroyed");
      await Promise.resolve();

      expect(plugin.contextLost).toBe(false);
    });

    it("follows the device a webgpu restore hands back, and leaves the one it replaced", async () => {
      const first = fakeDevice();
      const second = fakeDevice();
      const stranger = fakeDevice();
      const { plugin, pixi } = await installedOnWebGPU(first.device);

      pixi.gpu = { device: second.device };
      pixi.runners.contextChange.emit();

      first.lose("unknown");
      stranger.lose("unknown");
      await Promise.resolve();
      expect(plugin.contextLost).toBe(false);

      second.lose("unknown");
      await Promise.resolve();
      expect(plugin.contextLost).toBe(true);
    });

    it("stops following the context once the renderer is destroyed", async () => {
      const { plugin, bus, pixi, canvas } = await installed();
      const seen: boolean[] = [];
      bus.on("graphics:context", ({ lost }) => seen.push(lost));
      const contextChange = pixi.runners
        .contextChange as unknown as InstanceType<typeof mocks.MockRunner>;
      const destroyRunner = contextChange.destroy.bind(contextChange);
      let leftWhenPixiDestroyed = -1;
      contextChange.destroy = () => {
        leftWhenPixiDestroyed = contextChange.items!.length;
        destroyRunner();
      };

      plugin.onDestroy();
      loseContext(canvas);

      expect(leftWhenPixiDestroyed).toBe(0);
      expect(canvas.listeners.get("webglcontextlost")?.size ?? 0).toBe(0);
      expect(seen).toEqual([]);
    });

    it("drops antialiasing on a buffer where the context cannot multisample", async () => {
      const { plugin, pixi } = await installed();
      const source = new (
        await import("pixi.js")
      ).Container() as unknown as import("./public-types.js").DisplayContainer;

      const sharp = plugin.createRenderTarget(source, {
        width: 10,
        height: 10,
        antialias: true,
      });
      expect(
        (sharp.texture as unknown as { antialias: boolean }).antialias,
      ).toBe(true);

      pixi.gl.getParameter = (name: number) => (name === 0x8d57 ? 0 : 8192);
      pixi.runners.contextChange.emit();
      const flat = plugin.createRenderTarget(source, {
        width: 10,
        height: 10,
        antialias: true,
      });
      expect(
        (flat.texture as unknown as { antialias: boolean }).antialias,
      ).toBe(false);
    });
  });

  describe("render-target layers", () => {
    it("keeps a layer's texel density when the renderer's resolution changes", async () => {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      const scene = {
        name: "radar",
        layers: [{ name: "radar", renderTarget: { width: 10, height: 10 } }],
      } as unknown as Scene;
      const radar = plugin.sceneRenderTrees
        .createForScene(scene)
        .get("radar").renderTarget!;
      expect(radar.resolution).toBe(1);

      plugin.setResolution(2);

      expect(radar.resolution).toBe(2);
      expect(radar.width).toBe(10);
      expect(radar.needsRender).toBe(true);
    });
  });

  describe("fonts", () => {
    type FontListener = (event: Event) => void;
    interface PageFonts {
      requests: string[];
      listeners: Set<FontListener>;
      load(font: string): Promise<{ family: string }[]>;
      addEventListener(type: string, listener: FontListener): void;
      removeEventListener(type: string, listener: FontListener): void;
    }

    /** Stub `document.fonts`; each load is recorded among the install steps. */
    function stubPageFonts(
      answer: (font: string) => Promise<{ family: string }[]> = (font) =>
        Promise.resolve([{ family: font }]),
    ): PageFonts {
      const fonts: PageFonts = {
        requests: [],
        listeners: new Set(),
        load(font) {
          fonts.requests.push(font);
          policy.steps.push(`font ${font}`);
          return answer(font);
        },
        addEventListener(type, listener) {
          if (type === "loadingdone") fonts.listeners.add(listener);
        },
        removeEventListener(type, listener) {
          if (type === "loadingdone") fonts.listeners.delete(listener);
        },
      };
      vi.stubGlobal("document", { fonts });
      return fonts;
    }

    function loadingDone(fonts: PageFonts, ...families: string[]): void {
      const event = new Event("loadingdone");
      Object.defineProperty(event, "fontfaces", {
        value: families.map((family) => ({ family })),
      });
      for (const listener of [...fonts.listeners]) listener(event);
    }

    async function makeText(fontFamily: string | string[]): Promise<{
      style: { updates: number };
    }> {
      const { Text } = await import("pixi.js");
      const Ctor = Text as unknown as new (style: {
        fontFamily: string | string[];
      }) => { style: { updates: number } };
      return new Ctor({ fontFamily });
    }

    afterEach(() => {
      vi.unstubAllGlobals();
      policy.steps.length = 0;
    });

    it("loads the listed faces before the application exists", async () => {
      const fonts = stubPageFonts();
      policy.steps.length = 0;
      const { context } = createInstallContext();
      await new RendererPlugin({
        ...defaultConfig,
        fonts: [{ family: "Inter" }, { family: "Lora", weight: 700 }],
      }).install(context);
      expect(fonts.requests).toEqual([
        'normal normal 16px "Inter"',
        'normal 700 16px "Lora"',
      ]);
      expect(policy.steps).toEqual([
        'font normal normal 16px "Inter"',
        'font normal 700 16px "Lora"',
        "application",
      ]);
    });

    it("installs after the time cap when a listed face never loads", async () => {
      stubPageFonts(() => new Promise(() => {}));
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.useFakeTimers();
      try {
        const { context } = createInstallContext();
        const plugin = new RendererPlugin({
          ...defaultConfig,
          fonts: [{ family: "Inter" }],
        });
        let installed = false;
        const install = plugin.install(context).then(() => {
          installed = true;
        });
        await vi.advanceTimersByTimeAsync(2999);
        expect(installed).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        await install;
        expect(installed).toBe(true);
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining("did not load within 3000 ms"),
        );
      } finally {
        vi.useRealTimers();
        warn.mockRestore();
      }
    });

    it("warns and installs when a listed face fails to load", async () => {
      stubPageFonts(() => Promise.reject(new Error("offline")));
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        fonts: [{ family: "Inter" }],
      });
      await expect(plugin.install(context)).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('"normal normal 16px "Inter"" failed to load'),
      );
      warn.mockRestore();
    });

    it("installs on a page without a font set", async () => {
      vi.stubGlobal("document", undefined);
      const { context } = createInstallContext();
      const plugin = new RendererPlugin({
        ...defaultConfig,
        fonts: [{ family: "Inter" }],
      });
      await expect(plugin.install(context)).resolves.toBeUndefined();
    });

    it("rejects a bad entry when the plugin is created", () => {
      expect(
        () =>
          new RendererPlugin({
            ...defaultConfig,
            fonts: [{ family: "" }],
          }),
      ).toThrow("RendererPlugin: fonts[0].family must be a non-empty");
    });

    it("redraws the texts that name a face when it loads", async () => {
      const fonts = stubPageFonts();
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      const inter = await makeText(["Inter", "sans-serif"]);
      const lora = await makeText("Lora");
      const stage = plugin.application.stage as unknown as {
        addChild(child: unknown): void;
      };
      stage.addChild(inter);
      stage.addChild(lora);

      const seen: (readonly string[])[] = [];
      context
        .resolve(EventBusKey)
        .on("fonts:loaded", ({ families }) => seen.push(families));

      loadingDone(fonts, `"Inter"`);

      expect(inter.style.updates).toBe(1);
      expect(lora.style.updates).toBe(0);
      expect(seen).toEqual([["inter"]]);
    });

    it("redraws a render target whose source holds such a text", async () => {
      const fonts = stubPageFonts();
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      const { Container } = await import("pixi.js");
      const source = new Container() as unknown as DisplayContainer;
      const label = await makeText("Inter");
      (source as unknown as { addChild(child: unknown): void }).addChild(label);
      const target = plugin.createRenderTarget(source, {
        width: 10,
        height: 10,
      });
      target.render();
      expect(target.needsRender).toBe(false);

      loadingDone(fonts, "Inter");

      expect(label.style.updates).toBe(1);
      expect(target.needsRender).toBe(true);
    });

    it("stops listening when destroyed", async () => {
      const fonts = stubPageFonts();
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      expect(fonts.listeners.size).toBe(1);
      plugin.onDestroy();
      expect(fonts.listeners.size).toBe(0);
    });
  });

  describe("createTexture", () => {
    async function installedPlugin(): Promise<RendererPlugin> {
      const { context } = createInstallContext();
      const plugin = new RendererPlugin(defaultConfig);
      await plugin.install(context);
      return plugin;
    }

    /** The texture the bake produced, with the sizes it was built at. */
    function baked(texture: unknown): {
      width: number;
      height: number;
      resolution: number;
    } {
      const resource = texture as {
        width: number;
        height: number;
        source: { resolution: number };
      };
      return {
        width: resource.width,
        height: resource.height,
        resolution: resource.source.resolution,
      };
    }

    /** The wrapper the bake drew, parented under nothing else. */
    function drawnWrapper(plugin: RendererPlugin): {
      children: Array<{ position: { x: number; y: number } }>;
    } {
      const renderer = plugin.application.renderer as unknown as {
        render: { mock: { calls: [{ container: unknown }][] } };
      };
      const [call] = renderer.render.mock.calls;
      return call![0].container as never;
    }

    it("bakes the region a size names, starting at the origin", async () => {
      const plugin = await installedPlugin();

      const texture = plugin.createTexture(
        (g) => {
          (
            g as unknown as {
              rect(x: number, y: number, w: number, h: number): void;
            }
          ).rect(0, 0, 40, 10);
        },
        { width: 128, height: 32 },
      );

      expect(baked(texture)).toEqual({ width: 128, height: 32, resolution: 1 });
      const origin = drawnWrapper(plugin).children[0]?.position;
      expect(origin?.x).toBeCloseTo(0);
      expect(origin?.y).toBeCloseTo(0);
    });

    it("bakes the drawn bounds without a size, however far from the origin the drawing starts", async () => {
      const plugin = await installedPlugin();

      const texture = plugin.createTexture((g) => {
        (
          g as unknown as {
            rect(x: number, y: number, w: number, h: number): void;
          }
        ).rect(10, 4, 20, 12);
      });

      expect(baked(texture)).toEqual({ width: 20, height: 12, resolution: 1 });
      expect(drawnWrapper(plugin).children[0]?.position).toMatchObject({
        x: -10,
        y: -4,
      });
    });

    it("bakes one texel for a drawing with no bounds", async () => {
      const plugin = await installedPlugin();

      const texture = plugin.createTexture(() => {});

      expect(baked(texture)).toEqual({ width: 1, height: 1, resolution: 1 });
    });

    it("draws the kept drawing again once the graphics context is replaced", async () => {
      const plugin = await installedPlugin();
      const pixi = plugin.application.renderer as unknown as {
        render: { mock: { calls: unknown[] } };
        runners: {
          contextChange: { emit(): void };
          prerender: { emit(options: { container: unknown }): void };
        };
      };
      plugin.createTexture((g) => {
        (
          g as unknown as {
            rect(x: number, y: number, w: number, h: number): void;
          }
        ).rect(0, 0, 8, 8);
      });
      expect(pixi.render.mock.calls).toHaveLength(1);

      pixi.runners.contextChange.emit();
      pixi.runners.prerender.emit({ container: plugin.application.stage });

      expect(pixi.render.mock.calls).toHaveLength(2);
    });

    it("frees the drawing when the game destroys the texture", async () => {
      const plugin = await installedPlugin();
      const pixi = plugin.application.renderer as unknown as {
        render: { mock: { calls: unknown[] } };
        runners: {
          contextChange: { emit(): void; items: unknown[] };
          prerender: {
            emit(options: { container: unknown }): void;
            items: unknown[];
          };
        };
      };
      const texture = plugin.createTexture((g) => {
        (
          g as unknown as {
            rect(x: number, y: number, w: number, h: number): void;
          }
        ).rect(0, 0, 8, 8);
      }) as unknown as { destroy(): void };
      const wrapper = drawnWrapper(plugin) as unknown as {
        destroy(options?: unknown): void;
      };
      const destroyWrapper = vi.spyOn(wrapper, "destroy");
      const destroyTexture = vi.spyOn(texture, "destroy");

      texture.destroy();

      // The game's call is the only texture destroy; the wrapper takes the
      // kept drawing with it.
      expect(destroyTexture).toHaveBeenCalledTimes(1);
      expect(destroyWrapper).toHaveBeenCalledTimes(1);
      expect(destroyWrapper).toHaveBeenCalledWith({ children: true });
      // The renderer's own listener stays; the baked buffer left both lists.
      expect(pixi.runners.contextChange.items).toHaveLength(1);
      expect(pixi.runners.prerender.items).toHaveLength(0);
      pixi.runners.contextChange.emit();
      pixi.runners.prerender.emit({ container: plugin.application.stage });
      expect(pixi.render.mock.calls).toHaveLength(1);
    });

    it("leaves its textures to the game after engine.destroy()", async () => {
      const engine = new Engine();
      const plugin = new RendererPlugin(defaultConfig);
      await engine.use(plugin).start();
      const baked = plugin.createTexture((g) => {
        (
          g as unknown as {
            rect(x: number, y: number, w: number, h: number): void;
          }
        ).rect(0, 0, 8, 8);
      }) as unknown as { destroy(): void; source: { destroyed: boolean } };
      const target = plugin.createRenderTarget(
        new mocks.MockContainer() as unknown as DisplayContainer,
        { width: 10, height: 10 },
      );
      const buffer = target.texture as unknown as {
        source: { destroyed: boolean };
      };

      engine.destroy();

      expect(baked.source.destroyed).toBe(false);
      expect(buffer.source.destroyed).toBe(false);
      expect(() => baked.destroy()).not.toThrow();
      expect(() => target.destroy()).not.toThrow();
      expect(baked.source.destroyed).toBe(true);
      expect(buffer.source.destroyed).toBe(true);
    });

    it("bakes denser by resolutionScale, at the same size in pixels", async () => {
      const plugin = await installedPlugin();

      const texture = plugin.createTexture(
        (g) => {
          (
            g as unknown as {
              rect(x: number, y: number, w: number, h: number): void;
            }
          ).rect(0, 0, 40, 10);
        },
        { width: 128, height: 32, resolutionScale: 2.5 },
      );

      expect(baked(texture)).toEqual({
        width: 128,
        height: 32,
        resolution: 2.5,
      });
    });

    it("takes resolutionScale without a size, baking the drawn bounds", async () => {
      const plugin = await installedPlugin();

      const texture = plugin.createTexture(
        (g) => {
          (
            g as unknown as {
              rect(x: number, y: number, w: number, h: number): void;
            }
          ).rect(10, 4, 20, 12);
        },
        { resolutionScale: 2 },
      );

      expect(baked(texture)).toEqual({ width: 20, height: 12, resolution: 2 });
      expect(drawnWrapper(plugin).children[0]?.position).toMatchObject({
        x: -10,
        y: -4,
      });
    });

    it("keeps resolutionScale when it draws again after a lost graphics context", async () => {
      const plugin = await installedPlugin();
      const pixi = plugin.application.renderer as unknown as {
        render: { mock: { calls: unknown[] } };
        runners: {
          contextChange: { emit(): void };
          prerender: { emit(options: { container: unknown }): void };
        };
      };
      const texture = plugin.createTexture(
        (g) => {
          (
            g as unknown as {
              rect(x: number, y: number, w: number, h: number): void;
            }
          ).rect(0, 0, 8, 8);
        },
        { width: 8, height: 8, resolutionScale: 2 },
      );

      pixi.runners.contextChange.emit();
      pixi.runners.prerender.emit({ container: plugin.application.stage });

      expect(pixi.render.mock.calls).toHaveLength(2);
      expect(baked(texture)).toEqual({ width: 8, height: 8, resolution: 2 });
    });

    it("throws on a resolutionScale that is not a positive number", async () => {
      const plugin = await installedPlugin();
      const pixi = plugin.application.renderer as unknown as {
        render: { mock: { calls: unknown[] } };
      };

      expect(() =>
        plugin.createTexture(() => {}, { resolutionScale: 0 }),
      ).toThrow(
        "RendererPlugin.createTexture: resolutionScale must be finite and > 0",
      );
      expect(() =>
        plugin.createTexture(() => {}, {
          width: 8,
          height: 8,
          resolutionScale: Infinity,
        }),
      ).toThrow(
        "RendererPlugin.createTexture: resolutionScale must be finite and > 0",
      );
      expect(pixi.render.mock.calls).toEqual([]);
    });

    it("throws when only one of width and height is given", async () => {
      const plugin = await installedPlugin();

      expect(() => plugin.createTexture(() => {}, { width: 128 })).toThrow(
        "RendererPlugin.createTexture: width and height must be given together.",
      );
      expect(() => plugin.createTexture(() => {}, { height: 32 })).toThrow(
        "RendererPlugin.createTexture: width and height must be given together.",
      );
    });

    it("frees the GPU texture when the game destroys the texture", async () => {
      const plugin = await installedPlugin();
      const texture = plugin.createTexture(() => {}) as unknown as {
        destroy(destroySource?: boolean): void;
        source: { destroyed: boolean; destroy(): void };
      };
      const source = texture.source;
      const destroySource = vi.fn(() => {
        source.destroyed = true;
      });
      source.destroy = destroySource;
      // Pixi's Texture.destroy() without `true` keeps its source.
      texture.destroy = function (this: typeof texture) {
        (this as unknown as { emit(event: string): void }).emit("destroy");
      };

      texture.destroy();

      expect(destroySource).toHaveBeenCalledTimes(1);
    });

    describe("on a scene's render tree", () => {
      class StageScene extends Scene {
        readonly name = "stage";
      }

      async function withScenes(): Promise<{
        plugin: RendererPlugin;
        scenes: SceneManager;
      }> {
        const { context } = createInstallContext();
        const scenes = new SceneManager();
        context.register(SceneManagerKey, scenes);
        scenes._setContext(context);
        const plugin = new RendererPlugin(defaultConfig);
        await plugin.install(context);
        return { plugin, scenes };
      }

      it("destroys the texture and its drawing when the scene exits", async () => {
        const { plugin, scenes } = await withScenes();
        const scene = new StageScene();
        await scenes.push(scene);
        const owned = scene
          .use(SceneRenderTreeKey)
          .createTexture(() => {}, { width: 8, height: 8 }) as unknown as {
          width: number;
          source: { destroyed: boolean };
        };
        const wrapper = drawnWrapper(plugin) as unknown as {
          destroy(options?: unknown): void;
        };
        const destroyWrapper = vi.spyOn(wrapper, "destroy");
        const unowned = plugin.createTexture(() => {}) as unknown as {
          source: { destroyed: boolean };
        };
        expect(owned.width).toBe(8);

        await scenes.pop();

        expect(owned.source.destroyed).toBe(true);
        expect(destroyWrapper).toHaveBeenCalledWith({ children: true });
        expect(unowned.source.destroyed).toBe(false);
      });

      it("keeps the texture while the scene is paused under another", async () => {
        const { scenes } = await withScenes();
        const scene = new StageScene();
        await scenes.push(scene);
        const owned = scene
          .use(SceneRenderTreeKey)
          .createTexture(() => {}) as unknown as {
          source: { destroyed: boolean };
        };

        await scenes.push(new StageScene());

        expect(owned.source.destroyed).toBe(false);
      });
    });

    it("throws naming the offending dimension", async () => {
      const plugin = await installedPlugin();
      const pixi = plugin.application.renderer as unknown as {
        render: { mock: { calls: unknown[] } };
      };

      expect(() =>
        plugin.createTexture(() => {}, { width: 0, height: 32 }),
      ).toThrow("RendererPlugin.createTexture: width must be finite and > 0");
      expect(() =>
        plugin.createTexture(() => {}, { width: 128, height: NaN }),
      ).toThrow("RendererPlugin.createTexture: height must be finite and > 0");
      expect(pixi.render.mock.calls).toEqual([]);
    });
  });
});
