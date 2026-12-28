import type { Scene } from "./Scene.js";
import type { EngineContext } from "./EngineContext.js";
import type { EventBus, EngineEvents } from "./EventBus.js";
import type { AssetManager } from "./AssetManager.js";
import {
  EventBusKey,
  AssetManagerKey,
  LoggerKey,
  ErrorBoundaryKey,
  HostKey,
} from "./EngineContext.js";
import type { Host } from "./Host.js";
import type { SceneHookRegistry, ScenePreparation } from "./SceneHooks.js";
import { SceneHookRegistryKey } from "./SceneHooks.js";
import type { Logger } from "./Logger.js";
import type { ErrorBoundary } from "./ErrorBoundary.js";
import { devWarn } from "./internal/dev.js";
import {
  resolveTransition,
  type SceneTransition,
  type SceneTransitionContext,
  type SceneTransitionKind,
  type SceneTransitionOptions,
} from "./SceneTransition.js";

interface TransitionRun {
  kind: SceneTransitionKind;
  transition: SceneTransition;
  elapsed: number;
  fromScene: Scene | undefined;
  toScene: Scene | undefined;
  resolve: () => void;
  /**
   * Mutates the stack to its post-transition shape (pop/replace teardown).
   * Run synchronously inside `_cleanupRun` between `end()` and the
   * `scene:transition:ended` event, so any listener reacting to that event
   * (e.g. the renderer's visibility recompute) sees the settled stack rather
   * than the stale pre-teardown one. See {@link pop} / {@link replace}.
   */
  finalize: (() => void) | undefined;
}

/** A scene's `preload` manifest load started by {@link SceneManager.preload}. */
interface PreloadRun {
  generation: number | undefined;
  run: Promise<void>;
  /** Every caller's `onProgress`; the one load reports to all of them. */
  listeners: Array<(ratio: number) => void>;
  /** Last ratio reported, so a caller joining mid-load starts from it. */
  ratio: number;
  /** A throwing listener ends any entry that claimed this prefetch. */
  progressFailed: boolean;
}

/** Stack-based scene manager with push/pop/replace semantics. */
export class SceneManager {
  private stack: Scene[] = [];
  private _context!: EngineContext;
  private bus: EventBus<EngineEvents> | undefined;
  private assetManager: AssetManager | undefined;
  private hookRegistry: SceneHookRegistry | undefined;
  private logger: Logger | undefined;
  private errorBoundary: ErrorBoundary | undefined;
  private _currentRun: TransitionRun | undefined;
  private _pendingChain: Promise<void> = Promise.resolve();
  private _mutationDepth = 0;
  private _destroyed = false;
  private readonly _preparing = new Map<Scene, ScenePreparation>();

  /**
   * Per scene, the manifest load that {@link preload} started and no push has
   * claimed yet. Presence is the mark: a later `preload` joins the entry
   * instead of taking a second reference set, and `_preloadScene` deletes it
   * to take over its references instead of loading again. A load that
   * rejects removes itself — it counted nothing, so there is nothing to claim.
   */
  private readonly _preloads = new WeakMap<Scene, PreloadRun>();

  private host: Host | undefined;
  private _autoPause = false;
  private _hostPaused = false;

  /**
   * Scenes whose hooks last reported them paused: `onPause` ran and no
   * `onResume` since. Every change of a scene's effective pause is compared
   * against this record, whatever caused the change, so each change fires
   * one hook. A scene leaves the record when it leaves the stack.
   */
  private readonly _pauseReported = new WeakSet<Scene>();

  /**
   * Pause every scene on the stack while the host is inactive — the app is in
   * the background, the page is hidden, or the window is unfocused — and
   * resume them when it is active again. Default: `false`.
   *
   * The pause is the manager's, not the scene's: `scene.paused` keeps whatever
   * the game wrote, so a manual pause made while the game was in the
   * background is still in force after the return.
   */
  get autoPause(): boolean {
    return this._autoPause;
  }

