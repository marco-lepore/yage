import type { Entity } from "./Entity.js";
import type { Scene } from "./Scene.js";
import { ServiceKey } from "./EngineContext.js";

/**
 * Handle returned by a {@link SceneTime} scale or freeze request. Each call
 * owns exactly one request entry; the handle releases that entry and nothing
 * else.
 *
 * A request applies from the next frame, and so does a release. Between the
 * call and that frame the handle already reports the request: `active` is
 * `true` and `remaining` is the full `duration`. After `release()` the handle
 * is inactive at once, while the scale it contributed stays in force until
 * the frame ends.
 */
export interface TimeEffectHandle {
  /**
   * True while the request holds an entry — from the call that made it, before
   * the frame it takes effect in, and including while a newer request in the
   * same channel masks it. Turns false on `release()` or, for timed requests,
   * when the duration expires. An entity-scoped request also turns false when
   * its target's current life ends, including on pool release.
   */
  readonly active: boolean;
  /**
   * The request's real-time duration in seconds, as passed to `for` or
   * `freezeFor`; `null` for a request that lasts until `release()`. `0` for
   * the inactive handle a zero-duration call returns.
   */
  readonly duration: number | null;
  /**
   * Real-time seconds left before the request auto-releases, aged with the
   * request (raw frame time, held while the scene is stack-paused); `null`
   * for an active request that lasts until `release()`. Equal to `duration`
   * until the frame after the one the request takes effect in. `0` once the
   * handle is inactive — released, expired, or its entity's life ended.
   */
  readonly remaining: number | null;
  /**
   * Remove the request. Idempotent. The handle turns inactive at once; the
   * scale changes from the next frame. A request released in the frame it was
   * made in never takes effect. Releasing a masked (non-winning) entry
   * removes it silently without changing the effective scale.
   */
  release(): void;
}

/** Options for {@link SceneTime.scaleBy}. */
export interface SceneTimeScaleOptions {
  /**
   * Real-time duration in seconds after which the request auto-releases,
   * counted from the frame the request takes effect in.
   * Aged on raw frame time — unaffected by any time scaling — but only while
   * the owning scene is active (a stack-paused scene holds its effects).
   * `0` returns an already-inactive handle without adding a request.
   * Omit for a request that lasts until `release()`.
   */
  for?: number;
  /**
   * Channel name. Within a channel the latest active request wins (with
   * show-through: when it ends, the previous still-active request applies
   * again); across channels the winning factors multiply. Omit for an
   * anonymous channel private to this call.
   */
  key?: string;
  /**
   * Entities this request does not apply to. For an excluded entity the
   * request's channel contributes factor 1 to
   * {@link SceneTime.effectiveScaleForUpdates} — the channel's masked older
   * entries do not step in. Exclusion covers component updates, the entity's
   * `ProcessComponent`, and its particle emitters. Physics is NOT excluded:
   * the entity's rigid body still integrates at world speed, and
   * physics-writing components under exclusion push forces at the excluded
   * rate into a slowed world.
   */
  excludeUpdates?: readonly Entity[];
  /** Display-only name for debugging. Defaults to `key`. */
  label?: string;
}

/** Options for {@link SceneTime.freezeFor}. */
export interface SceneTimeFreezeOptions {
  /** Channel name — same semantics as {@link SceneTimeScaleOptions.key}. */
  key?: string;
  /**
   * Entities whose updates continue while this request freezes the scene.
   * Physics remains frozen because the scene has one shared physics world.
   * The exclusion covers the same consumers as
   * {@link SceneTimeScaleOptions.excludeUpdates}.
   */
  excludeUpdates?: readonly Entity[];
  /** Display-only name for debugging. Defaults to `key`. */
  label?: string;
}

/** Options for one entity-scoped time request. */
export interface EntityTimeScaleOptions {
  /**
   * Real-time duration in seconds after which the request auto-releases,
   * counted from the frame the request takes effect in.
   * Omit for a request that lasts until {@link TimeEffectHandle.release}.
   */
  for?: number;
  /** Channel name with the same latest-request-wins behavior as scene requests. */
  key?: string;
  /** Display-only name for debugging. Defaults to `key`. */
  label?: string;
}

