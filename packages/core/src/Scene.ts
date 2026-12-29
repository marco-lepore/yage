import { Entity } from "./Entity.js";
import type { EntityCallbacks } from "./Entity.js";
import { Component } from "./Component.js";
import type { EngineContext } from "./EngineContext.js";
import type { QueryCache } from "./QueryCache.js";
import type { EventBus, EngineEvents } from "./EventBus.js";
import type { Blueprint } from "./Blueprint.js";
import type { EventToken } from "./EventToken.js";
import type { AssetHandle } from "./AssetHandle.js";
import type { AssetManager } from "./AssetManager.js";
import type { ServiceKey } from "./EngineContext.js";
import type { Logger } from "./Logger.js";
import type { SceneTransition } from "./SceneTransition.js";
import { filterEntities } from "./EntityFilter.js";
import type { EntityFilter } from "./EntityFilter.js";
import type { TraitToken } from "./Trait.js";
import {
  QueryCacheKey,
  EventBusKey,
  AssetManagerKey,
  SceneManagerKey,
  LoggerKey,
  ErrorBoundaryKey,
  formatMissingHint,
} from "./EngineContext.js";
import type { ComponentClass } from "./types.js";
import type { SpawnBatch } from "./SpawnBatch.js";
import { SpawnBatchRunner } from "./SpawnBatch.js";
import { isolate } from "./internal/isolate.js";
import { devWarn, isDev } from "./internal/dev.js";
import { lazyRefPrototype } from "./internal/lazyRef.js";

/**
 * Options accepted by the trailing argument of `Scene.spawn` and
 * `Entity.spawnChild`.
 */
export interface SpawnOptions {
  /**
   * Stable per-scene identity key. Looked up via `Scene.findByKey` and used
   * as a stable id in reactive stores (e.g. a `createSet<string>()` persisted under `"world.opened"`).
   *
   * Identity is opt-in — most entities (bullets, particles, transient enemies)
   * never need a key. Pass one only for entities whose state should persist
   * across save/load or cross-scene navigation, or that game code looks up
   * by name (chests, doors, named NPCs).
   *
   * Heads-up: don't name a top-level setup-params field `key`. The 2-arg
   * `spawn(Class, X)` form looks at `X`'s shape to disambiguate params from
   * options — an `X` whose only own keys are SpawnOptions fields routes
   * to options. If your params shape clashes (e.g. `setup(p: { key: string })`),
   * use the explicit 3-arg form `spawn(Class, params, options)`. In dev
   * builds, routing such an `X` past a `setup()` that declares a parameter
   * without a default logs a warning once per class.
   */
  key?: string;

  /**
   * The state the entity starts in. Default: `true`.
   *
   * `false` spawns it dormant — the state `setActive(false)` produces, but
   * from the start, so `setup()` and component `onAdd()` run without any
   * `onEnable` firing and the entity never joins a query on the way in. Wake
   * it later with `setActive(true)`.
   *
   * ```ts
   * const spawner = scene.spawn(EnemySpawner, { active: false });
   * // ... later, when the room is entered:
   * spawner.setActive(true);
   * ```
   */
  active?: boolean;
}

/**
 * The params object an entity's `setup(params)` accepts, inferred from the
 * class. Resolves to `never` for entities that declare no `setup` method.
 */
export type SetupParams<E> = E extends { setup(params: infer P): void }
  ? P
  : never;

/**
 * The parameter tuple of an entity's declared `setup` method. Resolves to
 * `never` when the entity only inherits the base optional `setup?` — the base
 * signature is optional, so a class that doesn't override it fails the
 * required-method match.
 */
export type SetupParamTuple<E> = E extends { setup(...args: infer A): void }
  ? A
  : never;

/**
 * Trailing arguments of the class form of `spawn` / `spawnChild`, derived from
 * the entity's `setup()` signature. An omitted required field is reported as a
 * missing property on the params type.
 *
 * The params slot follows the `setup` PARAMETER, not the param object's fields:
 *   - no declared `setup` → only the trailing options slot.
 *   - `setup(): void` with zero parameters → no params slot; behaves like a
 *     class with no declared `setup`, so `spawn(Class, options?)`.
 *   - `setup(params?)` or a defaulted parameter (a zero-argument call is valid,
 *     so `[]` is assignable to the parameter tuple) → params slot optional.
 *   - `setup(params)` with a required parameter → params slot required, even
 *     when the param object's own fields are all optional. `setup(undefined)`
 *     at runtime would break a body that reads `params`, so the type demands
 *     the argument.
 *
 * The zero-parameter branch (`SetupParamTuple<E> extends readonly []`) must
 * precede the optional-parameter branch: an exactly-empty tuple `[]` is
 * assignable to `readonly []`, while an optional-first-parameter tuple `[X?]`
 * is not, so the check catches only a genuine zero-arg `setup` and leaves
 * `setup(params?)` to the branch below.
 *
 * The params slot is typed as `SetupParams<E>` alone (not
 * `SetupParams<E> | SpawnOptions`), so a `SpawnOptions`-shaped object is not
 * silently accepted where params belong. The one residual: if the param type
 * itself declares an optional `key`, a `{ key }` literal satisfies the slot and
 * the runtime routes it to options — the "don't name a top-level setup field
 * `key`" footgun documented on `SpawnOptions.key`. Use the explicit 3-arg form.
 */
export type ClassSpawnArgs<E> = [SetupParamTuple<E>] extends [never]
  ? [options?: SpawnOptions]
  : SetupParamTuple<E> extends readonly []
    ? [options?: SpawnOptions]
    : [] extends SetupParamTuple<E>
      ? [params?: SetupParams<E>, options?: SpawnOptions]
      : [params: SetupParams<E>, options?: SpawnOptions];