  set autoPause(value: boolean) {
    if (this._autoPause === value) return;
    this._autoPause = value;
    this._syncHostPause();
  }

  /** Whether `autoPause` holds the stack paused. @internal */
  get _pausedByHost(): boolean {
    return this._hostPaused;
  }

  /**
   * Set the engine context.
   * @internal
   */
  _setContext(context: EngineContext): void {
    this._context = context;
    this.bus = context.tryResolve(EventBusKey) as
      | EventBus<EngineEvents>
      | undefined;
    this.assetManager = context.tryResolve(AssetManagerKey);
    this.hookRegistry = context.tryResolve(SceneHookRegistryKey);
    this.logger = context.tryResolve(LoggerKey);
    this.errorBoundary = context.tryResolve(ErrorBoundaryKey);
    this.host = context.tryResolve(HostKey);
  }

  /**
   * Match the host pause to `Host.active` and `autoPause`, firing
   * `onPause` or `onResume` for the scenes whose effective pause flips.
   * @internal
   */
  _syncHostPause(): void {
    const next =
      !this._destroyed &&
      this._autoPause &&
      this.host !== undefined &&
      !this.host.active;
    if (next === this._hostPaused) return;
    this._hostPaused = next;
    this._withMutationSync(() => this._reportPauseChanges());
  }

  /**
   * Fire `onPause` or `onResume` when `scene`'s effective pause differs from
   * the state its hooks last reported. The new state is recorded before the
   * hook runs, so a `paused` write the hook makes is compared against it. A
   * scene that is not on the stack fires nothing.
   * @internal
   */
  _reportPause(scene: Scene): void {
    if (!this.stack.includes(scene)) return;
    const paused = scene.isPaused;
    if (paused === this._pauseReported.has(scene)) return;
    if (paused) {
      this._pauseReported.add(scene);
      this._invokeLifecycle(scene, "onPause", () => scene.onPause?.());
    } else {
      this._pauseReported.delete(scene);
      this._invokeLifecycle(scene, "onResume", () => scene.onResume?.());
    }
  }

  /** The topmost (active) scene. */
  get active(): Scene | undefined {
    return this.stack[this.stack.length - 1];
  }

  /** All scenes in the stack, bottom to top. */
  get all(): readonly Scene[] {
    return this.stack;
  }

  /** All non-paused scenes in the stack, bottom to top. */
  get activeScenes(): readonly Scene[] {
    return this.stack.filter((scene) => !scene.isPaused);
  }

  /** Whether a scene transition is currently running. */
  get isTransitioning(): boolean {
    return this._currentRun !== undefined;
  }

  /**
   * Push a scene onto the stack. Scenes below may receive onPause().
   * If the scene declares a `preload` array, assets are loaded before onEnter().
   *
   * Safe to call reentrantly from a lifecycle hook (e.g. `onEnter`): the call
   * is queued on the internal pending chain and runs after the current
   * mutation finishes. The returned promise resolves once that deferred run
   * completes.
   */
  async push(scene: Scene, opts?: SceneTransitionOptions): Promise<void> {
    this._warnIfMutating("push");
    await this._enqueue("push", async () => {
      const fromScene = this.active;
      await this._enterScene(scene, "push");
      if (this._destroyed) return;

      const transition = resolveTransition(opts?.transition, scene);
      if (!transition) return;

      await this._runTransition("push", transition, fromScene, scene);
    });
  }

  /** Pop the top scene. Scenes below may receive onResume().
   *
   * Safe to call reentrantly — see {@link push}. */
  async pop(opts?: SceneTransitionOptions): Promise<Scene | undefined> {
    this._warnIfMutating("pop");
    return this._enqueue("pop", async () => {
      if (this.stack.length === 0) return undefined;

      const fromScene = this.active;
      const destination =
        this.stack.length > 1 ? this.stack[this.stack.length - 2] : undefined;
      const transition = resolveTransition(opts?.transition, destination);

      if (!transition) return this._popScene();

      // Tear the outgoing scene down inside the transition's finalize step so
      // the post-pop stack is in place before `scene:transition:ended` fires.
      // Doing it on the awaited continuation instead would settle the stack a
      // microtask too late — after the frame that emitted `ended` already
      // rendered — flashing the outgoing scene for one frame (#102).
      let removed: Scene | undefined;
      await this._runTransition(
        "pop",
        transition,
        fromScene,
        destination,
        () => {
          removed = this._popScene();
        },
      );
      return removed;
    });
  }

