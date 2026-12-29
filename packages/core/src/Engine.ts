import {
  EngineContext,
  EngineKey,
  EventBusKey,
  SceneManagerKey,
  LoggerKey,
  InspectorKey,
  QueryCacheKey,
  ErrorBoundaryKey,
  GameLoopKey,
  SystemSchedulerKey,
  ProcessSystemKey,
  AssetManagerKey,
  HostKey,
} from "./EngineContext.js";
import { AssetManager } from "./AssetManager.js";
import { Host } from "./Host.js";
import { EventBus } from "./EventBus.js";
import type { EngineEvents } from "./EventBus.js";
import { Logger } from "./Logger.js";
import type { LoggerConfig } from "./Logger.js";
import { QueryCache } from "./QueryCache.js";
import { ErrorBoundary } from "./ErrorBoundary.js";
import { GameLoop } from "./GameLoop.js";
import { SceneManager } from "./SceneManager.js";
import { SystemScheduler } from "./SystemScheduler.js";
import {
  ComponentUpdateSystem,
  ComponentFixedUpdateSystem,
} from "./ComponentUpdateSystem.js";
import { ProcessSystem, ProcessFixedUpdateSystem } from "./ProcessSystem.js";
import { Phase } from "./types.js";
import type { Plugin } from "./types.js";
import { SceneHookRegistry, SceneHookRegistryKey } from "./SceneHooks.js";
import type { SceneHooks } from "./SceneHooks.js";
import { RandomKey } from "./Random.js";
import {
  SceneRandomSource,
  SceneRandomSourceKey,
} from "./SceneRandomSource.js";
import { SceneTime, SceneTimeKey } from "./SceneTime.js";
import { devWarn } from "./internal/dev.js";

/**
 * Reads the engine's state once a frame has settled. Receives the settled
 * frame's number (`loop.frameCount`). See {@link Engine._observeFrameEnd}.
 */
export type FrameEndObserver = (frame: number) => void;

/** Engine configuration. */
export interface EngineConfig {
  /**
   * Publish `window.__yage__` for an out-of-page driver when `start()` runs:
   * `logger`, `ready`, and `inspector` once `DebugPlugin` or
   * `InspectorPlugin` has installed one.
   */
  debug?: boolean;
  /** Fixed timestep in seconds (default: 1/60). */
  fixedTimestep?: number;
  /** Max fixed steps per frame to prevent spiral of death (default: 5). */
  maxFixedStepsPerFrame?: number;
  /** Logger configuration. */
  logger?: LoggerConfig;
}

/**
 * The top-level entry point. Owns the plugin registry, game loop,
 * scene manager, and DI container.
 */
export class Engine {
  /** The dependency injection container. */
  readonly context: EngineContext;
  /** The scene manager. */
  readonly scenes: SceneManager;
  /** The event bus. */
  readonly events: EventBus<EngineEvents>;
  /** The game loop. */
  readonly loop: GameLoop;
  /** The logger. */
  readonly logger: Logger;
  /** Creates each scene's `RandomKey` RNG and owns the seed it starts from. */
  readonly sceneRandom: SceneRandomSource;
  /**
   * Which application runs the game, and whether it is active, visible and
   * focused. Host adapters attach here.
   */
  readonly host: Host;

  private readonly scheduler: SystemScheduler;
  private readonly errorBoundary: ErrorBoundary;
  private readonly queryCache: QueryCache;
  private readonly sceneHooks: SceneHookRegistry;
  /** The asset manager. */
  readonly assets: AssetManager;

  private readonly plugins: Map<string, Plugin> = new Map();
  private readonly frameEndObservers: FrameEndObserver[] = [];
  /**
   * Plugins whose `install()` was called, in install order. A plugin is
   * pushed before its install is awaited, so a `destroy()` after a failed or
   * abandoned `start()` still releases what that plugin allocated.
   */
  private readonly installed: Plugin[] = [];
  /**
   * Where the instance is in its one and only lifecycle. `"failed"` and
   * `"destroyed"` are both terminal: plugins that installed before the engine
   * stopped hold services the container will not accept a second time, so no
   * later `start()` can produce a working engine from either state.
   */
  private lifecycle: "idle" | "running" | "failed" | "destroyed" = "idle";
  /** Counts loop frames for `startSceneFrames`; never reset. */
  private sceneFrame = 0;
  /** Raw dt of the frame in progress, in seconds. */
  private frameDt = 0;
  private readonly debug: boolean;
  private debugApi?: object;

