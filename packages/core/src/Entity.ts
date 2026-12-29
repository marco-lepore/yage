import type { Component } from "./Component.js";
import type { ComponentClass } from "./types.js";
import type { EventToken } from "./EventToken.js";
import type { Blueprint } from "./Blueprint.js";
import type { Scene, SpawnOptions, ClassSpawnArgs } from "./Scene.js";
import { TRAITS_KEY, entityClassHasTrait, type TraitToken } from "./Trait.js";
import { Transform } from "./Transform.js";
import { ErrorBoundaryKey } from "./EngineContext.js";
import {
  DEAD_ENTITY_HANDLE,
  _createEntityHandle,
  type EntityHandle,
} from "./EntityHandle.js";
import { devWarn } from "./internal/dev.js";
import { isolate } from "./internal/isolate.js";

/**
 * The pool side of member ownership, kept structural so `Entity` does not
 * depend on `EntityPool`.
 */
interface EntityPoolOwner {
  _releaseMember(member: Entity): void;
  _isLeased(member: Entity): boolean;
}

/**
 * The `entity.add()` error for a second component of one class: what core
 * knows (a child entity; a subclass only for a self-updating component), plus
 * the class's own `duplicateHint`.
 */
function duplicateComponentMessage(
  entityName: string,
  cls: ComponentClass,
): string {
  const hint = (cls as typeof Component).duplicateHint;
  return (
    `Entity "${entityName}" already has component ${cls.name}. ` +
    `An entity holds one component per class; give the second one its own ` +
    `child entity (entity.spawnChild(name)).` +
    (hint ? ` ${hint}` : "") +
    ` A subclass (class Extra${cls.name} extends ${cls.name} {}) can sit ` +
    `beside it only if the component runs its own update: a system that ` +
    `looks the component up by its class finds the base instance, not the ` +
    `subclass.`
  );
}

/** Auto-incrementing entity ID counter. */
let nextEntityId = 1;

/** Shared empty set returned by `children` when no children exist. */
const EMPTY_CHILDREN: ReadonlySet<Entity> = new Set();

/** The `addChild` / `spawnChild` error for a name a live child already holds. */
function duplicateChildNameMessage(entityName: string, name: string): string {
  return (
    `Entity "${entityName}" already has a live child named "${name}". ` +
    `A name holds one child. For children spawned repeatedly, omit the name ` +
    `(spawnChild(Class, params)) and keep the returned reference; to reuse ` +
    `the name, destroy() or removeChild() the current holder first.`
  );
}

/** Shared empty list returned by `getAll(cls)` when nothing is assignable. */
const EMPTY_COMPONENTS: readonly Component[] = Object.freeze([]);

/** Memoised prototype chains, keyed on the concrete component class. */
const classChains = new WeakMap<ComponentClass, readonly ComponentClass[]>();

/**
 * The classes a component of `cls` is findable under: `cls` itself, then each
 * base up to and including `Component`. Most-derived first.
 */
function classChain(cls: ComponentClass): readonly ComponentClass[] {
  const cached = classChains.get(cls);
  if (cached) return cached;
  const chain: ComponentClass[] = [];
  let current: unknown = cls;
  while (typeof current === "function" && current !== Function.prototype) {
    chain.push(current as ComponentClass);
    current = Object.getPrototypeOf(current);
  }
  classChains.set(cls, chain);
  return chain;
}

/** Reset the entity ID counter. Exposed for testing only. */
export function _resetEntityIdCounter(): void {
  nextEntityId = 1;
}

/**
 * Callback interface for notifying external systems (QueryCache, EventBus)
 * about entity component changes. Injected by Scene.
 */
export interface EntityCallbacks {
  onComponentAdded(entity: Entity, componentClass: ComponentClass): void;
  onComponentRemoved(entity: Entity, componentClass: ComponentClass): void;
  onEntityActivated(entity: Entity): void;
  onEntityDeactivated(entity: Entity): void;
}

/**
 * An entity is a named container of components with O(1) lookups by type.
 */
export class Entity {
  static [TRAITS_KEY]: Set<symbol> = new Set();
  /** Unique auto-incrementing ID. */
  readonly id: number;
  /** Display name for debugging. */
  readonly name: string;
  /** Tags for group queries. */
  readonly tags: Set<string>;
  /**
   * Stable identity key, scene-scoped. Set at spawn-time when
   * `options.key` is passed to `scene.spawn` / `entity.spawnChild`;
   * `undefined` otherwise. Used with `scene.findByKey` and as a stable
   * id in reactive stores (e.g. a `createSet<string>()` persisted under `"world.opened"`).
   */
  readonly key?: string;