  /**
   * Replace the top scene. Without a transition the old scene exits first,
   * then the new scene enters. With a transition the new scene is pushed
   * first, both scenes coexist for the transition duration, then the old
   * scene is removed at the end.
   *
   * Safe to call reentrantly from a lifecycle hook (e.g. `onEnter`): the call
   * is queued on the internal pending chain and runs after the current
   * mutation finishes. The returned promise resolves once that deferred run
   * completes.
   */
  async replace(scene: Scene, opts?: SceneTransitionOptions): Promise<void> {
    this._warnIfMutating("replace");
    await this._enqueue("replace", async () => {
      const transition = resolveTransition(opts?.transition, scene);

      if (!transition) {
        await this._enterScene(scene, "replace");
        return;
      }

      const old = this.active;
      await this._enterScene(scene, "transition");
      // Remove the old scene and announce the replace inside finalize so the
      // settled stack is visible to `scene:transition:ended` listeners — same
      // one-frame-flash avoidance as pop (#102). Note this deliberately emits
      // `scene:replaced` BEFORE `scene:transition:ended` (the pre-#102 order
      // was the reverse): the stack mutation now precedes the end signal, so
      // `isTransitioning` is still true when `scene:replaced` fires.
      await this._runTransition("replace", transition, old, scene, () => {
        if (old) {
          this._removeScene(old);
        }
        this.bus?.emit("scene:replaced", {
          oldScene: old ?? scene,
          newScene: scene,
        });
      });
    });
  }

  /**
   * Pop every scene on the stack, top to bottom. Each receives onExit().
   * Queued like push/pop/replace — runs after any in-flight transition.
   * Use for "restart from menu"-style flows. Does not run transitions.
   *
   * Safe to call reentrantly — see {@link push}.
   */
  async popAll(): Promise<void> {
    this._warnIfMutating("popAll");
    await this._enqueue("popAll", async () => {
      this._withMutationSync(() => {
        while (this.stack.length > 0) {
          const scene = this.stack.pop();
          if (!scene) break;
          this._teardownScene(scene);
          this.bus?.emit("scene:popped", { scene });
        }
      });
    });
  }

  /**
   * Load a scene's `preload` manifest now, so pushing or replacing to it later
   * enters immediately instead of loading again. The handles are counted once:
   * the push consumes this load rather than acquiring its own references, and
   * `LoadingScene` uses it for exactly that.
   *
   * ```ts
   * await engine.scenes.preload(level2, (ratio) => bar.update({ value: ratio }));
   * await engine.scenes.replace(level2);
   * ```
   *
   * `onProgress` runs alongside the scene's own `onProgress` hook, both
   * reporting 0 → 1. A call that joins one already running for the same
   * scene receives the ratio reached so far, then every later one.
   *
   * A scene preloaded and never pushed keeps its references until
   * `assets.clear()` — nothing later releases them on its behalf. Entering a
   * scene claims the set waiting for it, so a `preload` of that same scene
   * from then on loads a set of its own rather than joining one the entry now
   * owns: the entering scene's exit must not free a prefetch someone else is
   * still holding.
   */
  async preload(
    scene: Scene,
    onProgress?: (ratio: number) => void,
  ): Promise<void> {
    scene._setContext(this._context, "preload");
    const callerInfo = {
      kind: "SceneManager.preload onProgress callback",
      scene: scene.name,
    };
    // An earlier call's references, running or resolved, are still unclaimed
    // and cover this one; loading again would leave a set nothing releases.
    const joined = this._prefetchFor(scene);
    if (joined) {
      if (onProgress) {
        this._invokeCallback(() => onProgress(joined.ratio), callerInfo);
        joined.listeners.push(onProgress);
      }
      return joined.run;
    }
    const entry: PreloadRun = {
      generation: this.assetManager?._generation,
      run: Promise.resolve(),
      listeners: onProgress ? [onProgress] : [],
      ratio: 0,
      progressFailed: false,
    };
    entry.run = this._loadSceneAssets(scene, entry, (ratio) => {
      entry.ratio = ratio;
      for (const listener of entry.listeners) {
        this._invokeCallback(() => listener(ratio), callerInfo);
      }
    }).then(
      () => {
        // A manifest with nothing to load reports no ratio at all; a caller
        // joining after that still learns the load is complete.
        entry.ratio = 1;
      },
      (err: unknown) => {
        if (this._preloads.get(scene) === entry) this._preloads.delete(scene);
        throw err;
      },
    );
    this._preloads.set(scene, entry);
    await entry.run;
  }