  /**
   * Settles when {@link start} finishes, and is what an out-of-page driver
   * awaits through `globalThis.__yage__.ready`. A boot failure rejects it, so
   * a driver that only polled for the global would otherwise wait for a start
   * that already gave up.
   */
  private readonly readyPromise: Promise<void>;
  private markReady!: () => void;
  private failReady!: (error: unknown) => void;

  /**
   * Read through a getter rather than comparing the field directly. `start()`
   * assigns `"running"` before it awaits, and the compiler keeps that narrowing
   * across the await, so an inline comparison against `"destroyed"` reads as
   * impossible — while `destroy()` can in fact land during the await.
   */
  private get isDestroyed(): boolean {
    return this.lifecycle === "destroyed";
  }

  constructor(config?: EngineConfig) {
    this.debug = config?.debug ?? false;

    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.markReady = resolve;
      this.failReady = reject;
    });
    // A host that never awaits `ready` still gets a handled rejection, so a
    // boot failure is reported once through start()'s throw rather than twice.
    void this.readyPromise.catch(() => undefined);

    // Create core services
    this.context = new EngineContext();
    this.events = new EventBus<EngineEvents>();
    this.logger = new Logger(config?.logger);
    this.queryCache = new QueryCache();
    this.loop = new GameLoop(config);
    this.errorBoundary = new ErrorBoundary(this.logger);
    this.scenes = new SceneManager();
    this.scheduler = new SystemScheduler();
    this.sceneRandom = new SceneRandomSource(this.scenes);
    this.assets = new AssetManager();
    this.sceneHooks = new SceneHookRegistry();
    this.host = new Host();

    // EventBus and SceneHookRegistry are constructed directly rather than
    // resolved through EngineContext, so they can't reach the boundary the
    // way a Component/System does — wire it once here.
    this.events._setErrorBoundary(this.errorBoundary);
    this.sceneHooks._setErrorBoundary(this.errorBoundary);
    this.host._connect({
      events: this.events,
      syncScenes: () => this.scenes._syncHostPause(),
    });

    // Wire up the scheduler with error boundary
    this.scheduler.setErrorBoundary(this.errorBoundary);

    // Register all well-known services
    this.context.register(EngineKey, this);
    this.context.register(EventBusKey, this.events);
    this.context.register(SceneManagerKey, this.scenes);
    this.context.register(LoggerKey, this.logger);
    this.context.register(QueryCacheKey, this.queryCache);
    this.context.register(ErrorBoundaryKey, this.errorBoundary);
    this.context.register(GameLoopKey, this.loop);
    this.context.register(SceneRandomSourceKey, this.sceneRandom);
    this.context.register(SystemSchedulerKey, this.scheduler);
    this.context.register(AssetManagerKey, this.assets);
    this.context.register(SceneHookRegistryKey, this.sceneHooks);
    this.context.register(HostKey, this.host);

    this.sceneHooks.register({
      beforeEnter: (scene) => {
        scene.registerScoped(RandomKey, this.sceneRandom.createSceneRandom());
        scene.registerScoped(SceneTimeKey, new SceneTime(scene));
      },
      afterExit: (scene) => {
        // Entities are already destroyed at this point, so entity-owned
        // teardown (component onDestroy) has released its own requests;
        // this catches the rest.
        scene.tryResolveScoped(SceneTimeKey)?._releaseAll();
      },
    });

    // Wire scene manager with context
    this.scenes._setContext(this.context);

    // Register built-in ComponentUpdateSystem (bridge between OOP and ECS)
    this.registerBuiltInSystems();

    // Wire game loop callbacks
    this.loop.setCallbacks({
      earlyUpdate: (dt) => {
        this.logger.setFrame(this.loop.frameCount);
        this.sceneFrame += 1;
        this.frameDt = dt;
        // Start each active scene's frame of SceneTime before any transition
        // or system code runs: requests and releases made since the last
        // frame apply here, timers age on raw frame time, and the scales then
        // hold until the next frame.
        this.startSceneFrames();
        this.scenes._tickTransition(dt);
        this.runPhase(Phase.EarlyUpdate, dt);
      },
      fixedUpdate: (dt) => {
        this.startSceneFrames();
        // Accrue fixed-timestep scene time before the phase runs, so a system
        // reading it inside a step counts that step.
        for (const scene of this.scenes.activeScenes) {
          scene.tryResolveScoped(SceneTimeKey)?._tickFixed(dt);
        }
        this.scheduler.run(Phase.FixedUpdate, dt);
      },
      update: (dt) => this.runPhase(Phase.Update, dt),
      lateUpdate: (dt) => this.runPhase(Phase.LateUpdate, dt),
      render: (dt) => this.runPhase(Phase.Render, dt),
      endOfFrame: (dt) => {
        this.runPhase(Phase.EndOfFrame, dt);
        this.scenes._flushDestroyQueues();
        this.notifyFrameEnd();
      },
    });
  }

  /**
   * Start this frame of `SceneTime` for every active scene that has not
   * started it yet. Runs at the start of the frame and again before each
   * phase, so a scene that became active during the frame (an overlay's pop
   * transition ended, `paused` was cleared, the host became active) has its
   * requests applied and its clock advanced before its first update. A scene
   * starts a frame once: `SceneTime._startFrame` ignores a repeat.
   */
  private startSceneFrames(): void {
    for (const scene of this.scenes.activeScenes) {
      scene
        .tryResolveScoped(SceneTimeKey)
        ?._startFrame(this.sceneFrame, this.frameDt);
    }
  }

  private runPhase(phase: Phase, dt: number): void {
    this.startSceneFrames();
    this.scheduler.run(phase, dt);
  }

  /**
   * Register scene lifecycle hooks. The returned function unregisters the
   * hooks. Infrastructure plugins (renderer, physics, debug) register hooks
   * in their `install` or `onStart` to set up and tear down per-scene state.
   */
  registerSceneHooks(hooks: SceneHooks): () => void {
    return this.sceneHooks.register(hooks);
  }

  /**
   * Register an observer that runs once at the very end of every frame, after
   * `EndOfFrame` systems have run and destroyed entities have been removed.
   * Nothing else runs between the observers and the start of the next frame.
   *
   * **Read-only.** An observer reads engine state; it must not change it. Do
   * not spawn or destroy entities, add or remove components, emit events, or
   * push, pop or replace scenes from one. A change made here lands after this
   * frame's cleanup: an entity destroyed here stays in its scene until the
   * next frame's flush, an event emitted here is stamped with a frame whose
   * waits have already been settled, and observers registered earlier never
   * see it. Per-frame work that changes state belongs in a `System` or a
   * component.
   *
   * Observers run in registration order and receive the settled frame's
   * number (`loop.frameCount`). Each call goes through
   * `ErrorBoundary.wrapCallback`: a throw is recorded and rethrown, which
   * stops the loop like any other error that escapes a frame.
   *
   * @returns A function that removes the observer. Calling it twice is
   * harmless.
   * @internal The Inspector's installer uses this to expire
   * `events.waitFor` deadlines.
   */
  _observeFrameEnd(observer: FrameEndObserver): () => void {
    // Wrapped so the same function registered twice is two registrations,
    // each removed by its own disposer.
    const entry: FrameEndObserver = (frame) => observer(frame);
    this.frameEndObservers.push(entry);
    return () => {
      const index = this.frameEndObservers.indexOf(entry);
      if (index !== -1) this.frameEndObservers.splice(index, 1);
    };
  }

  private notifyFrameEnd(): void {
    if (this.frameEndObservers.length === 0) return;
    const frame = this.loop.frameCount;
    // A copy, so an observer removed mid-pass still finishes this pass the
    // way the list stood when the frame ended.
    for (const observer of [...this.frameEndObservers]) {
      this.errorBoundary.wrapCallback(() => observer(frame), {
        kind: "Frame-end observer",
      });
    }
  }

  /** Register a plugin. Must be called before start(). */
  use(plugin: Plugin): this {
    if (this.lifecycle === "destroyed") {
      throw new Error("Cannot register plugins on a destroyed engine.");
    }
    if (this.lifecycle === "failed") {
      throw new Error(
        "Cannot register plugins after start() failed on this instance. Call " +
          "destroy() to release what did install, then construct a new Engine.",
      );
    }
    if (this.lifecycle !== "idle") {
      throw new Error("Cannot register plugins after engine has started.");
    }
    if (this.plugins.has(plugin.name)) {
      throw new Error(`Plugin "${plugin.name}" is already registered.`);
    }
    this.plugins.set(plugin.name, plugin);
    return this;
  }

  /**
   * Start the engine. Installs plugins in topological order, starts the game
   * loop. Calling it again while running is a no-op.
   *
   * An engine instance is single-use, so `start()` throws once the instance
   * has reached a terminal state — `destroy()` has run, or an earlier
   * `start()` rejected. Plugin `install()` registers services into a container
   * that rejects duplicate keys, and `onDestroy()` releases resources the
   * plugin cannot rebuild, so a second pass over the same instance cannot
   * produce a working engine.
   *
   * `destroy()` called while startup is still awaiting a plugin abandons the
   * rest of the sequence: the loop never starts and no further hook runs.
   */
  async start(): Promise<void> {
    if (this.lifecycle === "destroyed") {
      throw new Error(
        "Engine.start() cannot be called after destroy() — an engine instance is " +
          "single-use. Construct a new Engine to run again. To restart gameplay " +
          "without tearing the engine down, reset the scene stack instead " +
          "(scenes.replace(new GameScene()) or scenes.popAll() then scenes.push()).",
      );
    }
    if (this.lifecycle === "failed") {
      throw new Error(
        "Engine.start() already failed on this instance and cannot be retried — " +
          "plugins installed before the failure hold services that cannot be " +
          "registered twice. Call destroy() to release them, then construct a " +
          "new Engine.",
      );
    }
    if (this.lifecycle === "running") return;
    this.lifecycle = "running";

    try {
      // Published before any startup work so a driver finds the surface even
      // when boot fails partway; `ready` is what says whether it got there.
      // `inspector` reads the container, so it appears once a plugin installs
      // one and disappears when that plugin is destroyed.
      if (this.debug && typeof globalThis !== "undefined") {
        const context = this.context;
        this.debugApi = {
          get inspector() {
            return context.tryResolve(InspectorKey);
          },
          logger: this.logger,
          ready: this.readyPromise,
        };
        (globalThis as Record<string, unknown>)["__yage__"] = this.debugApi;
      }

      const sorted = this.topologicalSort();

      // Install each plugin
      for (const plugin of sorted) {
        this.installed.push(plugin);
        await plugin.install?.(this.context);
        // A host can tear the engine down mid-startup (hot reload, a component
        // unmounting). Teardown has already run by the time this resumes, so
        // abandon the sequence rather than installing plugins nothing would
        // release and starting a loop over torn-down state.
        if (this.isDestroyed) return;
      }

      // Register systems from each plugin
      for (const plugin of sorted) {
        plugin.registerSystems?.(this.scheduler);
      }

      // Initialize systems; systems added after this point register in add()
      this.scheduler._start(this.context);

      // Covers a synchronous destroy() from registerSystems or onRegister,
      // which reaches here without an await to be caught by.
      if (this.isDestroyed) return;

      // Start the game loop
      this.loop.start();

      // Notify plugins. Awaited so users can reliably call scenes.push()
      // right after `await engine.start()` without racing plugin init
      // (e.g. DebugPlugin mounts a detached debug scene in onStart).
      for (const plugin of sorted) {
        await plugin.onStart?.();
        if (this.isDestroyed) return;
      }

      // Emit engine started event
      this.events.emit("engine:started", undefined);

      if (this.debug && !this.context.has(InspectorKey)) {
        devWarn(
          "Engine: debug: true published window.__yage__ without an inspector. " +
            "Install DebugPlugin (@yagejs/debug) or InspectorPlugin " +
            "(@yagejs/core) to drive the game through window.__yage__.inspector.",
        );
      }

      // Everything a driver needs is up: plugins installed, loop running,
      // onStart hooks done. Scene mounting is the host's next call, not this
      // one, so a driver waiting for a scene polls the scene stack after this.
      this.markReady();
    } catch (err: unknown) {
      // Startup left plugins partly installed, holding services the container
      // will not accept again. Mark the instance terminal so a retry says so
      // instead of returning as though the engine were running.
      if (this.lifecycle === "running") this.lifecycle = "failed";
      this.failReady(err);
      throw err;
    }
  }

  /**
   * Stop the engine. Destroys all scenes, plugins, and the game loop. One-way:
   * the instance cannot be started again. Repeat calls are a no-op, so a host
   * that tears down defensively (hot reload, component unmount) can call it
   * without tracking whether it already did.
   *
   * Scene teardown, system unregistration and plugin `onDestroy` are
   * independent stages: a throw in one still lets the others run, so a failing
   * scene `onExit` cannot leave a plugin holding its GPU context. The first
   * error is rethrown once teardown has finished, and the rest are reported
   * through {@link Logger}.
   *
   * `onDestroy` runs for every plugin whose `install()` was called, in
   * reverse install order (dependents first). A plugin `start()` never
   * reached — because `destroy()` was called while an earlier install was
   * awaiting — has nothing to release and is skipped.
   *
   * Called from inside a frame, `destroy()` stops the loop at the running
   * phase's boundary: the systems of that phase finish, and the phases after
   * it are skipped (see {@link GameLoop.stop}).
   */
  destroy(): void {
    if (this.lifecycle === "destroyed") return;
    // Set before teardown runs: a plugin onDestroy or scene onExit that calls
    // destroy() again re-enters here, and must not tear everything down twice.
    this.lifecycle = "destroyed";

    const errors: unknown[] = [];
    const step = (work: () => void): void => {
      try {
        work();
      } catch (err: unknown) {
        errors.push(err);
      }
    };

    // Emit stop event
    step(() => this.events.emit("engine:stopped", undefined));

    // Stop the loop
    step(() => this.loop.stop());

    // Tear down scenes synchronously; also short-circuits any queued async work.
    step(() => this.scenes._destroy());

    // Unregister all systems (reverse order for clean teardown)
    step(() => this.scheduler._destroy());

    // Stop reading the page and detach the host adapter before the adapter's
    // own onDestroy runs, so a late native event reaches nothing.
    step(() => this.host._dispose());

    // Destroy installed plugins in reverse install order (dependents first)
    for (let i = this.installed.length - 1; i >= 0; i--) {
      const plugin = this.installed[i];
      if (plugin) step(() => plugin.onDestroy?.());
    }

    // A teardown mid-startup abandons the rest of start(), so nothing else
    // would ever settle `ready` and a driver awaiting it would hang. Already
    // settled after a completed start, where a promise ignores this.
    this.failReady(new Error("Engine.destroy() ran before start() finished."));

    // A newer engine may have taken over the debug API.
    if (
      this.debugApi &&
      (globalThis as Record<string, unknown>)["__yage__"] === this.debugApi
    ) {
      delete (globalThis as Record<string, unknown>)["__yage__"];
    }

    step(() => this.events.clear());

    if (errors.length === 0) return;
    for (const err of errors.slice(1)) {
      this.logger.error(
        "Engine",
        `Teardown error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    throw errors[0];
  }

  private registerBuiltInSystems(): void {
    const fixedUpdate = new ComponentFixedUpdateSystem();
    const update = new ComponentUpdateSystem();
    const processSystem = new ProcessSystem();
    this.scheduler.add(fixedUpdate);
    this.scheduler.add(update);
    this.scheduler.add(processSystem);
    this.scheduler.add(new ProcessFixedUpdateSystem(processSystem));
    this.context.register(ProcessSystemKey, processSystem);
  }

  /**
   * Topological sort of plugins using Kahn's algorithm.
   * Errors on missing dependencies, circular dependencies, and duplicates.
   */
  private topologicalSort(): Plugin[] {
    const plugins = [...this.plugins.values()];
    const nameMap = new Map<string, Plugin>();
    const inDegree = new Map<string, number>();
    const edges = new Map<string, string[]>(); // dep → dependents

    for (const p of plugins) {
      nameMap.set(p.name, p);
      inDegree.set(p.name, 0);
      edges.set(p.name, []);
    }

    for (const p of plugins) {
      for (const dep of p.dependencies ?? []) {
        if (!nameMap.has(dep)) {
          throw new Error(
            `Plugin "${p.name}" depends on "${dep}", which is not registered.`,
          );
        }
        const depEdges = edges.get(dep);
        if (depEdges) depEdges.push(p.name);
        inDegree.set(p.name, (inDegree.get(p.name) ?? 0) + 1);
      }
    }

    // Queue: all nodes with in-degree 0
    const queue: string[] = [];
    for (const [name, degree] of inDegree) {
      if (degree === 0) queue.push(name);
    }

    const result: Plugin[] = [];
    while (queue.length > 0) {
      const name = queue.shift();
      if (name === undefined) break;
      const plugin = nameMap.get(name);
      if (!plugin) continue;
      result.push(plugin);
      for (const dependent of edges.get(name) ?? []) {
        const newDegree = (inDegree.get(dependent) ?? 0) - 1;
        inDegree.set(dependent, newDegree);
        if (newDegree === 0) queue.push(dependent);
      }
    }

    if (result.length !== plugins.length) {
      throw new Error("Circular dependency detected among plugins.");
    }

    return result;
  }
}