/** One scale request. Owned by exactly one handle. */
interface TimeRequest {
  factor: number;
  /** Real-time seconds left, or `null` for until-released requests. */
  remaining: number | null;
  /** Excluded entities and the life generation captured by the request. */
  exclude: Map<Entity, number> | null;
  label: string;
  /**
   * False from the call that made the request until the first `_tick` that
   * sees it. That tick applies the request without aging it.
   */
  applied: boolean;
  released: boolean;
}

interface EntityChannelState {
  generation: number;
  channels: Map<string | symbol, TimeRequest[]>;
}

interface EntityProduct {
  generation: number;
  value: number;
}

const INACTIVE_HANDLE: TimeEffectHandle = Object.freeze({
  active: false,
  duration: 0,
  remaining: 0,
  release(): void {},
});

/**
 * Scene-wide and entity-scoped time-effect arbitration: hitstop, slow motion,
 * freeze frames, and speed-ups that would corrupt each other if every caller
 * wrote base time-scale properties directly.
 *
 * Resolved via the scene-scoped {@link SceneTimeKey}; the engine registers one
 * instance per scene.
 *
 * ```ts
 * const time = this.use(SceneTimeKey);
 * time.freezeFor(0.08);                            // hitstop
 * const slow = time.scaleBy(0.25, { key: "slowmo" }); // bullet time
 * slow.release();
 * ```
 *
 * Composition: each `key` is a channel. Within a channel the latest active
 * request wins (a newer request masks an older still-active one and reveals
 * it again on expiry); across channels the winning factors multiply. A freeze
 * is a ×0 factor, so it dominates arithmetically. `scene.timeScale` stays the
 * game's persistent speed knob — this service reads it as an input and never
 * writes it:
 * `effectiveScale = scene.timeScale × Π(scene channel winners)`. Entity
 * requests multiply into {@link SceneTime.effectiveScaleForUpdates} after the
 * scene result and never affect physics.
 *
 * A request made during a frame applies from the next frame, so every entity
 * sees the same time each frame. The same holds for `release()`, and for a
 * request made between frames or in `onEnter`. The scales this service reports
 * ({@link SceneTime.effectiveScale}, {@link SceneTime.isFrozen},
 * {@link SceneTime.effectiveScaleForUpdates}) are the ones in force for the
 * current frame, so {@link SceneTime.elapsed} and
 * {@link SceneTime.fixedElapsed} always match the time the scene's entities
 * received. A write to `scene.timeScale` follows the same rule: it applies
 * from the next frame. `entity.timeScale` is not part of these scales. The
 * update pipeline reads it once per entity at the start of each pass, so a
 * write takes effect the next time a pass reaches that entity.
 *
 * A scene that resumes partway through a frame (an overlay above it was
 * popped, or `paused` was cleared) starts that frame before its first update,
 * so a request made while it was paused is in force for that update.
 *
 * Request timers start in the frame the request takes effect in. They age on
 * raw frame time, before any systems run, and only
 * while the scene is active — a stack-paused scene holds its effects (note:
 * that means pause-menu time does not consume a hitstop). Effects are
 * transient: they release on scene exit. Games re-issue them after rebuilding
 * a scene from saved domain state.
 */
export class SceneTime {
  private readonly scene: Scene;
  private readonly channels = new Map<string | symbol, TimeRequest[]>();
  private readonly entityChannels = new Map<Entity, EntityChannelState>();
  private elapsedSeconds = 0;
  private fixedElapsedSeconds = 0;
  /**
   * True when the channels changed since the cached products below were
   * computed. `_tick` brings the products up to date at the start of a frame;
   * nothing else does, so the products hold for the whole frame.
   */
  private dirty = false;
  /**
   * `scene.timeScale` as `_tick` read it at the start of the frame. Every
   * scale this service reports uses this value, so a write to
   * `scene.timeScale` applies from the next frame, like a request.
   */
  private sceneScale: number;
  /** Loop frame number `_startFrame` last ran `_tick` for. */
  private startedFrame = -1;
  /** Cached product of channel winners (excludes `scene.timeScale`). */
  private channelProduct = 1;
  /**
   * Per-entity winner products for entities excluded by at least one channel
   * winner (excludes `scene.timeScale`). `null` while nothing is excluded —
   * the unexcluded fast path.
   */
  private exclusionProducts: Map<Entity, EntityProduct> | null = null;
  /** Cached products of entity-scoped channel winners. */
  private entityProducts: Map<Entity, EntityProduct> | null = null;