/**
 * Trailing arguments of `SpawnBatch.setup`, derived from the entity's `setup()`
 * signature the same way {@link ClassSpawnArgs} is, minus the options slot —
 * `reserve()` has already taken the options.
 */
export type SetupArgs<E> = [SetupParamTuple<E>] extends [never]
  ? []
  : SetupParamTuple<E> extends readonly []
    ? []
    : [] extends SetupParamTuple<E>
      ? [params?: SetupParams<E>]
      : [params: SetupParams<E>];

/**
 * Heuristic: is this object exactly the shape of `SpawnOptions`? Used by the
 * runtime to disambiguate the 2-arg `spawn(Class, X)` / `spawn(Blueprint, X)`
 * forms when both params and options are plausible.
 *
 * Rule: a plain object whose only own keys are SpawnOptions fields — `key`
 * and `active`. If `SpawnOptions` grows, extend the allow-list.
 *
 * Trade-off: a params shape built only from those names is misrouted to
 * options — the "reserved-keys-in-options" footgun called out in the design
 * memo. Mitigation: don't name a top-level setup-params field `key` or
 * `active`. Use the 3-arg form (`spawn(Class, params, options)`) when in
 * doubt.
 */
const _SPAWN_OPTION_KEYS: ReadonlySet<string> = new Set(["key", "active"]);
function _looksLikeSpawnOptions(v: unknown): v is SpawnOptions {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const keys = Object.keys(v);
  if (keys.length === 0) return false;
  for (const k of keys) {
    if (!_SPAWN_OPTION_KEYS.has(k)) return false;
  }
  return true;
}

/**
 * Classes already warned about by {@link _warnOptionsForSetupParam}. Module
 * level on purpose: the warning is about a class's `setup()` signature, so it
 * fires once per class for the whole program, not once per scene. A WeakSet,
 * so a class that is no longer referenced is not kept alive by it.
 */
const _optionsRoutedPastSetupWarned = new WeakSet<object>();

/**
 * Dev warning for the one case the shape check and the types disagree on: a
 * 2-arg `spawn(Class, X)` (or `spawnChild(Class, X)`, named or not) whose `X` has only
 * SpawnOptions fields, for a class whose `setup()` declares a parameter
 * without a default (`setup.length >= 1`). The type accepts `X` as params when
 * the params type has those fields, but the runtime routes it to options and
 * `setup()` receives `undefined`. Once per class; nothing in production.
 */
function _warnOptionsForSetupParam(
  Ctor: new () => Entity,
  setupArity: number,
  value: SpawnOptions,
  childSpawn: false | "named" | "unnamed",
): void {
  if (!isDev()) return;
  if (setupArity < 1 || _optionsRoutedPastSetupWarned.has(Ctor)) return;
  _optionsRoutedPastSetupWarned.add(Ctor);
  const fields = `{ ${Object.keys(value).join(", ")} }`;
  const call = (args: string): string =>
    childSpawn === "named"
      ? `entity.spawnChild(name, ${Ctor.name}, ${args})`
      : childSpawn === "unnamed"
        ? `entity.spawnChild(${Ctor.name}, ${args})`
        : `scene.spawn(${Ctor.name}, ${args})`;
  devWarn(
    `${call(fields)}: an object with only SpawnOptions fields is used as ` +
      `options, so ${Ctor.name}.setup() receives undefined, although setup() ` +
      `declares a parameter. Pass params and options separately: ` +
      `${call(`params, ${fields}`)}, or ${call(`undefined, ${fields}`)} when ` +
      `no params are meant.`,
  );
}

/**
 * The part of an `EntityPool` a scene drives. Structural, so `Scene` needs no
 * import of the pool it owns.
 */
interface ScenePool {
  dispose(): void;
}

/**
 * Scenes own entities and define lifecycle hooks.
 * Each scene is a self-contained world with its own entity pool.
 */
export abstract class Scene {
  /** Name for debugging/inspection. */
  abstract readonly name: string;

  /** Whether scenes below this one in the stack should be paused. Default: true. */
  readonly pauseBelow: boolean = true;

  /**
   * Whether scenes below this one should still render. Default: `false`.
   *
   * When `false` (the default), the renderer hides every below-stack scene
   * tree — both world-space layers AND screen-space layers (HUD, UI panels,
   * dialogs). Set `true` for pause menus, dialog overlays, or any scene
   * that should be drawn on top of a still-visible game world.
   *
   * The chain composes: a below scene stays visible only while every scene
   * above it has `transparentBelow = true`. While a scene transition is
   * running, both the outgoing and incoming scenes render regardless of
   * this flag so transitions like crossFade keep working; the chain is
   * reapplied when the transition ends.
   */
  readonly transparentBelow: boolean = false;

  /** Asset handles to load before onEnter(). Override in subclasses. */
  readonly preload?: readonly AssetHandle<unknown>[];

  /** Default transition used when this scene is the destination of a push/pop/replace. */
  readonly defaultTransition?: SceneTransition;

  /**
   * Manual pause flag. Set by game code to pause this scene regardless of
   * stack position, and written by game code only: the manager's `autoPause`
   * holds its own pause, so a write made while the game is in the background
   * is still in force after the return. Assigning it fires `onPause` or
   * `onResume` when the effective pause state (`isPaused`) differs from the
   * one the hooks last reported: writes that don't change the flag, or that
   * are masked by a stack or host pause, fire nothing. A scene that is not on
   * the stack fires nothing either; the push fires `onPause` for a scene
   * entering paused.
   *
   * To start a scene paused, set `paused = true` before pushing it — the push
   * fires `onPause` once. A write from inside a lifecycle hook, `onEnter`
   * included, follows the same rule, so each change fires one hook.
   */
  get paused(): boolean {
    return this._paused;
  }

  set paused(value: boolean) {
    if (value === this._paused) return;
    this._paused = value;
    this._context?.tryResolve(SceneManagerKey)?._reportPause(this);
  }