  /**
   * Run the full scene-enter lifecycle (beforeEnter hooks, preload, onEnter)
   * for a scene that is NOT placed on the stack. Used by infrastructure
   * plugins like DebugPlugin that render a scene off-stack.
   * @internal
   */
  _mountDetached(scene: Scene): Promise<void> {
    return this._enterScene(scene, "detached");
  }

  /**
   * Run the scene-exit lifecycle (onExit, entity destruction, afterExit
   * hooks, scoped-service clear) for a detached scene.
   * @internal
   */
  _unmountDetached(scene: Scene): void {
    this._withMutationSync(() => {
      this._teardownScene(scene);
    });
  }

  /**
   * Mark the manager destroyed and synchronously tear down every scene.
   * Called by Engine.destroy(). Any queued async work short-circuits on
   * resume; in-flight transitions' pending promises are resolved via
   * _cleanupRun so they don't leak.
   *
   * One-way: the destroyed state is never cleared, matching the engine's
   * single-use lifecycle. Later push/pop/replace/popAll calls are ignored.
   * @internal
   */
  _destroy(): void {
    this._destroyed = true;
    // Release scopes before plugins unregister their hooks. A hook still
    // running can register a service when it resumes, so let it settle first.
    for (const [scene, preparation] of this._preparing) {
      preparation.cancelled = true;
      if (!preparation.awaitingHooks) this._discardPreparation(scene);
    }
    if (this._currentRun) {
      this._cleanupRun(this._currentRun);
    }
    this._pendingChain = Promise.resolve();
    this._hostPaused = false;

    this._withMutationSync(() => {
      while (this.stack.length > 0) {
        const scene = this.stack.pop();
        if (!scene) break;
        this._teardownScene(scene);
        this.bus?.emit("scene:popped", { scene });
      }
    });
  }

  /**
   * Flush destroy queues for all active scenes.
   * Called by the engine during endOfFrame.
   * @internal
   */
  _flushDestroyQueues(): void {
    for (const scene of this.stack) {
      scene._flushDestroyQueue();
    }
  }

  /**
   * Advance the active transition by `dt` seconds. Called by Engine's
   * earlyUpdate callback with raw (unscaled) wall-clock dt.
   * @internal
   */
  _tickTransition(dt: number): void {
    const run = this._currentRun;
    if (!run) return;

    const remaining = run.transition.duration - run.elapsed;
    const consume = Math.min(dt, remaining);
    run.elapsed += consume;
    this._safeTick(run, consume);

    if (run.elapsed >= run.transition.duration) {
      this._cleanupRun(run);
    }
  }

  // ---- Private helpers ----

  private _enqueue<T>(
    method: string,
    work: () => Promise<T>,
  ): Promise<T | undefined> {
    if (this._destroyed) {
      // Fresh call on a destroyed manager: a caller bug, since the engine can
      // never be started again. Work that was already queued short-circuits
      // silently on the check below instead, where losing a call to a teardown
      // that landed mid-flight is expected.
      devWarn(
        `SceneManager.${method}() ignored: the engine has been destroyed. ` +
          "Scene changes have no effect after Engine.destroy().",
      );
      return Promise.resolve(undefined);
    }
    const next = this._pendingChain.then(async () => {
      if (this._destroyed) return undefined;
      return work();
    });

    this._pendingChain = next.then(
      () => undefined,
      () => undefined,
    );

    return next;
  }

