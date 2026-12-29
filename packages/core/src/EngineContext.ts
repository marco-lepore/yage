import type { AssetManager } from "./AssetManager.js";
import type { Engine } from "./Engine.js";
import type { ErrorBoundary } from "./ErrorBoundary.js";
import type { EngineEvents, EventBus } from "./EventBus.js";
import type { GameLoop } from "./GameLoop.js";
import type { Host } from "./Host.js";
import type { Inspector } from "./Inspector.js";
import type { Logger } from "./Logger.js";
import type { ProcessSystem } from "./ProcessSystem.js";
import type { QueryCache } from "./QueryCache.js";
import type { SceneManager } from "./SceneManager.js";
import type { SystemScheduler } from "./SystemScheduler.js";

/** The resolution scope for a service. */
export type ServiceScope = "engine" | "scene";

/** Options passed to `new ServiceKey(id, options)`. */
export interface ServiceKeyOptions {
  /**
   * Declared scope. `"scene"` keys are expected to be registered per-scene
   * via a `beforeEnter` hook; `Component.use` will check scene scope first
   * and warn if it falls back to engine scope.
   * Default: `"engine"`.
   */
  scope?: ServiceScope;
  /**
   * Appended to the error thrown when the key resolves nowhere. Name what
   * provides the service, e.g. the plugin to install.
   */
  missingHint?: string;
}

/**
 * A typed key for service registration and resolution.
 *
 * Keys are identified by their `id` string, not by object identity. A package
 * may re-declare an id for the same service contract to avoid an optional
 * runtime dependency; keep an owner comment beside each repeated declaration.
 */
export class ServiceKey<T> {
  /** Declared scope (engine or scene). Defaults to `"engine"`. */
  readonly scope: ServiceScope;
  /** Appended to the error thrown when the key resolves nowhere. */
  readonly missingHint: string | undefined;

  constructor(
    /** String identifier used for registration and resolution. */
    public readonly id: string,
    options?: ServiceKeyOptions,
  ) {
    this.scope = options?.scope ?? "engine";
    this.missingHint = options?.missingHint;
  }

  /** Phantom field to preserve the generic type. */
  declare readonly _type: T;
}

/**
 * @internal The key's `missingHint` as a sentence to append to a
 * "not registered" error, or an empty string.
 */
export function formatMissingHint(key: ServiceKey<unknown>): string {
  return key.missingHint === undefined ? "" : ` ${key.missingHint}`;
}

/**
 * @internal The error for a scene-scoped key that neither `scene` nor the
 * engine context holds.
 */
export function missingSceneServiceError(
  key: ServiceKey<unknown>,
  sceneName: string,
): Error {
  return new Error(
    `Scene-scoped service "${key.id}" is not registered for scene "${sceneName}". ` +
      `Scene-scoped services are provided by a plugin's beforeEnter hook ` +
      `(e.g. RendererPlugin registers SceneRenderTreeKey). Resolve it from ` +
      `onEnter() or later, and make sure the providing plugin is installed.` +
      formatMissingHint(key),
  );
}

/**
 * The error for a scene-scoped key looked up on the engine context. It leaves
 * out the key's `missingHint`: the scene may well hold the service.
 */
function sceneScopedLookupError(key: ServiceKey<unknown>): Error {
  return new Error(
    `Service "${key.id}" is scene-scoped, so the engine context does not hold it. ` +
      `Resolve it with scene.use(key) or Component.use(key), or with ` +
      `scene.tryResolveScoped(key) when it may be absent.`,
  );
}

/** Dependency injection container for engine services. */
export class EngineContext {
  private services = new Map<string, unknown>();

  /** Register a service. Throws if the key is already registered. */
  register<T>(key: ServiceKey<T>, service: T): void {
    if (this.services.has(key.id)) {
      throw new Error(`Service "${key.id}" is already registered.`);
    }
    this.services.set(key.id, service);
  }

  /**
   * Resolve a service. Throws if not registered. The services a scene holds
   * are not registered here: resolve a key declared with `scope: "scene"`
   * with `Scene.use` or `Component.use`.
   */
  resolve<T>(key: ServiceKey<T>): T {
    if (!this.services.has(key.id)) {
      if (key.scope === "scene") throw sceneScopedLookupError(key);
      throw new Error(
        `Service "${key.id}" is not registered.${formatMissingHint(key)}`,
      );
    }
    return this.services.get(key.id) as T;
  }

  /**
   * Resolve a service, returning undefined if not registered. A key declared
   * with `scope: "scene"` that is not registered here throws, because the
   * scene may hold the service: use `Scene.tryResolveScoped` for it.
   */
  tryResolve<T>(key: ServiceKey<T>): T | undefined {
    if (key.scope === "scene" && !this.services.has(key.id)) {
      throw sceneScopedLookupError(key);
    }
    return this.services.get(key.id) as T | undefined;
  }

  /** Remove a registered service. No-op if not registered. */
  unregister<T>(key: ServiceKey<T>): void {
    this.services.delete(key.id);
  }

  /** Check if a service is registered. */
  has<T>(key: ServiceKey<T>): boolean {
    return this.services.has(key.id);
  }
}

// ---- Well-known service keys ----
// We use type-only imports to avoid circular imports. The generic parameter
// documents the expected service type. Consumers import both the key and the
// type.

/** Key for the Engine instance. */
export const EngineKey = new ServiceKey<Engine>("engine");

/** Key for the EventBus instance. */
export const EventBusKey = new ServiceKey<EventBus<EngineEvents>>("eventBus");

/** Key for the SceneManager instance. */
export const SceneManagerKey = new ServiceKey<SceneManager>("sceneManager");

/** Key for the Logger instance. */
export const LoggerKey = new ServiceKey<Logger>("logger");

/** Key for the Inspector instance. */
export const InspectorKey = new ServiceKey<Inspector>("inspector", {
  missingHint:
    "Install DebugPlugin (@yagejs/debug) or InspectorPlugin (@yagejs/core). " +
    "A plugin that does not depend on either resolves the Inspector in onStart.",
});

/** Key for the QueryCache instance. */
export const QueryCacheKey = new ServiceKey<QueryCache>("queryCache");

/** Key for the ErrorBoundary instance. */
export const ErrorBoundaryKey = new ServiceKey<ErrorBoundary>("errorBoundary");

/** Key for the GameLoop instance. */
export const GameLoopKey = new ServiceKey<GameLoop>("gameLoop");

/** Key for the SystemScheduler instance. */
export const SystemSchedulerKey = new ServiceKey<SystemScheduler>(
  "systemScheduler",
);

/** Key for the ProcessSystem instance. */
export const ProcessSystemKey = new ServiceKey<ProcessSystem>("processSystem");

/** Key for the AssetManager instance. */
export const AssetManagerKey = new ServiceKey<AssetManager>("assetManager");

/** Key for the Host instance. */
export const HostKey = new ServiceKey<Host>("host");