  constructor(scene: Scene) {
    this.scene = scene;
    this.sceneScale = scene.timeScale;
  }

  /**
   * The scale every non-excluded consumer runs at this frame:
   * `scene.timeScale × Π(channel winners)`. Physics always steps under this
   * full value (exclusions never apply to the shared world). A request made
   * or released during a frame, and a write to `scene.timeScale`, change this
   * value from the next frame.
   */
  get effectiveScale(): number {
    return this.sceneScale * this.channelProduct;
  }

  /**
   * Simulation seconds elapsed in this scene: raw frame time scaled by
   * {@link SceneTime.effectiveScale}, accrued once per rendered frame and only
   * while the scene is active. A stack-paused scene, a `timeScale` of 0, and an
   * active freeze all hold it. Starts at 0 each time the scene is entered and
   * is not saved. {@link SceneTime.fixedElapsed} is the fixed-timestep reading.
   */
  get elapsed(): number {
    return this.elapsedSeconds;
  }

  /**
   * Simulation seconds elapsed in this scene on the fixed timestep: one
   * `fixedTimestep ×` {@link SceneTime.effectiveScale} increment per fixed step
   * the loop runs, accrued only while the scene is active.
   *
   * Stamp a gameplay time from fixed-step code against this reading and compare
   * it there. {@link SceneTime.elapsed} moves with the rendered frame, so the
   * same window spans a different number of simulation steps run to run.
   *
   * Holds under the same conditions as {@link SceneTime.elapsed}: stack pause,
   * a `timeScale` of 0, and an active freeze. Starts at 0 each time the scene
   * is entered and is not saved.
   *
   * This reading and `elapsed` advance on different cadences, so at any moment
   * they can differ by one or more fixed steps in either direction. The loop's
   * fixed-step accumulator is engine-wide: a scene entered mid-run starts
   * counting against the time already in it. A frame that hits
   * `maxFixedStepsPerFrame` leaves its unrun steps for the following frames.
   * Time waiting in the accumulator is converted at the scale in force when its
   * step runs, not at the scale of the frame it arrived in. Stamp and compare
   * against the same reading — subtracting one from the other does not give a
   * meaningful lag.
   *
   * The increment uses the whole-scene {@link SceneTime.effectiveScale}, so it
   * does not follow `entity.timeScale` or an `excludeUpdates` exclusion. An
   * entity running at its own rate should time itself against its
   * `ProcessComponent`, which composes both.
   */
  get fixedElapsed(): number {
    return this.fixedElapsedSeconds;
  }

  /**
   * True while {@link SceneTime.effectiveScale} is 0. A freeze requested
   * during a frame, or a `scene.timeScale` of 0 written during one, reads
   * `true` from the next frame.
   */
  get isFrozen(): boolean {
    return this.effectiveScale === 0;
  }

  /**
   * Display labels of all active scene and entity requests: every request
   * whose handle reports `active`. A request is listed from the call that
   * made it and leaves the list on `release()`, in both cases one frame
   * before the scale changes.
   */
  get activeLabels(): readonly string[] {
    const labels: string[] = [];
    for (const entries of this.channels.values()) {
      for (const entry of entries) labels.push(entry.label);
    }
    for (const [entity, state] of this.entityChannels) {
      if (entity.generation !== state.generation || entity.isDestroyed)
        continue;
      for (const entries of state.channels.values()) {
        for (const entry of entries) labels.push(entry.label);
      }
    }
    return labels;
  }

  /**
   * The scale `entity`'s component updates, `ProcessComponent`, and particle
   * emitters run at: like {@link SceneTime.effectiveScale}, but a scene channel
   * whose winner excludes the entity contributes 1, and entity-scoped channel
   * winners multiply on top. `entity.timeScale` is not included — the update
   * pipeline composes it last. The value holds for the whole frame, like
   * {@link SceneTime.effectiveScale}. A pooled entity's next life starts at
   * the scene's scale even within the frame its previous life ended in.
   */
  effectiveScaleForUpdates(entity: Entity): number {
    const generation = entity.generation;
    const cachedAdjustment = this.exclusionProducts?.get(entity);
    const adjusted =
      cachedAdjustment?.generation === generation
        ? cachedAdjustment.value
        : undefined;
    const cachedEntityProduct = this.entityProducts?.get(entity);
    const entityProduct =
      cachedEntityProduct?.generation === generation
        ? cachedEntityProduct.value
        : 1;
    return this.sceneScale * (adjusted ?? this.channelProduct) * entityProduct;
  }