  private _enterScene(
    scene: Scene,
    mode: "push" | "replace" | "transition" | "detached",
  ): Promise<void> {
    return this._withMutation(async () => {
      if (this._destroyed) return;
      if (this.stack.includes(scene) || this._preparing.has(scene)) {
        throw new Error(
          `SceneManager: scene "${scene.name}" is already on the stack or entering.`,
        );
      }
      scene._setContext(this._context);
      const preparation: ScenePreparation = {
        started: [],
        awaitingHooks: true,
        cancelled: false,
      };
      this._preparing.set(scene, preparation);
      try {
        await this.hookRegistry?.runBeforeEnter(scene, preparation);
        preparation.awaitingHooks = false;
        if (preparation.cancelled) {
          this._discardPreparation(scene);
          return;
        }
        // Keep the outgoing scene intact until the incoming scene is ready.
        await this._preloadScene(scene);
      } catch (error) {
        this._preparing.delete(scene);
        throw error;
      }

      let old: Scene | undefined;
      try {
        if (mode === "replace" && !preparation.cancelled) {
          old = this.stack.pop();
          if (old) this._teardownScene(old);
        }
      } finally {
        this._preparing.delete(scene);
      }
      // Shutdown can interrupt the preload or run inside the old onExit.
      // No onEnter means no future onExit to release this load.
      if (preparation.cancelled) {
        if (scene.preload)
          await this.assetManager?._releaseManifest(scene.preload);
        return;
      }
      if (mode !== "detached") this.stack.push(scene);
      scene._bindExistingEntities();
      this._invokeLifecycle(scene, "onEnter", () => scene.onEnter?.());
      if (mode === "detached" || this._destroyed) return;
      this._reportPauseChanges();
      if (this._destroyed) return;
      if (mode === "push") {
        this.bus?.emit("scene:pushed", { scene });
      } else if (mode === "replace") {
        this.bus?.emit("scene:replaced", {
          oldScene: old ?? scene,
          newScene: scene,
        });
      }
    });
  }

  private _discardPreparation(scene: Scene): void {
    const preparation = this._preparing.get(scene);
    if (!preparation) return;
    this._preparing.delete(scene);
    this.hookRegistry?.runAfterExit(scene, preparation.started);
    scene._clearScopedServices();
  }

  private _popScene(suppressEvent = false): Scene | undefined {
    return this._withMutationSync(() => {
      const removed = this.stack.pop();
      if (!removed) return undefined;

      this._teardownScene(removed);
      this._reportPauseChanges();
      if (!suppressEvent) {
        this.bus?.emit("scene:popped", { scene: removed });
      }
      return removed;
    });
  }

  /**
   * Take a scene off the stack and tear it down, without a `scene:popped`
   * event: the caller announces the stack change itself.
   */
  private _removeScene(scene: Scene): void {
    this._withMutationSync(() => {
      const idx = this.stack.indexOf(scene);
      if (idx === -1) return;

      this.stack.splice(idx, 1);
      this._teardownScene(scene);
      this._reportPauseChanges();
    });
  }

  private _prefetchFor(scene: Scene): PreloadRun | undefined {
    const entry = this._preloads.get(scene);
    // A cached handle after clear() may belong to a different owner.
    return entry?.generation === this.assetManager?._generation
      ? entry
      : undefined;
  }

