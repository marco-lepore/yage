import type { AssetHandle, AssetLoader } from "./AssetHandle.js";
import { devWarn } from "./internal/dev.js";

/** A loaded asset plus the `data` of the handle whose load produced it. */
interface CacheEntry {
  asset: unknown;
  data: unknown;
}

interface PendingLoad {
  generation: number;
  run: Promise<void>;
}

interface Reservation {
  handle: AssetHandle<unknown>;
  refs: References;
}

interface References {
  /** Successful calls that have not released the asset. */
  owners: number;
  /** Calls still waiting for the rest of their manifest. */
  pending: number;
  /** An explicit unload was deferred because a call was pending. */
  releaseRequested: boolean;
}

/**
 * Orchestrates asset loading across plugin-provided loaders.
 * Core owns the "when" and "what"; plugins own the "how".
 *
 * Loads are **reference-counted** by `type:path`: every handle passed to
 * `loadAll` adds a reference once the whole call has resolved, and `unload`
 * only fires the loader's `unload` once the last reference is released.
 * Without this, two scenes preloading the same asset share one cache
 * entry, so the first `unload` would tear the asset out from under the other —
 * the underlying Pixi `Assets`/`BitmapFont` registries dedupe by key and are
 * not ref-counted, so the destruction would be real. `clear` ignores the
 * counts and frees everything outright.
 *
 * A failed `loadAll` takes no references at all, so its already-loaded
 * siblings stay cached and uncounted: a retry counts each of them once and a
 * single `unload` per handle frees them.
 */
export class AssetManager {
  private loaders = new Map<string, AssetLoader>();
  private cache = new Map<string, CacheEntry>();
  private readonly refCounts = new Map<string, References>();
  private generation = 0;

  /** Paths already warned about, so one authoring mistake warns once. */
  private warnedConflicts = new Set<string>();
  private readonly unloadsInFlight = new Map<string, Promise<void>>();
  private readonly loadsInFlight = new Map<string, PendingLoad>();

  /** @internal A prefetch belongs to the cache generation that loaded it. */
  get _generation(): number {
    return this.generation;
  }

  /** Register a loader for a given asset type. Called by plugins during install(). */
  registerLoader(type: string, loader: AssetLoader): void {
    this.loaders.set(type, loader);
  }

  /** Retrieve a loaded asset. Throws if not loaded. */
  get<T>(handle: AssetHandle<T>): T {
    const key = this.key(handle);
    const entry = this.cache.get(key);
    if (entry === undefined) {
      throw new Error(
        `Asset not loaded: "${handle.path}" (type: ${handle.type})`,
      );
    }
    return entry.asset as T;
  }

  /** Check if an asset is loaded. */
  has(handle: AssetHandle<unknown>): boolean {
    return this.cache.has(this.key(handle));
  }

  /** @internal Release the one reference per distinct key taken by loadAll. */
  async _releaseManifest(
    handles: readonly AssetHandle<unknown>[],
  ): Promise<void> {
    const unique = new Map<string, AssetHandle<unknown>>();
    for (const handle of handles) unique.set(this.key(handle), handle);
    await Promise.all(
      [...unique.values()].map((handle) => this.unload(handle)),
    );
  }