  private _paused = false;

  /**
   * Time scale multiplier for this scene. 1.0 = normal, 0.5 = half speed.
   * Default: 1. A write applies from the next frame, so every entity sees the
   * same time each frame; `SceneTime.effectiveScale` reads the new value from
   * that frame on.
   *
   * Must be a finite number >= 0; any other value throws at the write.
   */
  get timeScale(): number {
    return this._timeScale;
  }
  set timeScale(value: number) {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(
        `Scene.timeScale: must be a finite number >= 0, got ${value}.`,
      );
    }
    this._timeScale = value;
  }
  private _timeScale = 1;

  private entities = new Set<Entity>();
  private destroyQueue: Entity[] = [];
  private _context!: EngineContext;
  private entityCallbacks!: EntityCallbacks;
  private queryCache: QueryCache | undefined;
  private bus: EventBus<EngineEvents> | undefined;
  private _entityEventHandlers?: Map<
    string,
    Set<(data: never, entity: Entity) => void>
  >;
  private _tokenEventObserver?:
    | ((eventName: string, data: unknown, entity: Entity | undefined) => void)
    | undefined;
  private _scopedServices?: Map<string, unknown>;
  private _identityIndex?: Map<string, Entity>;
  private _pools?: Set<ScenePool>;

  /**
   * Set by `Entity.spawnChild` while the parent is dormant. A spawn runs
   * `setup()` before the parent link exists, so without this the child would
   * be briefly active and fire enable hooks it is about to undo.
   *
   * Consumed by the first entity the spawn creates — that is the child itself,
   * built before its `setup()` runs. Anything `setup()` spawns on its own is a
   * separate entity with no parent to resync it, so it must not inherit the
   * suppression and stay dormant forever.
   * @internal
   */
  _spawnInert = false;

  /**
   * Set by `Entity.spawnChild` for the duration of its `spawn` call, and
   * consumed by that call. It marks the one spawn a child creation is allowed
   * to make while a batch is open; anything else reaching `spawn` then is a
   * top-level entity the batch could not roll back. The value says whether
   * the call named the child, so a warning can print the form that was called.
   * @internal
   */
  _childSpawn: false | "named" | "unnamed" = false;

  /** The batch currently reserving entities, if `spawnBatch` is running. */
  private _batch: SpawnBatchRunner | null = null;

  /** Access the EngineContext. */
  get context(): EngineContext {
    return this._context;
  }

  /**
   * Whether this scene is effectively paused: the manual {@link paused} flag,
   * the manager's `autoPause` while the host is inactive, or a scene above it
   * on the stack with `pauseBelow`.
   */
  get isPaused(): boolean {
    if (this.paused) return true;
    const sm = this._context?.tryResolve(SceneManagerKey);
    if (!sm) return false;
    const stack = sm.all;
    const idx = stack.indexOf(this);
    if (idx === -1) return false;
    if (sm._pausedByHost) return true;
    for (let i = idx + 1; i < stack.length; i++) {
      if (stack[i]!.pauseBelow) return true;
    }
    return false;
  }

  /** Whether a scene transition is currently running. */
  get isTransitioning(): boolean {
    const sm = this._context?.tryResolve(SceneManagerKey);
    return sm?.isTransitioning ?? false;
  }

  /** Convenience accessor for the AssetManager. */
  get assets(): AssetManager {
    return this._context.resolve(AssetManagerKey);
  }

  /**
   * Resolve a service by key. Scene-scoped values (registered via
   * `registerScoped` — e.g. the renderer's per-scene render tree) take
   * precedence over engine scope, so the obvious call works in the obvious
   * place. Callable from the scene itself and from anything holding a scene
   * reference — an entity's `setup()`, a helper function, an addon:
   * ```ts
   * class LevelScene extends Scene {
   *   onEnter() {
   *     this.use(SceneRenderTreeKey).fx.addEffect(crt());
   *   }
   * }
   *
   * class Torch extends Entity {
   *   setup() {
   *     const lighting = this.scene.use(LightingWorldKey);
   *   }
   * }
   * ```
   * Scene-scoped values are registered by plugin `beforeEnter` hooks, which
   * run before `onEnter`, so they're available throughout the scene's
   * lifecycle. Throws if the key resolves nowhere. For lazy resolution at
   * field-declaration time, use `service()`.
   */
  use<T>(key: ServiceKey<T>): T {
    // The engine context is set when the SceneManager pushes the scene. A
    // call from a subclass constructor, or on a scene that was never pushed,
    // would otherwise throw a `TypeError` from dereferencing `this._context`.
    if (!this._context) {
      throw new Error(
        `Scene.use(${key.id}) called before scene "${this.name}" has an engine context. ` +
          `The context is set when the scene is pushed, so resolve services from ` +
          `onEnter() or later, not from the scene's constructor.`,
      );
    }

    const scoped = this.tryResolveScoped(key);
    if (scoped !== undefined) return scoped;

    if (key.scope === "scene") {
      const engineValue = this._context.tryResolve(key);
      if (engineValue !== undefined) {
        // A scene-scoped key that only resolves at engine scope almost
        // always means a plugin forgot to register it in a beforeEnter hook.
        this._warnScopedFallback(key);
        return engineValue;
      }
      throw new Error(
        `Scene-scoped service "${key.id}" is not registered for scene "${this.name}". ` +
          `Scene-scoped services are provided by a plugin's beforeEnter hook ` +
          `(e.g. RendererPlugin registers SceneRenderTreeKey). Resolve it from ` +
          `onEnter() or later, and make sure the providing plugin is installed.` +
          formatMissingHint(key),
      );
    }

    return this._context.resolve(key);
  }

  private _warnScopedFallback<T>(key: ServiceKey<T>): void {
    const logger = this._context.tryResolve(LoggerKey) as Logger | undefined;
    logger?.warn(
      "core",
      `Scoped key "${key.id}" fell back to engine scope — did a plugin forget to register a beforeEnter hook?`,
      { scene: this.name },
    );
  }

  /**
   * Lazy proxy-based service resolution. Can be used at field-declaration time:
   * ```ts
   * readonly layers = this.service(RenderLayerManagerKey);
   * ```
   * The actual resolution is deferred until first property access and is
   * scope-aware (see `use()`). For scene-scoped keys, prefer resolving inside
   * `onEnter()` via `use()` rather than a field initializer — the proxy
   * caches the first resolved value, which would go stale if the scene is
   * exited and re-entered (the scoped value is recreated each enter).
   */
  service<T extends object>(key: ServiceKey<T>): T {
    let resolved: T | undefined;
    return new Proxy(Object.create(lazyRefPrototype) as object, {
      get: (_target, prop) => {
        resolved ??= this.use(key);
        const value = (resolved as Record<string | symbol, unknown>)[prop];
        return typeof value === "function"
          ? (value as (...args: unknown[]) => unknown).bind(resolved)
          : value;
      },
      set: (_target, prop, value) => {
        resolved ??= this.use(key);
        (resolved as Record<string | symbol, unknown>)[prop] = value;
        return true;
      },
    }) as T;
  }

  /**
   * Spawn a new entity in this scene.
   *
   * Pass `{ key }` in the trailing options to register a stable per-scene
   * identity key, looked up later via `scene.findByKey`. The key is assigned
   * before `setup()` runs, so `entity.requireKey()` is safe inside it.
   *
   * For the class form, the params type is inferred from the entity's
   * `setup(params)` signature. Omitting a required field reports that field as
   * missing on the params object, naming the field that's actually absent.
   *
   * Runtime routing for the 2-arg class form (`spawn(Class, X)`):
   *   - If the class doesn't declare `setup` → `X` is options.
   *   - Else if `X`'s own keys are exactly SpawnOptions fields (`{ key }`) →
   *     `X` is options. Covers both `setup(params = {})` keyed without
   *     params and `setup()` (no real params) keyed.
   *   - Else → `X` is params (forwarded to `setup`).
   * The 3-arg form is always unambiguous: `spawn(Class, params, options)`.
   * If `setup()` throws, the error reaches the caller unchanged and the
   * entity stays in the scene with whatever setup had added so far.
   *
   * Don't name a top-level setup-params field `key` — the shape check would
   * misroute it. If you must, use the 3-arg form. In dev builds, an
   * options-shaped `X` routed past a `setup()` that declares a parameter
   * without a default logs a warning, once per class.
   */
  spawn(name?: string, options?: SpawnOptions): Entity;
  /**
   * Spawn from a blueprint. **Note**: blueprint params must not include a
   * top-level `key: string` field — the runtime can't disambiguate it from
   * `SpawnOptions`. If your params do, use the explicit 3-arg form
   * (`spawn(bp, params, { key })`) so options arrives in the trailing slot.
   * @deprecated Use an Entity subclass with `setup()`.
   */
  spawn<P>(blueprint: Blueprint<P>, params: P, options?: SpawnOptions): Entity;
  /** @deprecated Use an Entity subclass with `setup()`. */
  spawn(blueprint: Blueprint<void>, options?: SpawnOptions): Entity;
  /** Spawn an entity subclass; trailing args follow its `setup()` signature. */
  spawn<E extends Entity>(Class: new () => E, ...rest: ClassSpawnArgs<E>): E;
  spawn(
    nameOrBlueprintOrClass?: string | Blueprint<unknown> | (new () => Entity),
    paramsOrOptions?: unknown,
    maybeOptions?: SpawnOptions,
  ): Entity {
    // Before any entity is constructed: a batch owns a closed set, and a
    // top-level entity created while it is open would survive a rollback.
    const childSpawn = this._childSpawn;
    this._childSpawn = false;
    if (this._batch && !childSpawn) {
      throw new Error(
        `Scene "${this.name}" is running a spawn batch, so spawn() cannot ` +
          `create a top-level entity. Reserve it with batch.reserve(), or use ` +
          `entity.spawnChild() to attach it to an entity the batch owns.`,
      );
    }

    // Class-based spawn: argument is a constructor function for an Entity subclass
    if (typeof nameOrBlueprintOrClass === "function") {
      const Ctor = nameOrBlueprintOrClass;
      const setupFn = (Ctor.prototype as { setup?: unknown }).setup;
      const hasSetup = typeof setupFn === "function";

      let params: unknown;
      let options: SpawnOptions | undefined;
      if (maybeOptions !== undefined) {
        // 3-arg: explicit. paramsOrOptions = params, maybeOptions = options.
        params = paramsOrOptions;
        options = maybeOptions;
      } else if (paramsOrOptions === undefined) {
        // 1-arg: nothing to route.
      } else if (!hasSetup) {
        // No setup → 2nd arg can only be options.
        options = paramsOrOptions as SpawnOptions;
      } else if (_looksLikeSpawnOptions(paramsOrOptions)) {
        // Setup exists, but the 2nd arg is options-shaped (only `key`).
        // This covers two cases that arity alone gets wrong:
        //   - setup(params = {}) with `spawn(Class, { key })` → options ✓
        //   - setup() with `spawn(Class, { key })` → options ✓
        // For setup-bearing classes whose params type happens to have ONLY
        // a top-level `key` field, the user must use the 3-arg form; a setup
        // that declares a parameter without a default gets a dev warning.
        _warnOptionsForSetupParam(
          Ctor,
          (setupFn as (...args: unknown[]) => unknown).length,
          paramsOrOptions,
          childSpawn,
        );
        options = paramsOrOptions;
      } else {
        // Setup exists and 2nd arg has params-shaped content (e.g.
        // `{ position, zoom }`). Forward to setup.
        params = paramsOrOptions;
      }

      const entity = new Ctor();
      const batched = this._attachSpawnedEntity(entity, options);
      if (!batched) this._registerExistingComponents(entity);
      const setup = entity.setup;
      if (setup) {
        this._runSpawnHook(entity, "Entity setup() hook", () =>
          setup.call(entity, params),
        );
      }
      return entity;
    }

    const isBlueprint =
      typeof nameOrBlueprintOrClass === "object" &&
      nameOrBlueprintOrClass !== null &&
      "build" in nameOrBlueprintOrClass;

    const name = isBlueprint
      ? nameOrBlueprintOrClass.name
      : nameOrBlueprintOrClass;

    // Routing for non-class forms:
    //   spawn(name, options?)            → paramsOrOptions = options
    //   spawn(blueprint, params, options?) → paramsOrOptions = params, maybeOptions = options
    //   spawn(blueprint, options?)        (Blueprint<void>) → paramsOrOptions = options
    // For blueprints we can't introspect arity reliably (build is user code);
    // disambiguate via a 3-arg call (always passes options as the third arg)
    // vs 2-arg (where the second slot is options for void blueprints, or params
    // for parameterised ones — which is fine because params for a `Blueprint<void>`
    // doesn't typecheck either way).
    let blueprintParams: unknown;
    let options: SpawnOptions | undefined;
    if (isBlueprint) {
      if (maybeOptions !== undefined) {
        blueprintParams = paramsOrOptions;
        options = maybeOptions;
      } else if (
        paramsOrOptions !== undefined &&
        _looksLikeSpawnOptions(paramsOrOptions)
      ) {
        options = paramsOrOptions;
      } else {
        blueprintParams = paramsOrOptions;
      }
    } else {
      // spawn(name, options?)
      options = paramsOrOptions as SpawnOptions | undefined;
    }

    const entity = new Entity(name);
    this._attachSpawnedEntity(entity, options);

    if (isBlueprint) {
      this._runSpawnHook(entity, "Blueprint build() hook", () =>
        nameOrBlueprintOrClass.build(entity, blueprintParams),
      );
    }

    return entity;
  }

  /** @internal Attribute a failed setup to the entity, including in a spawn batch. */
  _runSpawnHook(entity: Entity, kind: string, hook: () => void): void {
    const boundary = this._context?.tryResolve(ErrorBoundaryKey);
    if (boundary) {
      boundary.wrapCallback(hook, {
        kind,
        entity: entity.name,
        scene: this.name,
      });
    } else {
      hook();
    }
  }

  /**
   * Attach a freshly constructed entity to this scene. Returns whether an open
   * batch took it, in which case the entity is reserved rather than published.
   */
  private _attachSpawnedEntity(
    entity: Entity,
    options: SpawnOptions | undefined,
  ): boolean {
    const inert = this._spawnInert;
    this._spawnInert = false;

    if (this._batch) {
      this._batch._adopt(entity, options ?? {});
      return true;
    }

    if (options?.active === false) entity._setActiveSuppressed(false);
    else if (inert) entity._setActiveSuppressed(true);

    entity._setScene(this, this.entityCallbacks);
    // Register key BEFORE adding to entities/emitting created — a duplicate
    // key throw must not leave a half-spawned entity in the scene.
    if (options?.key !== undefined) this._registerKey(entity, options.key);
    this.entities.add(entity);
    this.bus?.emit("entity:created", { entity });
    return false;
  }

  /**
   * Build a set of entities that all exist before any of them is set up, and
   * that arrive in the scene together or not at all.
   *
   * `spawn()` finishes one entity at a time, so the second entity does not
   * exist while the first runs `setup()`, and a failure halfway leaves the
   * entities before it in the scene. A batch reserves every entity first, so
   * setup parameters can carry handles in any direction, and a throw anywhere
   * — in `setup()`, in a lifecycle-event subscriber, in an `onEnable` hook —
   * discards the whole set synchronously and publishes nothing.
   *
   * ```ts
   * const { turret, target } = scene.spawnBatch((batch) => {
   *   const turret = batch.reserve(Turret, { key: "level/turret" });
   *   const target = batch.reserve(Dummy, { key: "level/dummy" });
   *   batch.setup(turret, { aimAt: target.handle() });
   *   batch.setup(target);
   *   return { turret, target };
   * });
   * ```
   *
   * The callback returns whatever the caller needs; `spawnBatch` returns it
   * once the batch commits. Reserved entities stay out of
   * `scene.getEntities()`, `findByKey()`, and every query until then, so
   * nothing running in the scene can observe a half-built set. `entity:created`
   * and `component:added` publish afterwards, in reservation order.
   *
   * Inside the callback, `entity.spawnChild()` joins the batch and is rolled
   * back with it. A top-level `scene.spawn()` throws instead — a batch cannot
   * roll back an entity it does not own.
   */
  spawnBatch<T>(build: (batch: SpawnBatch) => T): T {
    if (this._batch) {
      throw new Error(
        `Scene "${this.name}" is already running a spawn batch. Reserve every ` +
          `entity in one batch instead of nesting two.`,
      );
    }
    const batch = new SpawnBatchRunner(this);
    this._batch = batch;
    try {
      const result = build(batch);
      batch._register();
      // The transaction ends once the entities are in the scene. Everything
      // after this — the lifecycle events, the activation hooks — is ordinary
      // engine work that may spawn, and a failure in it disposes a committed
      // set rather than rolling an unpublished one back.
      this._batch = null;
      batch._announce();
      batch._activate();
      return result;
    } catch (error) {
      this._batch = null;
      batch._dispose(error);
      throw error;
    }
  }

  /**
   * Look up an entity by its stable identity key, scoped to this scene.
   * Returns `undefined` for unknown or already-destroyed entities.
   */
  findByKey<E extends Entity = Entity>(key: string): E | undefined {
    const entity = this._identityIndex?.get(key);
    if (!entity || entity.isDestroyed) return undefined;
    return entity as E;
  }

  /**
   * Internal: register a key on a freshly spawned entity. Throws on
   * duplicate so callers (Scene.spawn) can abort before adding to
   * `this.entities` or emitting `entity:created`.
   * @internal
   */
  _registerKey(entity: Entity, key: string): void {
    this._assertKeyFree(key);
    entity._setKey(key);
    (this._identityIndex ??= new Map()).set(key, entity);
  }

  /**
   * Internal: throw if a live entity already holds `key`. A spawn batch checks
   * it when reserving, long before the key reaches the index.
   * @internal
   */
  _assertKeyFree(key: string): void {
    const existing = this._identityIndex?.get(key);
    if (existing && !existing.isDestroyed) {
      throw new Error(
        `Scene "${this.name}" already has an entity with key "${key}". ` +
          `Destroy it before spawning a duplicate.`,
      );
    }
  }

  /**
   * Internal: put a committed batch's entities in the scene. Keys land here
   * too, so the first `entity:created` subscriber can already find any of
   * them by key.
   * @internal
   */
  _registerBatchEntities(entities: readonly Entity[]): void {
    for (const entity of entities) {
      entity._setScene(this, this.entityCallbacks);
      this.entities.add(entity);
      if (entity.key !== undefined) {
        (this._identityIndex ??= new Map()).set(entity.key, entity);
      }
    }
  }

  /**
   * Internal: announce one committed batch entity. The entity is dormant, so
   * `component:added` joins no query — activation does that.
   * @internal
   */
  _announceBatchEntity(entity: Entity): void {
    this.bus?.emit("entity:created", { entity });
    for (const component of entity.getAll()) {
      this.entityCallbacks.onComponentAdded(
        entity,
        component.constructor as ComponentClass,
      );
    }
  }

  /**
   * Internal: drop entities a spawn batch discarded from the destroy queue.
   * They are already fully torn down, and the end-of-frame flush would run
   * their teardown a second time.
   * @internal
   */
  _dropFromDestroyQueue(entities: ReadonlySet<Entity>): void {
    if (this.destroyQueue.length === 0) return;
    this.destroyQueue = this.destroyQueue.filter(
      (pending) => !entities.has(pending),
    );
  }

  /**
   * Internal: track a pool so the scene can dispose it on exit. Called by the
   * `EntityPool` constructor.
   * @internal
   */
  _registerPool(pool: ScenePool): void {
    (this._pools ??= new Set()).add(pool);
  }

  /**
   * Internal: stop tracking a pool. Called by `EntityPool.dispose`.
   * @internal
   */
  _unregisterPool(pool: ScenePool): void {
    this._pools?.delete(pool);
  }

  /**
   * Add an existing entity to this scene (used by Entity.addChild for auto-scene-membership).
   * @internal
   */
  _addExistingEntity(entity: Entity): void {
    if (this._batch) {
      throw new Error(
        `Entity "${entity.name}" was added to a scene running a spawn batch. ` +
          `The batch can only roll back entities it reserved, so an outside ` +
          `entity cannot join the hierarchy it is building.`,
      );
    }
    entity._setScene(this, this.entityCallbacks);
    this.entities.add(entity);
    this.bus?.emit("entity:created", { entity });
    this._registerExistingComponents(entity);
  }

  private _registerExistingComponents(entity: Entity): void {
    if (entity.has(Component)) this.queryCache?.onComponentAdded(entity);
  }

  /**
   * Move `entity` and its descendants to the end of the entity set, so a
   * pass already iterating the set visits them after the entity that
   * acquired them — the position a fresh spawn gets.
   * @internal
   */
  _reinsert(entity: Entity): void {
    this.entities.delete(entity);
    this.entities.add(entity);
    for (const child of entity.children) this._reinsert(child);
  }

  /**
   * Add an entity to the destroy queue. Called by Entity.destroy().
   * @internal
   */
  _queueDestroy(entity: Entity): void {
    this.destroyQueue.push(entity);
  }

  /**
   * Every entity in the scene, dormant ones included. Teardown walks this
   * set; the lookups below and the query cache return active entities only.
   */
  getEntities(): ReadonlySet<Entity> {
    return this.entities;
  }

  /** Find an active entity by name (first match). */
  findEntity(name: string): Entity | undefined {
    for (const e of this.entities) {
      if (e.name === name && e.isActive) return e;
    }
    return undefined;
  }

  /** Find active entities by tag. */
  findEntitiesByTag(tag: string): Entity[] {
    const result: Entity[] = [];
    for (const e of this.entities) {
      if (e.tags.has(tag) && e.isActive) result.push(e);
    }
    return result;
  }

  /** Find active entities matching a filter. Trait filter narrows the return type. */
  findEntities<T>(
    filter: EntityFilter & { trait: TraitToken<T> },
  ): (Entity & T)[];
  findEntities(filter?: EntityFilter): Entity[];
  findEntities(filter?: EntityFilter): Entity[] {
    if (!filter) {
      const result: Entity[] = [];
      for (const e of this.entities) {
        if (e.isActive) result.push(e);
      }
      return result;
    }
    return filterEntities(this.entities, filter);
  }

  /**
   * Subscribe to scene-level events. Handlers fire for both:
   *   - bubbled events from any entity (via `entity.emit`) — `entity` is the source
   *   - scene-emitted events (via `scene.emit`) — `entity` is `undefined`
   */
  on<T>(
    token: EventToken<T>,
    handler: (data: T, entity?: Entity) => void,
  ): () => void {
    this._entityEventHandlers ??= new Map();
    let handlers = this._entityEventHandlers.get(token.name);
    if (!handlers) {
      handlers = new Set();
      this._entityEventHandlers.set(token.name, handlers);
    }
    handlers.add(handler as (data: never, entity?: Entity) => void);

    return () => {
      handlers.delete(handler as (data: never, entity?: Entity) => void);
    };
  }

  /**
   * Emit a typed event at the scene level. Scene-level `on` handlers fire
   * with `entity = undefined` to indicate there's no emitting entity.
   * Symmetric to `Entity.emit` but for scene-scoped signalling.
   */
  emit(token: EventToken<void>): void;
  emit<T>(token: EventToken<T>, data: T): void;
  emit<T>(token: EventToken<T>, data?: T): void {
    const handlers = this._entityEventHandlers?.get(token.name);
    if (handlers && handlers.size > 0) {
      const boundary = this._context?.tryResolve(ErrorBoundaryKey);
      for (const handler of [...handlers]) {
        const call = handler as (data: unknown, entity?: Entity) => void;
        if (boundary) {
          boundary.wrapCallback(() => call(data, undefined), {
            kind: "Scene event handler",
            scene: this.name,
            event: token.name,
          });
        } else {
          call(data, undefined);
        }
      }
    }

    this._observeTokenEvent(token.name, data, undefined);
  }

  /**
   * Called by Entity.emit() for bubbling entity events to the scene.
   * @internal
   */
  _onEntityEvent(eventName: string, data: unknown, entity: Entity): void {
    const handlers = this._entityEventHandlers?.get(eventName);
    if (handlers && handlers.size > 0) {
      const boundary = this._context?.tryResolve(ErrorBoundaryKey);
      for (const handler of [...handlers]) {
        const call = handler as (data: unknown, entity?: Entity) => void;
        if (boundary) {
          boundary.wrapCallback(() => call(data, entity), {
            kind: "Scene event handler",
            scene: this.name,
            entity: entity.name,
            event: eventName,
          });
        } else {
          call(data, entity);
        }
      }
    }
  }

  /**
   * Observe a token event after its handlers ran: an entity emit after it
   * dispatched locally and bubbled here (`entity` is the source), or a
   * `scene.emit` (`entity` is `undefined`). Tooling only; game code should
   * keep using `on()`. The observer is a callback dispatched outside any
   * wrapped tick, so a throw is attributed here.
   * @internal
   */
  _observeTokenEvent(
    eventName: string,
    data: unknown,
    entity: Entity | undefined,
  ): void {
    const observer = this._tokenEventObserver;
    if (!observer) return;
    const boundary = this._context?.tryResolve(ErrorBoundaryKey);
    if (boundary) {
      boundary.wrapCallback(() => observer(eventName, data, entity), {
        kind: "Scene event observer",
        scene: this.name,
        event: eventName,
        ...(entity ? { entity: entity.name } : {}),
      });
    } else {
      observer(eventName, data, entity);
    }
  }

  // ---- Lifecycle hooks (override in subclasses) ----

  /** Called during asset preloading with progress ratio (0→1). */
  onProgress?(ratio: number): void;

  /** Called when the scene is entered (after preload completes). */
  onEnter?(): void;

  /** Called when the scene is exited (popped or replaced). */
  onExit?(): void;

  /**
   * Called when the scene becomes effectively paused (`isPaused` flips to
   * true), whatever the source: a `pauseBelow` scene pushed on top, a manual
   * `paused = true`, or the manager's `autoPause` while the host is inactive.
   */
  onPause?(): void;

  /**
   * Called when the scene stops being effectively paused (`isPaused` flips
   * to false): the scene above is popped, `paused` is cleared, or the host
   * becomes active again under the manager's `autoPause`.
   */
  onResume?(): void;

  /**
   * Reserved: a subclass that declares `update` fails to compile.
   *
   * The engine's per-frame pass ticks components, so a scene method with this
   * name is dead code. Per-frame scene logic has two homes: a component on an
   * entity the scene spawns, or a process on the queue that
   * `makeSceneScopedQueue()` returns, which lives and dies with the scene.
   *
   * The slot is optional, so the compiler reports the subclass method as not
   * assignable to type `undefined` rather than to type `never`.
   *
   * The hooks above are every hook `Scene` itself declares; `LoadingScene`
   * adds `onLoadError` for a preload that fails.
   */
  declare readonly update?: never;

  /**
   * Reserved: a subclass that declares `fixedUpdate` fails to compile.
   *
   * There is no fixed-step scene hook either, and for the same reason. Both
   * homes above apply: a component on an entity the scene spawns, or a
   * process on the queue that `makeSceneScopedQueue()` returns.
   *
   * The slot is optional, so the compiler reports the subclass method as not
   * assignable to type `undefined` rather than to type `never`.
   */
  declare readonly fixedUpdate?: never;

  // ---- Internal methods ----

  /**
   * Register a scene-scoped service. Plugins call this from their
   * `beforeEnter` hook to expose per-scene state (render tree, physics
   * world, …) resolvable via `Component.use(key)`. It is not for game
   * state: score, lives or a run timer live in a component on a host entity
   * spawned with a `key` and found with `findByKey`.
   *
   * Auto-cleared on scene exit — every key registered here is unregistered
   * after `onExit` runs (and after plugin `afterExit` hooks see them).
   */
  registerScoped<T>(key: ServiceKey<T>, value: T): void {
    this._scopedServices ??= new Map();
    this._scopedServices.set(key.id, value);
  }

  /**
   * Install or clear a tooling-only observer for token events — bubbled
   * entity emits and `scene.emit` alike.
   * @internal
   */
  _setTokenEventObserver(
    observer?: (
      eventName: string,
      data: unknown,
      entity: Entity | undefined,
    ) => void,
  ): void {
    this._tokenEventObserver = observer;
  }

  /**
   * Resolve a scene-scoped service registered via `registerScoped`, or
   * `undefined` if none is registered for this scene. Unlike `use()`, never
   * falls back to engine scope and never throws — the read for systems that
   * iterate scenes (e.g. physics and particles resolving `SceneTimeKey`).
   */
  tryResolveScoped<T>(key: ServiceKey<T>): T | undefined {
    return this._scopedServices?.get(key.id) as T | undefined;
  }

  /**
   * Clear all scene-scoped services. Called by the SceneManager after
   * `afterExit` hooks run, so plugin cleanup code still sees scoped state.
   * @internal
   */
  _clearScopedServices(): void {
    this._scopedServices?.clear();
    this.queryCache = undefined;
  }

  /**
   * Preloading needs the engine services but must not publish entities to
   * live queries. An already entered scene keeps its existing query cache.
   * @internal
   */
  _setContext(
    context: EngineContext,
    mode: "enter" | "preload" = "enter",
  ): void {
    this._context = context;
    if (mode === "enter") this.queryCache = context.tryResolve(QueryCacheKey);
    this.bus = context.tryResolve(EventBusKey) as
      | EventBus<EngineEvents>
      | undefined;

    this.entityCallbacks = {
      onComponentAdded: (entity, cls) => {
        this.queryCache?.onComponentAdded(entity);
        this.bus?.emit("component:added", {
          entity,
          component: entity.get(cls),
        });
      },
      onComponentRemoved: (entity, cls) => {
        this.queryCache?.onComponentRemoved(entity);
        this.bus?.emit("component:removed", { entity, componentClass: cls });
      },
      onEntityActivated: (entity) => {
        this.queryCache?.onEntityActivated(entity);
      },
      onEntityDeactivated: (entity) => {
        this.queryCache?.onEntityDeactivated(entity);
      },
    };
  }

  /**
   * Bind entities spawned before the scene received its context. Wait for
   * entry because preload alone must not publish them to engine queries.
   * @internal
   */
  _bindExistingEntities(): void {
    for (const entity of this.entities) {
      entity._setScene(this, this.entityCallbacks);
      this._registerExistingComponents(entity);
    }
  }

  /**
   * Flush the destroy queue — destroy pending entities.
   * Called by the engine during the endOfFrame phase.
   * @internal
   */
  _flushDestroyQueue(): void {
    for (const entity of this.destroyQueue) {
      this._finalizeEntityDestroy(entity);
    }
    this.destroyQueue.length = 0;
  }

  /**
   * Internal: tear an entity down and take it out of the scene.
   *
   * A spawn batch rolling back passes `announce: false` for entities it never
   * published, and an `onError` handler: its teardown has to finish whatever
   * throws, because the error the caller is waiting for is the one that
   * started the rollback.
   * @internal
   */
  _finalizeEntityDestroy(
    entity: Entity,
    announce = true,
    onError?: (error: unknown) => void,
  ): void {
    const run = isolate(onError);
    entity._performDestroy(onError);
    run(() => this.queryCache?.onEntityDestroyed(entity));
    this.entities.delete(entity);
    if (
      entity.key !== undefined &&
      this._identityIndex?.get(entity.key) === entity
    ) {
      // Only evict if the slot still points to this entity. A same-frame
      // destroy + respawn can replace the map entry before destruction flushes.
      this._identityIndex.delete(entity.key);
    }
    if (announce)
      run(() => this.bus?.emit("entity:destroyed", { entity, scene: this }));
  }

  /**
   * Destroy all entities — used during scene exit. Applies the same destroy
   * contract as `_flushDestroyQueue`: entities are marked destroyed, torn
   * down child-first (a child before its parent, as the flush does),
   * detached from the scene, and `entity:destroyed` is emitted once per
   * entity (including entities queued but not yet flushed). Clears the
   * identity index in bulk; per-entity key removal in `_flushDestroyQueue`
   * is the in-game path.
   * @internal
   */
  _destroyAllEntities(): void {
    // Mark and deactivate everything first, so a component's onDestroy never
    // observes a half-alive sibling: by the time any teardown runs, every
    // entity in the scene already reads isDestroyed === true and isActive
    // === false, the same as an ordinary destroy(). Marking first also
    // settles what pool disposal below does: it finds its members already
    // destroyed, so it tears them down instead of running their release
    // hooks. `_deactivateForDestroy` fires component `onDisable`, which is
    // game code and can throw — that ends the teardown, per the engine's
    // report-rather-than-repair model.
    for (const entity of this.entities) {
      entity._markDestroyed();
      entity._deactivateForDestroy();
    }

    // Pools next: their members are about to be destroyed with the rest of
    // the scene, and a pool that outlived it would hand out dead entities.
    if (this._pools) {
      for (const pool of [...this._pools]) pool.dispose();
      this._pools.clear();
    }

    // Child-first, as the flush is: an entity's children are torn down before
    // it, so a child's `onDestroy` still finds its parent whole (components,
    // world transform) whatever order the entities were spawned in. `seen`
    // guards entities reached both from a parent and from the outer loop, and
    // a cycle `addChild` can form. A throw ends the teardown there.
    //
    // A live Set visits an entity added during this loop — a component
    // `onDestroy` that spawns (a death effect, say) adds one after the
    // marking pass above already ran. Mark and deactivate it here too before
    // tearing it down.
    const seen = new Set<Entity>();
    const tearDown = (entity: Entity): void => {
      if (seen.has(entity)) return;
      seen.add(entity);
      if (!entity.isDestroyed) {
        entity._markDestroyed();
        entity._deactivateForDestroy();
      }
      for (const child of [...entity.children]) tearDown(child);
      entity._performDestroy();
      this.queryCache?.onEntityDestroyed(entity);
      this.bus?.emit("entity:destroyed", { entity, scene: this });
    };
    for (const entity of this.entities) tearDown(entity);
    this.entities.clear();
    this.destroyQueue.length = 0;
    this._entityEventHandlers?.clear();
    this._identityIndex?.clear();
  }
}