  private async _preloadScene(scene: Scene): Promise<void> {
    // A prefetch, running or done, already counted this manifest; loading
    // again would leave two reference sets for one owner to release. It is
    // claimed before the await so a `preload` arriving from here on starts a
    // set of its own instead of joining one this scene now owns.
    const prefetch = this._prefetchFor(scene);
    if (prefetch) {
      this._preloads.delete(scene);
    }
    const progress = prefetch ?? { progressFailed: false };
    try {
      await (prefetch?.run ?? this._loadSceneAssets(scene, progress));
    } catch (error) {
      // Only loader failures release prepared scopes. A game callback
      // throwing ends the sequence, including on a claimed prefetch.
      if (!progress.progressFailed) this._discardPreparation(scene);
      throw error;
    }
  }

  /** Load the manifest. `onProgress` runs unwrapped: `preload` attributes it. */
  private async _loadSceneAssets(
    scene: Scene,
    progress: Pick<PreloadRun, "progressFailed">,
    onProgress?: (ratio: number) => void,
  ): Promise<void> {
    if (!scene.preload?.length || !this.assetManager) return;
    const hookInfo = { kind: "Scene onProgress hook", scene: scene.name };
    let loading = true;
    try {
      await this.assetManager.loadAll(scene.preload, (ratio) => {
        if (!loading || this._destroyed) return;
        try {
          const hook = scene.onProgress;
          if (hook)
            this._invokeCallback(() => hook.call(scene, ratio), hookInfo);
          if (!this._destroyed) onProgress?.(ratio);
        } catch (error) {
          loading = false;
          progress.progressFailed = true;
          throw error;
        }
      });
    } finally {
      // Sibling loaders can settle after a rejected manifest. Their progress
      // no longer belongs to this entry, even if the same scene is retrying.
      loading = false;
    }
  }

  /** Run a developer callback under the error boundary when one is available. */
  private _invokeCallback(
    fn: () => void,
    info: { kind: string; scene?: string },
  ): void {
    if (this.errorBoundary) this.errorBoundary.wrapCallback(fn, info);
    else fn();
  }

  private _teardownScene(scene: Scene): void {
    this._pauseReported.delete(scene);
    this._invokeLifecycle(scene, "onExit", () => scene.onExit?.());
    scene._destroyAllEntities();
    this.hookRegistry?.runAfterExit(scene);
    scene._clearScopedServices();
  }

  private async _runTransition(
    kind: SceneTransitionKind,
    transition: SceneTransition,
    fromScene: Scene | undefined,
    toScene: Scene | undefined,
    finalize?: () => void,
  ): Promise<void> {
    // If destroy() landed between this op's prior await and here, bail
    // before registering a _currentRun whose promise would never resolve
    // (the loop is stopped, so _tickTransition won't fire).
    if (this._destroyed) return;

    let resolveRun!: () => void;
    const promise = new Promise<void>((resolve) => {
      resolveRun = resolve;
    });

    const run: TransitionRun = {
      kind,
      transition,
      elapsed: 0,
      fromScene,
      toScene,
      resolve: resolveRun,
      finalize,
    };
    this._currentRun = run;
    this.bus?.emit("scene:transition:started", {
      kind,
      fromScene,
      toScene,
    });

    // Fire begin synchronously so the transition can paint its start state
    // before any render happens. For push/replace this lets built-ins hide
    // the incoming scene before a frame could show it covering the old one.
    this._safeCall(run, "begin");

    // Reject NaN and Infinity (Infinity > 0 is true, so the naive check
    // lets it through and _tickTransition would loop forever without ever
    // reaching elapsed >= duration, hanging the _pendingChain).
    if (!Number.isFinite(transition.duration) || transition.duration <= 0) {
      this._cleanupRun(run);
      return;
    }

    await promise;
  }

  private _cleanupRun(run: TransitionRun): void {
    if (this._currentRun !== run) return;

    this._safeCall(run, "end");
    this._currentRun = undefined;
    // Settle the stack (pop/replace teardown) before announcing the end, so
    // listeners recomputing off `scene:transition:ended` see the final stack.
    // Guarded like `_safeCall`: finalize runs user teardown (onExit / afterExit
    // hooks) which can throw — an escaping error here would skip the `ended`
    // emit and leave `run.resolve()` uncalled, hanging `_pendingChain`.
    if (run.finalize) {
      try {
        run.finalize();
      } catch (err: unknown) {
        this._reportTransitionError(run, "finalize", err);
      }
    }
    this.bus?.emit("scene:transition:ended", {
      kind: run.kind,
      fromScene: run.fromScene,
      toScene: run.toScene,
    });
    run.resolve();
  }