  /**
   * Add a scale request. `factor` must be finite and > 0 (freezing goes
   * through {@link SceneTime.freezeFor}); factors above 1 speed the scene up
   * — physics catch-up is capped at ~8 sub-steps per frame. The request
   * applies from the next frame.
   */
  scaleBy(factor: number, options?: SceneTimeScaleOptions): TimeEffectHandle {
    if (!Number.isFinite(factor) || factor <= 0) {
      throw new Error(
        `SceneTime.scaleBy: factor must be finite and > 0, got ${factor}. ` +
          `Use freezeFor() to freeze the scene.`,
      );
    }
    const duration = options?.for ?? null;
    if (duration !== null && (!Number.isFinite(duration) || duration < 0)) {
      throw new Error(
        `SceneTime.scaleBy: "for" must be a finite duration >= 0 in seconds, got ${duration}.`,
      );
    }
    const exclude = options?.excludeUpdates?.length
      ? this.captureEntityGenerations(options.excludeUpdates)
      : null;
    return this.addRequest(this.channels, factor, duration, exclude, options);
  }

  /**
   * Freeze the scene (a ×0 factor) for `duration` real-time seconds, starting
   * with the next frame: the frame the call is made in runs to its end at the
   * scale it started with. Returns
   * the same handle shape as `scaleBy` for an early release. Freezes are
   * scene-wide for physics. `excludeUpdates` can keep selected entities'
   * components, processes, and particle emitters running during the freeze.
   */
  freezeFor(
    duration: number,
    options?: SceneTimeFreezeOptions,
  ): TimeEffectHandle {
    if (!Number.isFinite(duration) || duration < 0) {
      throw new Error(
        `SceneTime.freezeFor: duration must be a finite number >= 0 in seconds, got ${duration}.`,
      );
    }
    const exclude = options?.excludeUpdates?.length
      ? this.captureEntityGenerations(options.excludeUpdates)
      : null;
    return this.addRequest(this.channels, 0, duration, exclude, options);
  }

  /**
   * Scale one entity's component updates, `ProcessComponent`, and particle
   * emitters without changing the scene or the entity's rigid body. The
   * request composes with scene requests and the entity's base `timeScale`.
   * It applies from the next frame.
   */
  scaleEntityBy(
    entity: Entity,
    factor: number,
    options?: EntityTimeScaleOptions,
  ): TimeEffectHandle {
    this.assertEntity(entity, "scaleEntityBy");
    if (!Number.isFinite(factor) || factor <= 0) {
      throw new Error(
        `SceneTime.scaleEntityBy: factor must be finite and > 0, got ${factor}. ` +
          `Use freezeEntityFor() to freeze an entity's updates.`,
      );
    }
    const duration = options?.for ?? null;
    this.assertDuration(duration, "SceneTime.scaleEntityBy", '"for"');
    if (duration === 0) return INACTIVE_HANDLE;
    const state = this.getEntityChannels(entity);
    return this.addRequest(
      state.channels,
      factor,
      duration,
      null,
      options,
      () => entity.generation === state.generation && !entity.isDestroyed,
    );
  }

  /**
   * Freeze one entity's component updates, `ProcessComponent`, and particle
   * emitters for a real-time duration, starting with the next frame. The
   * entity's rigid body keeps simulating with the scene's shared physics
   * world.
   */
  freezeEntityFor(
    entity: Entity,
    duration: number,
    options?: Omit<EntityTimeScaleOptions, "for">,
  ): TimeEffectHandle {
    this.assertEntity(entity, "freezeEntityFor");
    this.assertDuration(duration, "SceneTime.freezeEntityFor", "duration");
    if (duration === 0) return INACTIVE_HANDLE;
    const state = this.getEntityChannels(entity);
    return this.addRequest(
      state.channels,
      0,
      duration,
      null,
      options,
      () => entity.generation === state.generation && !entity.isDestroyed,
    );
  }