  /**
   * Per-entity time-scale multiplier. Mirrors {@link Scene.timeScale} but
   * scoped to this single entity: the engine composes the delta time passed
   * to this entity's components (and its `ProcessComponent`, particle
   * emitters) as `dt * scene.timeScale * entity.timeScale`. `1` = normal
   * speed, `0.5` = half speed, `0` = frozen, `2` = double speed.
   *
   * The engine reads the field once per entity at the start of each pass
   * that updates it: component `update`, component `fixedUpdate`, the
   * entity's `ProcessComponent`, and its particle emitters. A write takes
   * effect the next time a pass reaches the entity. A component that writes
   * `this.entity.timeScale` in `update` does not change the `dt` of the
   * entity's other components in that pass; they get the new value from the
   * next one.
   *
   * Physics is deliberately NOT affected: `PhysicsSystem` steps a single
   * shared Rapier world per scene under `scene.timeScale` only, so a
   * rigid-body entity's simulation cannot be individually slowed or sped up
   * via this field. Use a kinematic body or scale velocities manually if you
   * need per-body time control.
   *
   * Must be a finite number >= 0; any other value throws at the write.
   */
  get timeScale(): number {
    return this._timeScale;
  }
  set timeScale(value: number) {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(
        `Entity.timeScale: must be a finite number >= 0, got ${value}.`,
      );
    }
    this._timeScale = value;
  }
  private _timeScale = 1;

  /**
   * Reserved: a subclass that declares `update` fails to compile.
   *
   * The engine's per-frame pass ticks the components an entity holds, so an
   * entity method with this name is dead code. Per-frame logic belongs in a
   * component added to the entity, or in a process on the queue that
   * `makeSceneScopedQueue()` returns when the work outlives a single entity.
   *
   * The slot is optional, so the compiler reports the subclass method as not
   * assignable to type `undefined` rather than to type `never`.
   */
  declare readonly update?: never;

  /**
   * Reserved: a subclass that declares `fixedUpdate` fails to compile.
   *
   * There is no fixed-step entity hook either, and for the same reason. Both
   * homes above apply: a component added to the entity, or a process on the
   * queue that `makeSceneScopedQueue()` returns when the work outlives a
   * single entity.
   *
   * The slot is optional, so the compiler reports the subclass method as not
   * assignable to type `undefined` rather than to type `never`.
   */
  declare readonly fixedUpdate?: never;

  /**
   * Reserved: a subclass that declares `onAdd` fails to compile.
   *
   * `onAdd` is a component hook, called when a component is added to an
   * entity; nothing calls it on an entity. Put the work in `setup()`, or in
   * the `onAdd` of a component the entity adds.
   */
  declare readonly onAdd?: never;

  /**
   * Reserved: a subclass that declares `onEnable` fails to compile.
   *
   * `onEnable` is a component hook; nothing calls it on an entity. To react
   * to the entity being activated, put the work in the `onEnable` of a
   * component the entity holds: it fires when the entity becomes active.
   */
  declare readonly onEnable?: never;

  /**
   * Reserved: a subclass that declares `onDisable` fails to compile.
   *
   * `onDisable` is a component hook; nothing calls it on an entity. Put the
   * work in the `onDisable` of a component the entity holds: it fires when
   * the entity is deactivated or destroyed.
   */
  declare readonly onDisable?: never;

  private components = new Map<ComponentClass, Component>();
  /**
   * Ancestor index: every class in a component's prototype chain maps to the
   * components assignable to it, in add order. Lists are replaced rather than
   * mutated on removal, so a walk in flight finishes over the old list.
   */
  private byClass = new Map<ComponentClass, Component[]>();
  /**
   * Components sorted for the update pass, ascending `updatePriority` with
   * ties in add order. Built lazily, and only once a component leaves the
   * default priority; until then the map's own add order is the update order
   * and the update pass iterates the map directly.
   */
  private _updateOrder: Component[] | null = null;
  private _hasUpdatePriorities = false;
  private _destroyed = false;
  /**
   * Internal: true while a spawn batch has reserved this entity and not yet
   * run its `setup()`. Teardown skips `onDestroy` for an entity never built.
   * @internal
   */
  _setupPending = false;
  private _generation = 0;
  private _pooled = false;
  private _pool: EntityPoolOwner | null = null;
  private _activeSelf = true;
  /** Cached `activeSelf && every ancestor's activeSelf`, kept current by `_applyActive`. */
  private _activeInHierarchy = true;
  private _scene: Scene | null = null;
  private callbacks: EntityCallbacks | null = null;
  private _eventHandlers?: Map<string, Set<(data: never) => void>>;
  private _parent: Entity | null = null;
  /** Every child, named or not. The one record of who the children are. */
  private _children: Set<Entity> | null = null;
  /**
   * Named children by name, for `getChild` / `tryGetChild`. Follows
   * `_children`: `addChild` writes an entry, `_detachFromParent` (which
   * `removeChild` goes through) deletes it, and `_performDestroy` empties
   * both together.
   */
  private _childNames: Map<string, Entity> | null = null;
  /** The name this entity holds under `_parent`, if it was given one. */
  private _childName: string | undefined = undefined;

  constructor(name?: string, tags?: Iterable<string>) {
    this.id = nextEntityId++;
    this.name = name ?? new.target.name ?? "Entity";
    this.tags = new Set(tags);
  }

  /**
   * The scene this entity belongs to. Throws if the entity is not attached
   * to a scene — which in practice only happens before `scene.spawn` /
   * `addChild` wires it up, or after the entity is destroyed (end-of-frame
   * flush after `destroy()`, or scene teardown on exit). Inside lifecycle
   * methods (`setup`, component `onAdd`, `update`, and component
   * `onDestroy` during destruction) this is always safe to access.
   *
   * For the rare case where you genuinely need to inspect whether an
   * entity has a scene (e.g. defensive code in systems iterating a query
   * result), use `tryScene` instead.
   */
  get scene(): Scene {
    if (!this._scene) {
      throw new Error(
        `Entity "${this.name}" is not attached to a scene. Use \`tryScene\` if you need to check.`,
      );
    }
    return this._scene;
  }

  /** The scene this entity belongs to, or `null` if detached. */
  get tryScene(): Scene | null {
    return this._scene;
  }

  /**
   * True once the entity is dead — after `destroy()` is called, or once its
   * scene starts tearing it down on scene exit.
   */
  get isDestroyed(): boolean {
    return this._destroyed;
  }

  /** True while an {@link EntityPool} owns this entity. */
  get isPooled(): boolean {
    return this._pooled;
  }

  /**
   * Which life of this entity is current. An {@link EntityPool} member is
   * reused, so one object serves many lives; the counter moves on whenever a
   * life ends, by release or by destruction. {@link handle} compares against
   * it. Compare for equality only — a destruction cascade can advance it more
   * than once, so it does not count lives. Written by the engine only.
   */
  get generation(): number {
    return this._generation;
  }

  /**
   * Capture a reference that expires with this entity's current life, read
   * back through `.current`.
   *
   * ```ts
   * class Turret extends Entity {
   *   private target?: EntityHandle<Enemy>;
   *
   *   onSpotted(enemy: Enemy) { this.target = enemy.handle(); }
   *
   *   update() {
   *     const enemy = this.target?.current;   // undefined once that enemy is gone
   *     if (enemy) this.aimAt(enemy);
   *   }
   * }
   * ```
   *
   * Take a handle whenever pooled entities are involved — a member can be
   * retired from anywhere, so a stored plain reference goes stale silently.
   * A plain reference is fine for entities that live as long as the scene,
   * or when the code storing the reference also controls when the entity
   * goes away.
   *
   * A handle taken outside a live life never resolves: on a pool member (or
   * an entity under one) whose pool is not currently lending it out, or on
   * an entity that is destroyed or sits under a destroyed ancestor. In all
   * of those the caller is holding a reference from a life that is already
   * over.
   */
  handle(): EntityHandle<this> {
    if (Entity.lifeAlreadyOver(this)) {
      devWarn(
        `entity.handle() on "${this.name}" was taken outside a live life — the entity is ` +
          `destroyed, mid-teardown, or parked in its pool. The handle is dead on arrival — ` +
          `take one during the life you mean to track.`,
      );
      return DEAD_ENTITY_HANDLE;
    }
    return _createEntityHandle(this, this._generation);
  }

  /**
   * Is there no live life to hand out? True once the entity or an ancestor
   * is destroyed — a destroyed ancestor means this subtree is mid-teardown,
   * or was abandoned when a teardown hook threw — and for a pool member (or
   * an entity under one) whose pool is not currently lending it out.
   */
  private static lifeAlreadyOver(entity: Entity): boolean {
    for (let e: Entity | null = entity; e; e = e._parent) {
      if (e._destroyed) return true;
      const pool = e._pool;
      if (pool) return !pool._isLeased(e);
    }
    return false;
  }

  /** @internal The nearest pool member owns this entity's lease. */
  get _leaseOwner(): Entity | null {
    if (this._pool) return this;
    for (let parent = this._parent; parent; parent = parent._parent) {
      if (parent._pool) return parent;
    }
    return null;
  }

  /**
   * Internal: mark the entity as a pool member. Called by `EntityPool` when
   * it constructs one.
   * @internal
   */
  _markPooled(owner: EntityPoolOwner): void {
    this._pooled = true;
    this._pool = owner;
  }

  /**
   * This entity's own activeness bit — what `setActive` last wrote. An entity
   * whose `activeSelf` is `true` can still be dormant, if an ancestor is not.
   * Use {@link isActive} for the state the engine acts on.
   */
  get activeSelf(): boolean {
    return this._activeSelf;
  }

  /**
   * Whether the entity is active: its own `activeSelf` and every ancestor's.
   * A dormant entity keeps all of its components and its place in
   * `scene.getEntities()`, but drops out of queries, `findEntity`,
   * `findEntitiesByTag` and `findEntities`, and its components stop updating.
   */
  get isActive(): boolean {
    return this._activeInHierarchy;
  }

  /**
   * Turn the entity on or off without destroying it. Descendants follow: a
   * child of a dormant entity is dormant whatever its own `activeSelf` says.
   *
   * Components whose effective enabled-ness flips get `onDisable` /
   * `onEnable`. Per-component `enabled` flags are left alone, so a component
   * you disabled by hand stays disabled after the entity comes back.
   *
   * ```ts
   * bullet.setActive(false);                    // hidden, updates skipped
   * bullet.get(Transform).setPosition(x, y);
   * bullet.setActive(true);                     // back in play, no respawn
   * ```
   *
   * An entity with a `RigidBodyComponent` must be moved through
   * `rb.setPosition(x, y)` instead — physics owns the transform of a dynamic
   * body and overwrites a direct `Transform` write on the next frame.
   */
  setActive(active: boolean): void {
    if (this._activeSelf === active) return;
    this._activeSelf = active;
    this._resyncActive();
  }

  /**
   * The parent entity, or null if this is a root entity. A child created by
   * {@link Entity.spawnChild} reads `null` until that call returns, so its
   * `setup()` cannot reach the parent through it.
   */
  get parent(): Entity | null {
    return this._parent;
  }

  /**
   * The name this entity was given as a child (`parent.getChild(name)` finds
   * it), or `undefined` for an unnamed child and for an entity with no
   * parent. Read-only; for debugging and inspection.
   */
  get childName(): string | undefined {
    return this._childName;
  }

  /**
   * Every child, named and unnamed, as a read-only set. Empty when there are
   * none. Look a named child up with `getChild` / `tryGetChild`.
   */
  get children(): ReadonlySet<Entity> {
    return this._children ?? EMPTY_CHILDREN;
  }

  /**
   * Add a child entity, with or without a name. Auto-adds to parent's scene
   * if not already in one; a child that belongs to a different scene is
   * rejected.
   *
   * A name is for a child you look up later with `getChild(name)`, and holds
   * one live child at a time. Omit it for children added repeatedly: an
   * unnamed child follows the parent's transform and activeness and is
   * destroyed with it like any other, and is reached through the reference
   * you keep or through `children`.
   */
  addChild(name: string, child: Entity): void;
  addChild(child: Entity): void;
  addChild(nameOrChild: string | Entity, maybeChild?: Entity): void {
    const name = typeof nameOrChild === "string" ? nameOrChild : undefined;
    const child =
      typeof nameOrChild === "string" ? (maybeChild as Entity) : nameOrChild;
    if (child === this) {
      throw new Error(`Entity "${this.name}" cannot be a child of itself.`);
    }
    // Destruction is deferred, so a destroyed parent is still reachable until
    // the end-of-frame flush. Its cascade has already run, so a child attached
    // now would never be destroyed with it and would outlive it in the scene.
    if (this._destroyed) {
      throw new Error(
        `Entity "${this.name}" is destroyed and cannot take a child.`,
      );
    }
    if (child._parent) {
      throw new Error(
        `Entity "${child.name}" already has a parent ("${child._parent.name}"). Remove it first.`,
      );
    }
    // A child's events bubble to its own scene and that scene's teardown
    // destroys it, so a parent in another scene would never receive its
    // events and would not tear it down.
    if (this._scene && child._scene && child._scene !== this._scene) {
      throw new Error(
        `Entity "${child.name}" belongs to scene "${child._scene.name}" and cannot be a child of "${this.name}" in scene "${this._scene.name}". Spawn it in this scene (entity.spawnChild) instead.`,
      );
    }
    if (name !== undefined) {
      this._evictDestroyedChild(name);
      if (this._childNames?.has(name)) {
        throw new Error(duplicateChildNameMessage(this.name, name));
      }
      (this._childNames ??= new Map()).set(name, child);
    }
    child._parent = this;
    child._childName = name;
    (this._children ??= new Set()).add(child);

    // Mark child transform dirty so world values recompute with new parent
    child.tryGet(Transform)?._markDirty();

    // Auto-add to parent's scene
    if (this._scene && !child._scene) {
      this._scene._addExistingEntity(child);
    }

    // The subtree inherits the new parent's activeness.
    child._resyncActive();
  }

  /**
   * Spawn a new entity in this entity's scene and add it as a child.
   * Combines `scene.spawn(...)` + `this.addChild(...)` in one call —
   * the idiomatic way to compose entity trees (logical root + visual body
   * + UI sibling + ...).
   *
   * Mirrors the overload shape of `Scene.spawn`: pass an Entity subclass
   * (with optional setup params), a `Blueprint`, or omit for an anonymous
   * base Entity.
   *
   * Lead with a name when the child is looked up later with
   * `getChild(name)`; a name holds one live child at a time. Leave the name
   * out for children spawned repeatedly (rows, sparks, markers) and keep the
   * returned reference. A child spawned with no class takes its entity name
   * from the child name, so without one it is named "Entity".
   *
   * The parent link is made after the child is built: `child.parent` is
   * `null` for the whole of its `setup()`, including the `onAdd()` of every
   * component that setup adds, and holds the parent once this call
   * returns. Pass the parent as a setup param when the child
   * needs it. To have `setup()` read `this.parent`, reserve both entities in
   * a `scene.spawnBatch` and call `batch.addChild` before `batch.setup`.
   *
   * ```ts
   * this.spawnChild("body", EnemyBody, { color: 0xff6b6b });
   * this.spawnChild("hp", EnemyHealthBar);
   * for (const slot of slots) this.spawnChild(SlotIcon, { slot });
   * ```
   */
  spawnChild(options?: SpawnOptions): Entity;
  spawnChild<E extends Entity>(
    Class: new () => E,
    ...rest: ClassSpawnArgs<E>
  ): E;
  spawnChild(name: string, options?: SpawnOptions): Entity;
  spawnChild<E extends Entity>(
    name: string,
    Class: new () => E,
    ...rest: ClassSpawnArgs<E>
  ): E;
  /** @deprecated Use an Entity subclass with `setup()`. */
  spawnChild<P>(
    name: string,
    blueprint: Blueprint<P>,
    params: P,
    options?: SpawnOptions,
  ): Entity;
  /** @deprecated Use an Entity subclass with `setup()`. */
  spawnChild(
    name: string,
    blueprint: Blueprint<void>,
    options?: SpawnOptions,
  ): Entity;
  spawnChild(...args: unknown[]): Entity {
    // A string in the first slot is the child's name; anything else starts
    // the spawn arguments of an unnamed child.
    const name = typeof args[0] === "string" ? args[0] : undefined;
    const [classOrBlueprintOrOptions, paramsOrOptions, maybeOptions] = (
      name === undefined ? args : args.slice(1)
    ) as [
      ((new () => Entity) | Blueprint<unknown> | SpawnOptions)?,
      unknown?,
      SpawnOptions?,
    ];
    if (
      name === undefined &&
      typeof classOrBlueprintOrOptions === "object" &&
      "build" in classOrBlueprintOrOptions
    ) {
      throw new Error(
        `Entity "${this.name}": spawnChild(blueprint) needs a child name. ` +
          `A blueprint child is spawned as spawnChild(name, blueprint, ` +
          `params); the unnamed form takes an Entity subclass ` +
          `(spawnChild(Class, params)).`,
      );
    }
    const scene = this.scene;
    // Validate before spawning so we don't leave an orphan entity in the
    // scene if addChild would reject the name. addChild also throws on
    // these, but by then the spawn side-effects (scene.entities insert,
    // `entity:created` emit, setup() / blueprint.build()) have all run.
    if (this._destroyed) {
      throw new Error(
        `Entity "${this.name}" is destroyed and cannot spawn a child.`,
      );
    }
    if (name !== undefined) {
      this._evictDestroyedChild(name);
      if (this._childNames?.has(name)) {
        throw new Error(duplicateChildNameMessage(this.name, name));
      }
    }
    // The public overloads above keep callsites type-safe. The
    // implementation signature is intentionally loose so it can funnel
    // into `Scene.spawn`'s matching overloads without per-variant
    // branches. When no class/blueprint is provided, forward `name` as
    // the entity's own name so `child.name` matches the child's name.
    // Spawning runs `setup()` before `addChild` links the parent, so a child of
    // a dormant parent would otherwise be active for that window and fire
    // enable hooks the link immediately undoes. Hold it inert instead and let
    // `addChild`'s resync settle the subtree once.
    const inert = !this._activeInHierarchy;
    if (inert) scene._spawnInert = true;
    // Marks this one spawn as a child creation. A batch rejects every other
    // spawn while it is open, and a child joins it instead.
    scene._childSpawn = name === undefined ? "unnamed" : "named";
    let child: Entity;
    try {
      if (classOrBlueprintOrOptions === undefined) {
        child = scene.spawn(name);
      } else if (
        typeof classOrBlueprintOrOptions === "object" &&
        !("build" in classOrBlueprintOrOptions)
      ) {
        // spawnChild(options) / spawnChild(name, options)
        child = scene.spawn(name, classOrBlueprintOrOptions as SpawnOptions);
      } else {
        child = (
          scene.spawn as (a?: unknown, b?: unknown, c?: unknown) => Entity
        )(classOrBlueprintOrOptions, paramsOrOptions, maybeOptions);
      }
    } finally {
      if (inert) scene._spawnInert = false;
      scene._childSpawn = false;
    }
    if (name === undefined) this.addChild(child);
    else this.addChild(name, child);
    return child;
  }

  /**
   * Free `name` when its holder is already destroyed. Destruction is deferred,
   * so a destroyed child stays a child until the end-of-frame flush; a
   * spawn or add under the same name in that window replaces it. The
   * destroyed child is detached here, so its world transform reads as local
   * until the flush tears it down.
   */
  private _evictDestroyedChild(name: string): void {
    const holder = this._childNames?.get(name);
    if (holder?._destroyed) holder._detachFromParent();
  }

  /**
   * Remove a child, by name or by reference. Returns the detached entity,
   * which stays in the scene with no parent. Throws when the name holds no
   * child, or the entity is not a child of this one.
   */
  removeChild(nameOrChild: string | Entity): Entity {
    let child: Entity | undefined;
    if (typeof nameOrChild === "string") {
      child = this._childNames?.get(nameOrChild);
      if (!child) {
        throw new Error(
          `Entity "${this.name}" has no child named "${nameOrChild}".`,
        );
      }
    } else {
      child = nameOrChild;
      if (!this._children?.has(child)) {
        throw new Error(
          `Entity "${child.name}" is not a child of "${this.name}", so it ` +
            `cannot be removed from it.`,
        );
      }
    }
    // Clears the link and marks the transform dirty, so world values
    // recompute without the parent.
    child._detachFromParent();

    // Detached from a dormant parent, the subtree goes by its own bits again.
    child._resyncActive();

    return child;
  }

  /** Get a named child. Throws if no child holds the name. */
  getChild(name: string): Entity {
    const child = this._childNames?.get(name);
    if (!child) {
      throw new Error(`Entity "${this.name}" has no child named "${name}".`);
    }
    return child;
  }

  /** Get a named child, or undefined if no child holds the name. */
  tryGetChild(name: string): Entity | undefined {
    return this._childNames?.get(name);
  }

  /**
   * Add a component instance. Returns the component for chaining.
   *
   * An entity holds one component per exact class, so a second instance of
   * the same class throws. The error says to give the second one its own
   * child entity, adds the class's `static duplicateHint` when it has one,
   * and notes that a subclass beside the base only works for a component
   * that runs its own update: a system that looks a component up by its
   * class finds the base instance, not the subclass.
   */
  add<C extends Component>(component: C): C {
    const cls = component.constructor as ComponentClass;
    if (this.components.has(cls)) {
      throw new Error(duplicateComponentMessage(this.name, cls));
    }
    if (component._isTornDown()) {
      throw new Error(
        `Component ${cls.name} was already removed or destroyed once and cannot be re-attached. ` +
          `Components are terminal — create a new instance instead.`,
      );
    }
    if (component.entity) {
      throw new Error(
        `Component ${cls.name} already belongs to entity "${component.entity.name}" and cannot be added to "${this.name}". Create a new instance.`,
      );
    }
    component.entity = this;
    this.components.set(cls, component);
    for (const ancestor of classChain(cls)) {
      const list = this.byClass.get(ancestor);
      if (list) list.push(component);
      else this.byClass.set(ancestor, [component]);
    }
    this._invalidateUpdateOrder(component);
    if (component instanceof Transform) component._markDirty(true);
    // `onAdd` is where a component validates its dependencies, so this is a
    // throw site the game hits often while it is being written. Attribute it
    // to the component, the way `onEnable` and `update` are attributed.
    const onAdd = component.onAdd;
    if (onAdd) component._callHook(onAdd);
    this.callbacks?.onComponentAdded(this, cls);
    component._refreshEnabled();
    return component;
  }

  /**
   * Get a component by class. An exact match wins; otherwise the single
   * component assignable to `cls` is returned. Throws when nothing matches,
   * and when several components are assignable to `cls` — use
   * {@link Entity.getAll} for that case.
   */
  get<C extends Component>(cls: ComponentClass<C>): C {
    const comp = this.tryGet(cls);
    if (!comp) {
      throw new Error(
        `Entity "${this.name}" does not have component ${cls.name}.`,
      );
    }
    return comp;
  }

  /**
   * Get a component by class, or `undefined` if none matches. An exact match
   * wins; otherwise the single component assignable to `cls` is returned.
   * Throws when several are assignable — use {@link Entity.getAll} instead.
   */
  tryGet<C extends Component>(cls: ComponentClass<C>): C | undefined {
    const exact = this.components.get(cls);
    if (exact) return exact as C;
    const list = this.byClass.get(cls);
    if (!list || list.length === 0) return undefined;
    if (list.length > 1) {
      const names = list.map((c) => c.constructor.name).join(", ");
      throw new Error(
        `Entity "${this.name}" has ${list.length} components assignable to ${cls.name} (${names}); use getAll(${cls.name}).`,
      );
    }
    return list[0] as C;
  }

  /**
   * Check if entity has a component of the given class or any subclass of it.
   */
  has(cls: ComponentClass): boolean {
    return this.byClass.has(cls);
  }

  /**
   * Remove the component of exactly this class. A base class is not
   * resolved here: `remove(Base)` does nothing when the entity holds only a
   * subclass, even though `has(Base)` is true. Remove the concrete class.
   */
  remove(cls: ComponentClass): void {
    const comp = this.components.get(cls);
    if (!comp) return;
    comp._applyEnabled(false);
    comp._runCleanups();
    const onDestroy = comp.onDestroy;
    if (onDestroy) comp._callHook(onDestroy);
    comp._markTornDown();
    this.components.delete(cls);
    this._unindex(comp, cls);
    if (comp instanceof Transform) comp._markDirty(true);
    this._updateOrder = null;
    this.callbacks?.onComponentRemoved(this, cls);
  }

  /** Drop `comp` from every ancestor list it was indexed under. */
  private _unindex(comp: Component, cls: ComponentClass): void {
    for (const ancestor of classChain(cls)) {
      const list = this.byClass.get(ancestor);
      if (!list) continue;
      const remaining = list.filter((c) => c !== comp);
      if (remaining.length === 0) this.byClass.delete(ancestor);
      else this.byClass.set(ancestor, remaining);
    }
  }

  /** Subscribe to a typed event on this entity. Returns an unsubscribe function. */
  on<T>(token: EventToken<T>, handler: (data: T) => void): () => void {
    this._eventHandlers ??= new Map();
    let handlers = this._eventHandlers.get(token.name);
    if (!handlers) {
      handlers = new Set();
      this._eventHandlers.set(token.name, handlers);
    }
    handlers.add(handler as (data: never) => void);

    return () => {
      handlers.delete(handler as (data: never) => void);
    };
  }

  /** Emit a typed event on this entity. Bubbles to the scene. */
  emit(token: EventToken<void>): void;
  emit<T>(token: EventToken<T>, data: T): void;
  emit<T>(token: EventToken<T>, data?: T): void {
    if (this._destroyed) return;

    const handlers = this._eventHandlers?.get(token.name);
    if (handlers && handlers.size > 0) {
      const boundary = this._scene?.context.tryResolve(ErrorBoundaryKey);
      const sceneName = this._scene?.name;
      // Snapshot for safe unsubscribe during iteration
      for (const handler of [...handlers]) {
        if (boundary) {
          boundary.wrapCallback(() => handler(data as never), {
            kind: "Entity event handler",
            entity: this.name,
            event: token.name,
            ...(sceneName !== undefined ? { scene: sceneName } : {}),
          });
        } else {
          handler(data as never);
        }
      }
    }

    this._scene?._onEntityEvent(token.name, data, this);
    this._scene?._observeTokenEvent(token.name, data, this);
  }

  /** Get all components as an iterable, in add order. */
  getAll(): Iterable<Component>;
  /**
   * Every component assignable to `cls` — the class itself and any subclass —
   * in add order. The returned array is a read-only view of the entity's
   * index: removing a component replaces the list rather than mutating it, so
   * a walk already in flight visits every member it started with. Adding one
   * appends to the live list, so a walk in flight also visits a component
   * added during it.
   */
  getAll<C extends Component>(cls: ComponentClass<C>): readonly C[];
  getAll<C extends Component>(
    cls?: ComponentClass<C>,
  ): Iterable<Component> | readonly C[] {
    if (!cls) return this.components.values();
    return (this.byClass.get(cls) ?? EMPTY_COMPONENTS) as readonly C[];
  }

  /**
   * Internal: components in the order `ComponentUpdateSystem` calls them —
   * ascending `updatePriority`, ties in add order. Identical to `getAll()`
   * until a component declares a priority. The sorted array is replaced, not
   * mutated, when a component is added or removed, so a pass already
   * iterating it finishes over the old order; a component added mid-pass
   * first runs next frame. The map iterator on the default path is live, so
   * there a component added mid-pass can run in the same pass.
   * @internal
   */
  _componentsInUpdateOrder(): Iterable<Component> {
    if (!this._hasUpdatePriorities) return this.components.values();
    return (this._updateOrder ??= [...this.components.values()].sort(
      (a, b) => a.updatePriority - b.updatePriority,
    ));
  }

  /**
   * Internal: a component was added or its `updatePriority` was written.
   * Switches the entity onto the sorted update path once any component
   * leaves the default priority, and drops the cached order so the next
   * update pass rebuilds it.
   * @internal
   */
  _invalidateUpdateOrder(component: Component): void {
    if (this._hasUpdatePriorities || component.updatePriority !== 0) {
      this._hasUpdatePriorities = true;
      this._updateOrder = null;
    }
  }

  /**
   * Retire the entity. Leaves its queries immediately — `isActive` reads
   * `false` and component `onDisable` fires right away — with the rest of
   * teardown (`onDestroy`, detach from scene) deferred to the end-of-frame
   * flush.
   *
   * A pool member is retired by going back to its pool instead — its pool
   * owns its lifetime and destroys it only when the pool itself is disposed.
   * That keeps `destroy()` usable from the places retirement is actually
   * decided: a collision handler, an update, an event listener, all of which
   * see a plain `Entity` and hold no pool reference.
   */
  destroy(): void {
    if (this._destroyed) return;
    if (this._pool) {
      this._pool._releaseMember(this);
      return;
    }
    this._destroyOwned();
  }

  /**
   * Internal: destroy for real, skipping the pool redirect. Used by the
   * owning pool when it disposes, and by the cascade below.
   * @internal
   */
  _destroyOwned(): void {
    if (this._destroyed) return;
    // Mark before deactivating, so this entity's own onDisable sees
    // isDestroyed === true and an emit from it is dropped. Descendants are
    // deactivated by the same `_applyActive(false)` call but are marked later,
    // in the cascade below, so their onDisable emits are delivered.
    this._markDestroyed();
    // `_applyActive(false)` and not `setActive(false)` — the latter would
    // clobber the user-facing `activeSelf` flag and lie about it.
    this._applyActive(false);

    // Every descendant's life ends up front, before the cascade runs any
    // game code: a pooled child's `onRelease` must not see a handle to a
    // not-yet-visited sibling still resolving, and a throw mid-cascade must
    // not leave the unvisited part of the subtree's handles live. The
    // cascade bumps each child again through its own path — harmless, a
    // handle only checks equality.
    if (this._children) {
      for (const child of this._children) child._endLife(true);
    }

    // Cascade to children. Releasing a pooled child runs its `onRelease` and
    // its components' `onDisable`, so game code executes in here — the queue
    // step has to survive a throw from it, or this entity would stay marked
    // destroyed and never actually be torn down.
    try {
      if (this._children) {
        for (const child of [...this._children]) {
          if (child._pool) {
            // A member hung under this entity outlives it. Detach it and
            // hand it back rather than destroy something the pool owns. The
            // `_applyActive(false)` above already deactivated it, so a
            // `removeChild`-style resync here (parentless -> active again)
            // would wrongly reactivate it right before the pool parks it.
            child._detachFromParent();
            child._pool._releaseMember(child);
          } else {
            child._destroyOwned();
          }
        }
      }
    } finally {
      this._scene?._queueDestroy(this);
    }
  }

  /**
   * Internal: recompute effective activeness against the current parent and
   * propagate to descendants. Called after `setActive` and after a re-parent.
   * @internal
   */
  _resyncActive(): void {
    this._applyActive(this._parent ? this._parent._activeInHierarchy : true);
  }

  /**
   * Internal: write `activeSelf` and park the entity as dormant without
   * firing hooks or touching queries. Pools and dormant-parent child spawns
   * use this to avoid transient query membership and enable hooks.
   * @internal
   */
  _setActiveSuppressed(activeSelf: boolean): void {
    this._activeSelf = activeSelf;
    this._activeInHierarchy = false;
  }

  /**
   * Apply an ancestor's effective activeness to this entity and, on a flip,
   * to its whole subtree. Query membership is added before the enable hooks
   * and removed after the disable hooks, so a hook always runs while the
   * entity is still a query member and can reach its siblings through one.
   */
  private _applyActive(parentActive: boolean): void {
    const next = parentActive && this._activeSelf;
    // Unchanged here means unchanged for every descendant too — their cached
    // bits were computed against this same value.
    if (next === this._activeInHierarchy) return;
    // A destroyed entity is waiting for the end-of-frame flush. An activation
    // must not walk into it: rejoining queries or reacquiring a body and a
    // display object it is about to release leaves systems iterating an entity
    // on its way out. Its children are destroyed with it, so stopping here
    // strands no live descendant. Deactivation still propagates — releasing
    // those resources early is harmless.
    if (next && this._destroyed) return;
    this._activeInHierarchy = next;

    if (next) this.callbacks?.onEntityActivated(this);
    for (const comp of this.components.values()) comp._refreshEnabled();

    // A reentrant setActive already updated the queries and descendants.
    // Do not publish the stale transition over it.
    if (this._activeInHierarchy !== next) return;
    if (!next) this.callbacks?.onEntityDeactivated(this);

    if (this._children) {
      for (const child of this._children) {
        child._applyActive(next);
        if (this._activeInHierarchy !== next) return;
      }
    }
  }

  /**
   * Internal: deactivate immediately without touching `activeSelf`,
   * mirroring what `destroy()` does per-entity. Used by `Scene` when it
   * tears down every entity at once — idempotent, and safe to call in any
   * order across a flat entity set: an entity already reached through a
   * parent's cascade is a no-op here.
   * @internal
   */
  _deactivateForDestroy(): void {
    this._applyActive(false);
  }

  /**
   * Internal: mark the entity destroyed without queueing it. Called by Scene
   * during teardown so every entity reads `isDestroyed === true` before any
   * component `onDestroy` runs, and by `_destroyOwned`. Idempotent, and the
   * one place a destruction ends a life.
   * @internal
   */
  _markDestroyed(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this._generation++;
  }

  /**
   * Internal: expire handles for this life and its owned descendants.
   * A nested pool member holds a separate lease. Destruction ends those
   * leases too, while the ordinary release of an ancestor leaves them live.
   * @internal
   */
  _endLife(includePooled = false): void {
    this._generation++;
    if (this._children) {
      for (const child of this._children) {
        if (includePooled || !child._pool) child._endLife(includePooled);
      }
    }
  }

  /**
   * Internal: detach from whatever parent this entity has, without touching
   * children or activeness. Shared by `_performDestroy`, the pooled-child
   * branch of `_destroyOwned`'s cascade, `_evictDestroyedChild` (a respawn
   * replacing a destroyed child), and `EntityPool.stow`, which parks a
   * released member that picked up a parent mid-lease. Unlike `removeChild`,
   * this does not resync activeness — callers that need `activeSelf`
   * honoured against no parent still call `setActive`/`_resyncActive`
   * themselves.
   * @internal
   */
  _detachFromParent(): void {
    const parent = this._parent;
    if (parent) {
      parent._children?.delete(this);
      const name = this._childName;
      if (name !== undefined && parent._childNames?.get(name) === this) {
        parent._childNames.delete(name);
      }
    }
    this._parent = null;
    this._childName = undefined;
    this.tryGet(Transform)?._markDirty();
  }

  /**
   * Internal: perform actual destruction — remove all components and clear state.
   * Called by Scene during endOfFrame flush.
   * @internal
   */
  _performDestroy(onError?: (error: unknown) => void): void {
    // A spawn batch rolling back passes `onError`: every component still has
    // to be torn down after one of them throws.
    const run = isolate(onError);

    // The entity's own hook runs first, while its parent link (and so its
    // world transform), its components and its scene are all still intact.
    // A reserved entity whose batch rolled back before its setup() ran was
    // never built, so it has nothing of its own to clean up.
    const onDestroy = this.onDestroy;
    if (onDestroy && !this._setupPending) {
      run(() => {
        const boundary = this._scene?.context.tryResolve(ErrorBoundaryKey);
        if (!boundary) {
          onDestroy.call(this);
          return;
        }
        const sceneName = this._scene?.name;
        boundary.wrapCallback(() => onDestroy.call(this), {
          kind: "Entity onDestroy hook",
          entity: this.name,
          ...(sceneName !== undefined ? { scene: sceneName } : {}),
        });
      });
    }

    this._detachFromParent();

    // Clear own children references (they are destroyed separately via cascade)
    this._children?.clear();
    this._childNames?.clear();

    for (const [cls, comp] of this.components) {
      run(() => comp._applyEnabled(false));
      comp._runCleanups(onError);
      const onDestroy = comp.onDestroy;
      if (onDestroy) run(() => comp._callHook(onDestroy));
      comp._markTornDown();
      run(() => this.callbacks?.onComponentRemoved(this, cls));
    }
    this.components.clear();
    this.byClass.clear();
    this._updateOrder = null;
    this._eventHandlers?.clear();

    // Detach from the scene last, so component onDestroy hooks above can
    // still read `entity.scene`. After this, `scene` throws and `tryScene`
    // returns null.
    this._setScene(null, null);
  }

  /**
   * Optional teardown hook. Called once when the entity is torn down: at the
   * end-of-frame flush after `destroy()`, when its scene exits, or when a
   * `scene.spawnBatch` that built it rolls back. It runs first in the
   * teardown, before the entity leaves its parent and before its components'
   * `onDestroy`, so `this.parent`, the world transform, `this.scene` and the
   * entity's components are still reachable; `isDestroyed` already reads
   * `true` and the entity is out of every query. Its children are torn down
   * on their own, so do not rely on reaching them from here. An entity a
   * rolled-back batch reserved but never ran `setup()` for is skipped.
   *
   * Children are torn down before their parent, on every path, so a child's
   * `onDestroy` finds its parent whole. One exception: a destroyed child that
   * `addChild` or `spawnChild` replaced under its name before the flush is
   * already detached, so its `onDestroy` sees `parent === null` and a world
   * transform equal to its local one.
   *
   * A pooled entity going back to its pool is not destroyed: that runs
   * {@link Entity.onRelease}. `onDestroy` runs only when the pool destroys
   * its members (`dispose()`, or the scene exiting).
   */
  onDestroy?(): void;

  /**
   * Optional setup method. Called by `scene.spawn(Class, params)` after the
   * entity is wired to its scene, so components can access services.
   * Override in subclasses — do NOT use the constructor for component setup.
   */
  setup?(params: unknown): void;

  /**
   * Per-reuse reset, called by {@link EntityPool} every time the entity is
   * handed out — including the first time, right after `setup()`. Its
   * parameters become the pool's `acquire(...)` arguments, so a bullet that
   * needs a position and a direction declares
   * `onAcquire(x: number, y: number, dir: Vec2)`.
   *
   * A pooled class must declare this hook: nothing else resets the state the
   * entity kept while dormant. Declare an empty one if there is genuinely
   * nothing to reset. It runs on a fully active entity, and must be
   * synchronous and non-overloaded — the pool derives `acquire`'s signature
   * from it, and a set of overloads keeps only the last.
   */
  onAcquire?(...args: unknown[]): void;

  /**
   * Called by {@link EntityPool} when the entity is released, before it goes
   * dormant. Optional even for pooled classes: turning components off is the
   * job of `onDisable`, so this is for game-level cleanup — dropping a
   * target reference, clearing a listener registered outside `setup()`.
   */
  onRelease?(): void;

  /** Check if this entity's class implements a given trait. Acts as a type guard. */
  hasTrait<T>(token: TraitToken<T>): this is this & T {
    return entityClassHasTrait(this.constructor as new () => Entity, token);
  }

  /**
   * Return the stable key, or throw if this entity was spawned without one.
   * Use it in the entity's `setup()` or in a component's `onAdd()` when the
   * code depends on identity (e.g. reading from a `createSet` keyed by entity
   * key). The spawn call assigns the key before `setup()` runs.
   */
  requireKey(): string {
    if (this.key === undefined) {
      throw new Error(
        `Entity "${this.name}" (id=${this.id}) has no stable key. ` +
          `Pass { key: "..." } to scene.spawn(...) or entity.spawnChild(...).`,
      );
    }
    return this.key;
  }

  /**
   * Internal: set the scene and callbacks. Called by Scene.spawn().
   * @internal
   */
  _setScene(scene: Scene | null, callbacks: EntityCallbacks | null): void {
    this._scene = scene;
    this.callbacks = callbacks;
  }

  /**
   * Internal: assign the stable identity key. Called by `Scene._registerKey`
   * during spawn. Throws if the entity already has a key — keys are
   * immutable for an entity's lifetime.
   * @internal
   */
  _setKey(key: string): void {
    if (this.key !== undefined) {
      throw new Error(`Entity "${this.name}" already has key "${this.key}".`);
    }
    (this as { key?: string }).key = key;
  }
}