  /**
   * Load all assets, adding a reference to each and loading only the ones not
   * already cached. Reports progress via optional callback (0→1).
   *
   * Every distinct handle in `handles` adds one reference — whether it was
   * freshly loaded or already cached — once every load in the call has
   * resolved, so two scenes preloading the same asset each hold a reference
   * and a single `unload` won't free it under the other. Duplicate handles
   * within one call count once, and a call that rejects counts nothing.
   * Pending calls protect their handles against unload until they settle.
   * Clearing the cache during a load invalidates the call and it rejects.
   *
   * A loader that loads assets of its own — a Tiled map loads its tileset
   * images — holds one reference on each of them for as long as its own
   * entry is cached, and freeing that entry releases them. A map cached by a
   * call that then rejected still owns its images: the `unload` that follows
   * a retry frees both, and so does one `unload` of the uncounted map.
   *
   * A second handle for a path already loaded under a different `data` reuses
   * the first load and warns: the cache is keyed by type and path alone.
   */
  async loadAll(
    handles: readonly AssetHandle<unknown>[],
    onProgress?: (ratio: number) => void,
  ): Promise<void> {
    const batch = new Map<string, Reservation>();
    const generation = this.generation;
    const toLoad: AssetHandle<unknown>[] = [];
    for (const handle of handles) {
      const key = this.key(handle);
      const first = batch.get(key);
      if (first) {
        this.warnOnConflictingData(handle, first.handle.data);
        continue;
      }
      batch.set(key, { handle, refs: this.reserve(key) });
      const entry = this.cache.get(key);
      if (entry) this.warnOnConflictingData(handle, entry.data);
      else toLoad.push(handle);
    }
    let acceptingProgress = true;
    const report = (ratio: number) => {
      if (!acceptingProgress || generation !== this.generation) return;
      try {
        onProgress?.(ratio);
      } catch (error) {
        // Game code failed. Stop slower siblings from reporting and leave
        // teardown to the caller, even if the hook requested a release.
        acceptingProgress = false;
        throw error;
      }
    };
    let loadFailure: { error: unknown } | undefined;
    try {
      if (toLoad.length === 0) {
        report(1);
      } else {
        let done = 0;
        report(0);
        await Promise.all(
          toLoad.map(async (handle) => {
            await this.loadOnce(handle, generation);
            report(++done / toLoad.length);
          }),
        );
      }
      if (generation !== this.generation) {
        throw new Error("AssetManager.loadAll: cache cleared during load.");
      }
      for (const { refs } of batch.values()) refs.owners++;
    } catch (error) {
      if (!acceptingProgress || generation !== this.generation) throw error;
      loadFailure = { error };
    } finally {
      acceptingProgress = false;
      // Only a call still in flight protects these keys. Ending that wait
      // changes accounting alone and invokes no loader or game callbacks.
      for (const [key, { refs }] of batch) {
        refs.pending--;
        if (!refs.pending && !refs.owners && this.refCounts.get(key) === refs) {
          this.refCounts.delete(key);
        }
      }
    }
    if (loadFailure) {
      await this.releaseDeferred(batch);
      throw loadFailure.error;
    }
  }

  /** Protect a handle before another owner or a progress callback releases it. */
  private reserve(key: string): References {
    let refs = this.refCounts.get(key);
    if (!refs) {
      refs = { owners: 0, pending: 0, releaseRequested: false };
      this.refCounts.set(key, refs);
    }
    refs.pending++;
    return refs;
  }

  /** On loader failure, finish releases that waited on this batch. */
  private async releaseDeferred(
    batch: Map<string, Reservation>,
  ): Promise<void> {
    const releases: AssetHandle<unknown>[] = [];
    for (const { handle, refs } of batch.values()) {
      // Keep new siblings cached and uncounted for a retry unless a
      // previous owner explicitly released the asset while we waited.
      if (refs.releaseRequested && !refs.pending && !refs.owners)
        releases.push(handle);
    }
    await Promise.all(releases.map((handle) => this.unload(handle)));
  }

  /**
   * Release one reference to an asset. The loader's `unload` runs and the cache
   * entry is dropped when the last reference has been released and no
   * pending batch needs it. An entry left uncounted by a `loadAll` that rejected is
   * freed by its first `unload`. A no-op for handles that were never loaded.
   * Returns the loader's completion if this release starts asynchronous
   * cleanup. A new load waits for cleanup to complete.
   * Failed cleanup rejects and prevents reloading that path.
   */
  unload(handle: AssetHandle<unknown>): void | Promise<void> {
    const key = this.key(handle);
    const entry = this.cache.get(key);
    if (entry === undefined) return this.unloadsInFlight.get(key);
    const refs = this.refCounts.get(key);
    if (refs) {
      if (refs.owners > 0) refs.owners--;
      if (refs.owners > 0) return;
      if (refs.pending > 0) {
        refs.releaseRequested = true;
        return;
      }
    }
    this.refCounts.delete(key);
    const loader = this.loaders.get(handle.type);
    const unloading = this.trackUnload(
      key,
      loader?.unload?.(handle.path, entry.asset),
    );
    this.cache.delete(key);
    this.warnedConflicts.delete(key);
    return unloading;
  }

  /** Unload every cached asset outright, ignoring reference counts. */
  clear(): void | Promise<void> {
    // Empty the maps before any loader runs. A loader that holds assets of its
    // own — a Tiled map on its tileset images — releases them through
    // `unload` from inside its own `unload`; with the images still cached,
    // that nested call would free an image this loop has already freed.
    const entries = [...this.cache];
    this.generation++;
    this.cache.clear();
    this.refCounts.clear();
    this.warnedConflicts.clear();
    for (const [key, entry] of entries) {
      const [type, ...pathParts] = key.split(":");
      const path = pathParts.join(":");
      this.trackUnload(
        key,
        this.loaders.get(type!)?.unload?.(path, entry.asset),
      );
    }
    if (this.unloadsInFlight.size > 0) {
      return Promise.all(this.unloadsInFlight.values()).then(() => undefined);
    }
  }