  private addRequest(
    channels: Map<string | symbol, TimeRequest[]>,
    factor: number,
    duration: number | null,
    exclude: Map<Entity, number> | null,
    options?: { key?: string; label?: string },
    isCurrent: () => boolean = () => true,
  ): TimeEffectHandle {
    if (duration === 0) return INACTIVE_HANDLE;
    const entry: TimeRequest = {
      factor,
      remaining: duration,
      exclude,
      label: options?.label ?? options?.key ?? "anonymous",
      applied: false,
      released: false,
    };
    const channelKey: string | symbol =
      options?.key ?? Symbol("sceneTime.anonymous");
    let entries = channels.get(channelKey);
    if (!entries) {
      entries = [];
      channels.set(channelKey, entries);
    }
    entries.push(entry);
    this.dirty = true;
    const isActive = (): boolean => !entry.released && isCurrent();
    return {
      get active(): boolean {
        return isActive();
      },
      get duration(): number | null {
        return duration;
      },
      get remaining(): number | null {
        if (!isActive()) return 0;
        // An active timed entry has time left: `_tick` releases it at 0, and
        // an entry no `_tick` has seen yet still holds its full duration.
        return entry.remaining;
      },
      release: () => this.removeRequest(channels, channelKey, entry),
    };
  }

  private removeRequest(
    channels: Map<string | symbol, TimeRequest[]>,
    channelKey: string | symbol,
    entry: TimeRequest,
  ): void {
    if (entry.released) return;
    entry.released = true;
    const entries = channels.get(channelKey);
    if (entries) {
      const idx = entries.indexOf(entry);
      if (idx !== -1) entries.splice(idx, 1);
      if (entries.length === 0) channels.delete(channelKey);
    }
    this.removeEmptyEntityChannels(channels);
    this.dirty = true;
  }

  /**
   * Run {@link SceneTime._tick} for loop frame `frame`, once. A second call
   * with the same frame number does nothing, so the engine can ask before
   * every phase and a scene that became active partway through a frame still
   * starts that frame before its first update.
   * @internal
   */
  _startFrame(frame: number, dt: number): void {
    if (this.startedFrame === frame) return;
    this.startedFrame = frame;
    this._tick(dt);
  }

  /**
   * Start a frame: apply the requests and releases made since the previous
   * call, age request timers by raw frame time, read `scene.timeScale`, and
   * advance `elapsed` at the resulting scale. Called by the engine at the start of `earlyUpdate` for
   * each active scene. This is the only place the scales change while the
   * scene runs, so they hold until the next call. A request is not aged by
   * the call that applies it. Masked entries keep aging. Also prunes
   * destroyed entities and ended pooled lives from exclusions.
   * @internal
   */
  _tick(dt: number): void {
    this.tickChannels(this.channels, dt, true);
    for (const [entity, state] of [...this.entityChannels]) {
      if (entity.isDestroyed || entity.generation !== state.generation) {
        this.releaseChannels(state.channels);
        this.entityChannels.delete(entity);
        this.dirty = true;
        continue;
      }
      this.tickChannels(state.channels, dt, false);
      if (state.channels.size === 0) this.entityChannels.delete(entity);
    }
    if (this.dirty) this.recompute();
    this.sceneScale = this.scene.timeScale;

    // Everything that runs this frame reads this scale, so elapsed uses it too.
    this.elapsedSeconds += dt * this.effectiveScale;
  }

  /**
   * Accrue one fixed step of simulation time. Called by the engine once per
   * fixed step for each active scene. Requests apply and their timers age
   * once per frame in `_tick`, never here, so every fixed step of a frame
   * runs at the same scale.
   * @internal
   */
  _tickFixed(fixedDt: number): void {
    this.fixedElapsedSeconds += fixedDt * this.effectiveScale;
  }

  /**
   * Release every request at once, without waiting for a frame. Called by
   * the engine on scene exit.
   * @internal
   */
  _releaseAll(): void {
    this.releaseChannels(this.channels);
    for (const state of this.entityChannels.values()) {
      this.releaseChannels(state.channels);
    }
    this.channels.clear();
    this.entityChannels.clear();
    this.recompute();
  }