  private _safeTick(run: TransitionRun, dt: number): void {
    try {
      run.transition.tick(dt, this._makeContext(run));
    } catch (err: unknown) {
      this._reportTransitionError(run, "tick", err);
    }
  }

  private _safeCall(run: TransitionRun, method: "begin" | "end"): void {
    try {
      run.transition[method]?.(this._makeContext(run));
    } catch (err: unknown) {
      this._reportTransitionError(run, method, err);
    }
  }

  /**
   * A transition step threw. The run continues by contract — a half-finished
   * transition must still settle the stack and resolve its promise — so the
   * error is reported rather than rethrown. It reaches `Logger` and
   * `Inspector.getErrors().callbackErrors` through the error boundary; the
   * direct `Logger` call is the fallback when no boundary is installed.
   */
  private _reportTransitionError(
    run: TransitionRun,
    step: string,
    err: unknown,
  ): void {
    if (this.errorBoundary) {
      const scene = run.toScene?.name ?? run.fromScene?.name;
      this.errorBoundary.reportLifecycleError(err, {
        kind: `Scene transition ${step}`,
        ...(scene !== undefined ? { scene } : {}),
        event: run.kind,
      });
      return;
    }
    this.logger?.warn(
      "SceneManager",
      `Transition ${step} error: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  private _makeContext(run: TransitionRun): SceneTransitionContext {
    return {
      elapsed: run.elapsed,
      kind: run.kind,
      engineContext: this._context,
      fromScene: run.fromScene,
      toScene: run.toScene,
    };
  }

  private _warnIfMutating(method: string): void {
    if (this._mutationDepth === 0) return;
    // The call is safe — _enqueue chains it onto _pendingChain, so it runs
    // after the in-flight mutation completes. We still surface a dev-mode
    // warning because reentrant scene swaps are usually a smell: an onEnter
    // that immediately replaces the scene is rarely what was intended, and
    // the dropped-on-the-floor promise can hide errors. Suppressed in
    // production via isDev().
    devWarn(
      `SceneManager.${method}() called reentrantly from a scene lifecycle hook ` +
        "(onEnter/onExit/onPause/onResume or a beforeEnter/afterExit hook). " +
        "It will run after the current hook returns. Prefer scheduling from a " +
        "component update() or a one-shot Process if you didn't mean to chain.",
    );
  }

  private async _withMutation<T>(work: () => Promise<T>): Promise<T> {
    this._mutationDepth++;
    try {
      return await work();
    } finally {
      this._mutationDepth--;
    }
  }

  private _withMutationSync<T>(work: () => T): T {
    this._mutationDepth++;
    try {
      return work();
    } finally {
      this._mutationDepth--;
    }
  }

  /**
   * Report every scene on the stack, bottom to top. A throwing hook ends the
   * pass, and the next pass reports the scenes after it.
   */
  private _reportPauseChanges(): void {
    for (const scene of this.stack) this._reportPause(scene);
  }

  /**
   * Run a scene-lifecycle hook (`onEnter`/`onExit`/`onPause`/`onResume`)
   * through the error boundary when one is available. Reports and
   * rethrows, so a throwing hook propagates to its caller — `_mountDetached`,
   * the host pause and resume, and `Engine.destroy()`'s synchronous teardown
   * all invoke hooks directly here rather than through `_enqueue`, so this is
   * the one place that covers all of them.
   */
  private _invokeLifecycle(scene: Scene, phase: string, fn: () => void): void {
    if (this.errorBoundary) {
      this.errorBoundary.wrapLifecycleHook(fn, {
        kind: `Scene ${phase} hook`,
        scene: scene.name,
      });
    } else {
      fn();
    }
  }
}