  /** Keep failed cleanup terminal for this path, including a subsequent load. */
  private trackUnload(
    key: string,
    result: void | Promise<void>,
  ): void | Promise<void> {
    if (result === undefined) return;
    const pending = result.then(() => {
      this.unloadsInFlight.delete(key);
    });
    this.unloadsInFlight.set(key, pending);
    return pending;
  }

  /**
   * Run a handle's loader, or join the run already in flight for its key. A
   * call that rejects leaves its slower siblings loading, so the retry that
   * follows would otherwise start a second load for one of them: two
   * completions writing one cache slot, and the asset that lost never reaching
   * `unload`.
   */
  private async loadOnce(
    handle: AssetHandle<unknown>,
    generation: number,
  ): Promise<void> {
    if (generation !== this.generation) return;
    const key = this.key(handle);
    const running = this.loadsInFlight.get(key);
    if (running) {
      if (running.generation === generation) return running.run;
      // Wait out a load invalidated by clear(). It must release its result
      // before a new loader may reuse the same underlying registry key.
      // A load failure belongs to the old caller. Failed cleanup remains
      // terminal through unloadsInFlight, as for any other reload.
      const retry = () => this.loadOnce(handle, generation);
      return await running.run.then(retry, retry);
    }
    const loader = this.loaders.get(handle.type);
    if (!loader) {
      throw new Error(
        `No loader registered for asset type "${handle.type}". Missing plugin?`,
      );
    }
    const unloading = this.unloadsInFlight.get(key);
    const loading =
      unloading === undefined
        ? loader.load(handle.path, handle.data)
        : unloading.then(() => {
            if (generation !== this.generation) {
              throw new Error(
                "AssetManager.loadAll: cache cleared during load.",
              );
            }
            return loader.load(handle.path, handle.data);
          });
    const run = loading.then(
      (asset) => {
        this.loadsInFlight.delete(key);
        if (generation !== this.generation) {
          return this.trackUnload(key, loader.unload?.(handle.path, asset));
        }
        this.cache.set(key, { asset, data: handle.data });
      },
      (error: unknown) => {
        this.loadsInFlight.delete(key);
        throw error;
      },
    );
    this.loadsInFlight.set(key, { generation, run });
    return run;
  }

  private key(handle: AssetHandle<unknown>): string {
    return `${handle.type}:${handle.path}`;
  }

  /**
   * Warn when a handle declares different loader `data` than the load that
   * serves it — the cache entry, or the first declaration in the same
   * `loadAll` call. One path under one type is one entry, so the
   * second declaration's `data` never reaches a loader — usually a typo or a
   * copied line rather than a deliberate second variant.
   */
  private warnOnConflictingData(
    handle: AssetHandle<unknown>,
    loadedData: unknown,
  ): void {
    // The common case is the same handle constant declared by two scenes.
    if (Object.is(loadedData, handle.data)) return;
    const loaded = describeData(loadedData);
    const declared = describeData(handle.data);
    if (loaded === declared) return;
    const key = this.key(handle);
    if (this.warnedConflicts.has(key)) return;
    this.warnedConflicts.add(key);
    devWarn(
      `AssetManager: "${handle.path}" (type: ${handle.type}) was loaded with ` +
        `${loaded} and is declared again with ${declared}. The first load ` +
        "wins and the second declaration's options are ignored — load one " +
        "path under one set of options.",
    );
  }
}

/**
 * Loader `data` as a comparable, readable string. Object keys are sorted so
 * two declarations that differ only in the order they were written compare
 * equal; every shipped `data` is a plain object of primitives.
 */
function describeData(value: unknown): string {
  if (value === undefined) return "no options";
  try {
    return (
      JSON.stringify(value, (_key, val: unknown) => {
        if (typeof val !== "object" || val === null || Array.isArray(val)) {
          return val;
        }
        const sorted: Record<string, unknown> = {};
        for (const name of Object.keys(val as Record<string, unknown>).sort()) {
          sorted[name] = (val as Record<string, unknown>)[name];
        }
        return sorted;
      }) ?? String(value)
    );
  } catch {
    // A custom loader may put anything on a handle; a diagnostic must not be
    // the thing that breaks the load.
    return "options that cannot be printed";
  }
}