  private recompute(): void {
    this.dirty = false;
    let product = 1;
    const winners: TimeRequest[] = [];
    for (const entries of this.channels.values()) {
      const winner = entries[entries.length - 1];
      if (!winner) continue;
      winners.push(winner);
      product *= winner.factor;
    }
    this.channelProduct = product;

    let excluded: Map<Entity, number> | null = null;
    for (const winner of winners) {
      if (!winner.exclude) continue;
      for (const [entity, generation] of winner.exclude) {
        if (entity.isDestroyed || entity.generation !== generation) continue;
        excluded ??= new Map();
        excluded.set(entity, generation);
      }
    }
    if (!excluded) {
      this.exclusionProducts = null;
    } else {
      const products = new Map<Entity, EntityProduct>();
      for (const [entity, generation] of excluded) {
        let entityProduct = 1;
        for (const winner of winners) {
          if (winner.exclude?.get(entity) !== generation) {
            entityProduct *= winner.factor;
          }
        }
        products.set(entity, { generation, value: entityProduct });
      }
      this.exclusionProducts = products;
    }

    const entityProducts = new Map<Entity, EntityProduct>();
    for (const [entity, state] of this.entityChannels) {
      if (entity.isDestroyed || entity.generation !== state.generation)
        continue;
      let entityProduct = 1;
      for (const entries of state.channels.values()) {
        const winner = entries[entries.length - 1];
        if (winner) entityProduct *= winner.factor;
      }
      entityProducts.set(entity, {
        generation: state.generation,
        value: entityProduct,
      });
    }
    this.entityProducts = entityProducts.size > 0 ? entityProducts : null;
  }

  private getEntityChannels(entity: Entity): EntityChannelState {
    let state = this.entityChannels.get(entity);
    if (state && state.generation !== entity.generation) {
      this.releaseChannels(state.channels);
      this.entityChannels.delete(entity);
      this.dirty = true;
      state = undefined;
    }
    if (!state) {
      state = { generation: entity.generation, channels: new Map() };
      this.entityChannels.set(entity, state);
    }
    return state;
  }

  private assertEntity(entity: Entity, method: string): void {
    if (entity.isDestroyed || entity.tryScene !== this.scene) {
      throw new Error(
        `SceneTime.${method}: entity must belong to the owning scene.`,
      );
    }
  }

  private removeEmptyEntityChannels(
    channels: Map<string | symbol, TimeRequest[]>,
  ): void {
    if (channels.size > 0 || channels === this.channels) return;
    for (const [entity, state] of this.entityChannels) {
      if (state.channels === channels) {
        this.entityChannels.delete(entity);
        return;
      }
    }
  }

  private assertDuration(
    duration: number | null,
    method: string,
    label: string,
  ): void {
    if (duration !== null && (!Number.isFinite(duration) || duration < 0)) {
      throw new Error(
        `${method}: ${label} must be a finite duration >= 0 in seconds, got ${duration}.`,
      );
    }
  }

  private tickChannels(
    channels: Map<string | symbol, TimeRequest[]>,
    dt: number,
    pruneExclusions: boolean,
  ): void {
    for (const [channelKey, entries] of [...channels]) {
      for (const entry of [...entries]) {
        if (pruneExclusions && entry.exclude) {
          for (const [excluded, generation] of entry.exclude) {
            if (excluded.isDestroyed || excluded.generation !== generation) {
              entry.exclude.delete(excluded);
              this.dirty = true;
            }
          }
        }
        if (!entry.applied) {
          // The request takes effect this frame; its timer starts here.
          entry.applied = true;
          continue;
        }
        if (entry.remaining !== null) {
          entry.remaining -= dt;
          if (entry.remaining <= 0) {
            entry.released = true;
            const index = entries.indexOf(entry);
            if (index !== -1) entries.splice(index, 1);
            this.dirty = true;
          }
        }
      }
      if (entries.length === 0) channels.delete(channelKey);
    }
  }

  private releaseChannels(channels: Map<string | symbol, TimeRequest[]>): void {
    for (const entries of channels.values()) {
      for (const entry of entries) entry.released = true;
    }
  }

  private captureEntityGenerations(
    entities: readonly Entity[],
  ): Map<Entity, number> {
    return new Map(entities.map((entity) => [entity, entity.generation]));
  }
}

/**
 * Scene-scoped key for the per-scene {@link SceneTime} service. Registered by
 * the engine for every scene; resolve via `Component.use(SceneTimeKey)` /
 * `Scene.use(SceneTimeKey)`, or `scene.tryResolveScoped(SceneTimeKey)` from
 * systems.
 */
export const SceneTimeKey = new ServiceKey<SceneTime>("sceneTime", {
  scope: "scene",
});
