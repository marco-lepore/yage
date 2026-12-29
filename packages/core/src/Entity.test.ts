import { describe, it, expect, vi, beforeEach } from "vitest";
import { Entity, _resetEntityIdCounter } from "./Entity.js";
import { Component } from "./Component.js";
import { createMockScene } from "./test-utils.js";
import { defineBlueprint } from "./Blueprint.js";
import {
  ErrorBoundaryKey,
  EventBusKey,
  QueryCacheKey,
} from "./EngineContext.js";
import type { QueryCache } from "./QueryCache.js";
import { EntityPool } from "./EntityPool.js";
import { Transform } from "./Transform.js";
import { Vec2 } from "./Vec2.js";

class PositionComponent extends Component {
  constructor(
    public x = 0,
    public y = 0,
  ) {
    super();
  }
}

class VelocityComponent extends Component {
  constructor(
    public vx = 0,
    public vy = 0,
  ) {
    super();
  }
}

class LifecycleComponent extends Component {
  addCalled = false;
  destroyCalled = false;

  onAdd() {
    this.addCalled = true;
  }
  onDestroy() {
    this.destroyCalled = true;
  }
}

/** Reports a missing dependency the way a real `onAdd` check does. */
class FailingComponent extends Component {
  onAdd() {
    throw new Error("dependency missing");
  }
}

describe("Entity", () => {
  beforeEach(() => {
    _resetEntityIdCounter();
  });

  describe("creation", () => {
    it("has auto-incrementing id", () => {
      const a = new Entity("a");
      const b = new Entity("b");
      expect(b.id).toBe(a.id + 1);
    });

    it("has a name", () => {
      expect(new Entity("player").name).toBe("player");
    });

    it("defaults name to Entity", () => {
      expect(new Entity().name).toBe("Entity");
    });

    it("supports tags", () => {
      const e = new Entity("e", ["enemy", "damageable"]);
      expect(e.tags.has("enemy")).toBe(true);
      expect(e.tags.has("damageable")).toBe(true);
    });

    it("starts not destroyed", () => {
      expect(new Entity().isDestroyed).toBe(false);
    });

    it("tryScene is null for a detached entity", () => {
      expect(new Entity().tryScene).toBeNull();
    });

    it("scene throws for a detached entity", () => {
      expect(() => new Entity().scene).toThrow(/not attached to a scene/);
    });
  });

  describe("timeScale", () => {
    it("defaults to 1 and accepts 0 and values above 1", () => {
      const entity = new Entity("e");
      expect(entity.timeScale).toBe(1);
      entity.timeScale = 0;
      expect(entity.timeScale).toBe(0);
      entity.timeScale = 2;
      expect(entity.timeScale).toBe(2);
    });

    it.each([Number.NaN, Infinity, -Infinity, -1])(
      "rejects %s and keeps the value it had",
      (value) => {
        const entity = new Entity("e");
        entity.timeScale = 0.5;
        expect(() => {
          entity.timeScale = value;
        }).toThrow(
          `Entity.timeScale: must be a finite number >= 0, got ${value}.`,
        );
        expect(entity.timeScale).toBe(0.5);
      },
    );
  });

  describe("component CRUD", () => {
    it("add and get component", () => {
      const e = new Entity("test");
      const pos = new PositionComponent(10, 20);
      e.add(pos);
      expect(e.get(PositionComponent)).toBe(pos);
    });

    it("add returns the component", () => {
      const e = new Entity("test");
      const pos = new PositionComponent();
      expect(e.add(pos)).toBe(pos);
    });

    it("add sets entity back-reference", () => {
      const e = new Entity("test");
      const pos = new PositionComponent();
      e.add(pos);
      expect(pos.entity).toBe(e);
    });

    it("refuses an attached instance before changing either entity", () => {
      const { scene, context } = createMockScene();
      const first = scene.spawn("first");
      const second = scene.spawn("second");
      const component = first.add(new PositionComponent());
      const added = vi.fn();
      context.resolve(EventBusKey).on("component:added", added);

      expect(() => second.add(component)).toThrow(
        /PositionComponent.*first.*second/,
      );
      expect(component.entity).toBe(first);
      expect(first.get(PositionComponent)).toBe(component);
      expect(second.has(PositionComponent)).toBe(false);
      expect(added).not.toHaveBeenCalled();
    });

    it("throws on duplicate component type", () => {
      const e = new Entity("test");
      e.add(new PositionComponent());
      expect(() => e.add(new PositionComponent())).toThrow(
        'Entity "test" already has component PositionComponent.',
      );
    });

    it("points a duplicate component to a child entity, with the class's own hint", () => {
      class Thruster extends Component {
        static duplicateHint = "Thrusters: one child entity per nozzle.";
      }
      class TunedThruster extends Thruster {}
      const e = new Entity("ship");
      e.add(new Thruster());
      e.add(new TunedThruster());

      expect(() => e.add(new Thruster())).toThrow(
        /entity\.spawnChild\(name\).*Thrusters: one child entity per nozzle\./,
      );
      // Subclasses inherit the hint.
      expect(() => e.add(new TunedThruster())).toThrow(
        "Thrusters: one child entity per nozzle.",
      );
    });

    it("adds no class hint for a component without one", () => {
      const e = new Entity("test");
      e.add(new PositionComponent());
      expect(() => e.add(new PositionComponent())).toThrow(
        "already has component PositionComponent. An entity holds one component per class; give the second one its own child entity (entity.spawnChild(name)). A subclass",
      );
    });

    it("throws when re-attaching a component removed from its entity", () => {
      const e = new Entity("test");
      const pos = new PositionComponent();
      e.add(pos);
      e.remove(PositionComponent);

      expect(() => e.add(pos)).toThrow(
        /already removed or destroyed once and cannot be re-attached/,
      );
    });

    it("throws when re-attaching a component whose entity was destroyed", () => {
      const { scene } = createMockScene();
      const e = scene.spawn("test");
      const pos = e.add(new PositionComponent());
      e.destroy();
      scene._flushDestroyQueue();

      const fresh = scene.spawn("fresh");
      expect(() => fresh.add(pos)).toThrow(
        /already removed or destroyed once and cannot be re-attached/,
      );
    });

    it("get throws for missing component", () => {
      const e = new Entity("test");
      expect(() => e.get(PositionComponent)).toThrow(
        'Entity "test" does not have component PositionComponent.',
      );
    });

    it("tryGet returns undefined for missing component", () => {
      const e = new Entity("test");
      expect(e.tryGet(PositionComponent)).toBeUndefined();
    });

    it("tryGet returns component when present", () => {
      const e = new Entity("test");
      const pos = new PositionComponent();
      e.add(pos);
      expect(e.tryGet(PositionComponent)).toBe(pos);
    });

    it("has returns correct boolean", () => {
      const e = new Entity("test");
      expect(e.has(PositionComponent)).toBe(false);
      e.add(new PositionComponent());
      expect(e.has(PositionComponent)).toBe(true);
    });

    it("remove deletes the component", () => {
      const e = new Entity("test");
      e.add(new PositionComponent());
      e.remove(PositionComponent);
      expect(e.has(PositionComponent)).toBe(false);
    });

    it("remove is a no-op for missing component", () => {
      const e = new Entity("test");
      expect(() => e.remove(PositionComponent)).not.toThrow();
    });

    it("getAll returns all components", () => {
      const e = new Entity("test");
      const pos = new PositionComponent();
      const vel = new VelocityComponent();
      e.add(pos);
      e.add(vel);
      const all = [...e.getAll()];
      expect(all).toContain(pos);
      expect(all).toContain(vel);
      expect(all).toHaveLength(2);
    });
  });

  describe("lifecycle hooks", () => {
    it("calls onAdd when component is added", () => {
      const e = new Entity("test");
      const lc = new LifecycleComponent();
      e.add(lc);
      expect(lc.addCalled).toBe(true);
    });

    it("calls onDestroy when component is removed", () => {
      const e = new Entity("test");
      const lc = new LifecycleComponent();
      e.add(lc);
      e.remove(LifecycleComponent);
      expect(lc.destroyCalled).toBe(true);
    });
  });

  describe("a throwing onAdd", () => {
    it("reaches the caller of add unchanged", () => {
      const { scene } = createMockScene();
      const e = scene.spawn("player");
      expect(() => e.add(new FailingComponent())).toThrow("dependency missing");
    });

    it("is attributed to the component and its entity", () => {
      const { scene, context } = createMockScene();
      const e = scene.spawn("player");
      expect(() => e.add(new FailingComponent())).toThrow();

      expect(context.resolve(ErrorBoundaryKey).getCallbackErrors()).toEqual([
        {
          kind: "Component FailingComponent",
          entity: "player",
          error: "dependency missing",
        },
      ]);
    });

    it("records nothing when onAdd succeeds", () => {
      const { scene, context } = createMockScene();
      scene.spawn("player").add(new PositionComponent());
      expect(context.resolve(ErrorBoundaryKey).getCallbackErrors()).toEqual([]);
    });

    it("still reaches the caller with no scene to resolve a boundary from", () => {
      const e = new Entity("detached");
      expect(() => e.add(new FailingComponent())).toThrow("dependency missing");
    });
  });

  describe("destroy", () => {
    it("marks entity as destroyed", () => {
      const e = new Entity("test");
      e.destroy();
      expect(e.isDestroyed).toBe(true);
    });

    it("_performDestroy calls lifecycle hooks on all components", () => {
      const e = new Entity("test");
      const lc = new LifecycleComponent();
      e.add(lc);
      e._performDestroy();
      expect(lc.destroyCalled).toBe(true);
    });

    it("_performDestroy clears all components", () => {
      const e = new Entity("test");
      e.add(new PositionComponent());
      e._performDestroy();
      expect(e.has(PositionComponent)).toBe(false);
    });
  });

  describe("onDestroy hook", () => {
    /** Records what its own onDestroy could still reach. */
    class Crate extends Entity {
      calls = 0;
      sawScene: string | null = null;
      sawComponent = false;
      sawDestroyed = false;
      componentTornDownFirst = false;
      setup(): void {
        this.add(new LifecycleComponent());
      }
      onDestroy(): void {
        this.calls++;
        this.sawScene = this.scene.name;
        this.sawComponent = this.has(LifecycleComponent);
        this.sawDestroyed = this.isDestroyed;
        this.componentTornDownFirst =
          this.get(LifecycleComponent).destroyCalled;
      }
    }

    it("runs once at the end-of-frame flush, not at destroy()", () => {
      const { scene } = createMockScene("yard");
      const crate = scene.spawn(Crate);

      crate.destroy();
      expect(crate.calls).toBe(0);

      scene._flushDestroyQueue();
      expect(crate.calls).toBe(1);
      expect(crate.sawScene).toBe("yard");
      expect(crate.sawDestroyed).toBe(true);
    });

    it("runs before the components are torn down", () => {
      const { scene } = createMockScene();
      const crate = scene.spawn(Crate);

      crate.destroy();
      scene._flushDestroyQueue();

      expect(crate.sawComponent).toBe(true);
      expect(crate.componentTornDownFirst).toBe(false);
    });

    it("runs when the scene tears its entities down", () => {
      const { scene } = createMockScene();
      const crate = scene.spawn(Crate);

      scene._destroyAllEntities();

      expect(crate.calls).toBe(1);
      expect(crate.sawComponent).toBe(true);
    });

    describe("at scene exit", () => {
      /** Records what its own onDestroy saw of its parent. */
      class Arm extends Entity {
        parentHadTransform: boolean | undefined;
        worldX = Number.NaN;
        setup(): void {
          this.add(new Transform({ position: new Vec2(5, 0) }));
        }
        onDestroy(): void {
          this.parentHadTransform = this.parent?.has(Transform);
          this.worldX = this.get(Transform).worldPosition.x;
        }
      }

      it("tears a child down before a parent spawned earlier", () => {
        const { scene } = createMockScene();
        const parent = scene.spawn("parent");
        parent.add(new Transform({ position: new Vec2(100, 0) }));
        const arm = parent.spawnChild("arm", Arm);

        scene._destroyAllEntities();

        expect(arm.parentHadTransform).toBe(true);
        expect(arm.worldX).toBe(105);
      });

      it("runs component onDestroy and entity:destroyed child first", () => {
        const order: string[] = [];
        class Tracer extends Component {
          constructor(private readonly label: string) {
            super();
          }
          onDestroy(): void {
            order.push(`component:${this.label}`);
          }
        }
        const { scene, context } = createMockScene();
        context
          .resolve(EventBusKey)
          .on("entity:destroyed", ({ entity }) =>
            order.push(`event:${entity.name}`),
          );
        const parent = scene.spawn("parent");
        parent.add(new Tracer("parent"));
        parent.spawnChild("child").add(new Tracer("child"));

        scene._destroyAllEntities();

        expect(order).toEqual([
          "component:child",
          "event:child",
          "component:parent",
          "event:parent",
        ]);
      });

      it("stops at a child's throwing onDestroy, before the parent's runs", () => {
        class Exploding extends Entity {
          onDestroy(): void {
            throw new Error("boom");
          }
        }
        class Owner extends Entity {
          calls = 0;
          onDestroy(): void {
            this.calls++;
          }
        }
        const { scene, context } = createMockScene("yard");
        const owner = scene.spawn(Owner);
        owner.spawnChild("bomb", Exploding);

        expect(() => scene._destroyAllEntities()).toThrow("boom");
        expect(owner.calls).toBe(0);
        expect(context.resolve(ErrorBoundaryKey).getCallbackErrors()).toEqual([
          {
            kind: "Entity onDestroy hook",
            entity: "Exploding",
            scene: "yard",
            error: "boom",
          },
        ]);
      });

      it("terminates on a parent cycle, running each hook once", () => {
        class Node extends Entity {
          calls = 0;
          onDestroy(): void {
            this.calls++;
          }
        }
        const { scene } = createMockScene();
        const a = scene.spawn(Node);
        const b = a.spawnChild("b", Node);
        b.addChild("a", a);

        scene._destroyAllEntities();

        expect(a.calls).toBe(1);
        expect(b.calls).toBe(1);
      });
    });

    it("sees no parent for a destroyed child replaced under its name before the flush", () => {
      class Marker extends Entity {
        sawParent: Entity | null | undefined;
        worldX = Number.NaN;
        setup(): void {
          this.add(new Transform({ position: new Vec2(5, 0) }));
        }
        onDestroy(): void {
          this.sawParent = this.parent;
          this.worldX = this.get(Transform).worldPosition.x;
        }
      }
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      parent.add(new Transform({ position: new Vec2(100, 0) }));
      const old = parent.spawnChild("marker", Marker);

      old.destroy();
      parent.spawnChild("marker", Marker);
      scene._flushDestroyQueue();

      expect(old.sawParent).toBeNull();
      expect(old.worldX).toBe(5);
    });

    it("runs for a destroyed child through the parent's cascade", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      const crate = parent.spawnChild("crate", Crate);

      parent.destroy();
      scene._flushDestroyQueue();

      expect(crate.calls).toBe(1);
    });

    it("does not run when a pooled member is released, only when the pool disposes", () => {
      class PooledCrate extends Crate {
        onAcquire(): void {}
      }
      const { scene } = createMockScene();
      const pool = new EntityPool(scene, PooledCrate, { prewarm: 1 });
      const member = pool.acquire();

      member.destroy();
      scene._flushDestroyQueue();
      expect(member.calls).toBe(0);

      pool.dispose();
      scene._flushDestroyQueue();
      expect(member.calls).toBe(1);
    });

    it("runs while the parent link and world transform are intact", () => {
      class Marker extends Entity {
        sawParent: Entity | null = null;
        sawWorldX = Number.NaN;
        setup(): void {
          this.add(new Transform({ position: new Vec2(5, 0) }));
        }
        onDestroy(): void {
          this.sawParent = this.parent;
          this.sawWorldX = this.get(Transform).worldPosition.x;
        }
      }
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      parent.add(new Transform({ position: new Vec2(100, 0) }));
      const marker = parent.spawnChild("marker", Marker);

      marker.destroy();
      scene._flushDestroyQueue();

      expect(marker.sawParent).toBe(parent);
      expect(marker.sawWorldX).toBe(105);
    });

    it("is skipped for a reserved entity whose batch rolled back before its setup() ran", () => {
      const { scene } = createMockScene();
      let reserved: Crate | undefined;

      expect(() =>
        scene.spawnBatch((batch) => {
          reserved = batch.reserve(Crate);
          throw new Error("abort");
        }),
      ).toThrow("abort");

      expect(reserved?.isDestroyed).toBe(true);
      expect(reserved?.calls).toBe(0);
    });

    it("runs for a committed batch entity even if it declares no setup()", () => {
      class Bare extends Entity {
        calls = 0;
        onDestroy(): void {
          this.calls++;
        }
      }
      const { scene } = createMockScene();
      const bare = scene.spawnBatch((batch) => batch.reserve(Bare));

      bare.destroy();
      scene._flushDestroyQueue();

      expect(bare.calls).toBe(1);
    });

    it("runs for a reserved entity when its spawn batch rolls back", () => {
      const { scene } = createMockScene();
      let reserved: Crate | undefined;

      expect(() =>
        scene.spawnBatch((batch) => {
          reserved = batch.reserve(Crate);
          batch.setup(reserved);
          throw new Error("abort");
        }),
      ).toThrow("abort");

      expect(reserved?.calls).toBe(1);
    });

    it("reaches the flush unchanged and is attributed to the entity", () => {
      class Exploding extends Entity {
        onDestroy(): void {
          throw new Error("boom");
        }
      }
      const { scene, context } = createMockScene("yard");
      const e = scene.spawn(Exploding);

      e.destroy();
      expect(() => scene._flushDestroyQueue()).toThrow("boom");
      expect(context.resolve(ErrorBoundaryKey).getCallbackErrors()).toEqual([
        {
          kind: "Entity onDestroy hook",
          entity: "Exploding",
          scene: "yard",
          error: "boom",
        },
      ]);
    });

    it("still throws to the caller with no boundary to report to", () => {
      class Exploding extends Entity {
        onDestroy(): void {
          throw new Error("boom");
        }
      }
      const e = new Exploding();
      expect(() => e._performDestroy()).toThrow("boom");
    });
  });

  describe("a throwing component onDestroy", () => {
    class Doomed extends Component {
      onDestroy(): void {
        throw new Error("cleanup failed");
      }
    }

    it("is attributed to the component at the flush, and ends the teardown", () => {
      const { scene, context } = createMockScene();
      const e = scene.spawn("crate");
      e.add(new Doomed());
      const later = e.add(new LifecycleComponent());

      e.destroy();
      expect(() => scene._flushDestroyQueue()).toThrow("cleanup failed");

      expect(context.resolve(ErrorBoundaryKey).getCallbackErrors()).toEqual([
        { kind: "Component Doomed", entity: "crate", error: "cleanup failed" },
      ]);
      // The teardown stopped at the throw: the later component was not torn
      // down and the entity is still attached to its scene.
      expect(later.destroyCalled).toBe(false);
      expect(e.tryScene).toBe(scene);
    });

    it("is attributed to the component on remove()", () => {
      const { scene, context } = createMockScene();
      const e = scene.spawn("crate");
      e.add(new Doomed());

      expect(() => e.remove(Doomed)).toThrow("cleanup failed");
      expect(context.resolve(ErrorBoundaryKey).getCallbackErrors()).toEqual([
        { kind: "Component Doomed", entity: "crate", error: "cleanup failed" },
      ]);
    });

    it("is attributed to the component at scene exit, and ends the teardown", () => {
      const { scene, context } = createMockScene();
      scene.spawn("crate").add(new Doomed());
      const after = scene.spawn("after").add(new LifecycleComponent());

      expect(() => scene._destroyAllEntities()).toThrow("cleanup failed");
      expect(context.resolve(ErrorBoundaryKey).getCallbackErrors()).toEqual([
        { kind: "Component Doomed", entity: "crate", error: "cleanup failed" },
      ]);
      expect(after.destroyCalled).toBe(false);
    });

    it("still throws with no scene to resolve a boundary from", () => {
      const e = new Entity("detached");
      e.add(new Doomed());
      expect(() => e._performDestroy()).toThrow("cleanup failed");
    });
  });

  describe("callbacks (QueryCache/EventBus notification)", () => {
    it("notifies on component add", () => {
      const e = new Entity("test");
      const onAdd = vi.fn();
      const onRemove = vi.fn();
      e._setScene(null, {
        onComponentAdded: onAdd,
        onComponentRemoved: onRemove,
        onEntityActivated: vi.fn(),
        onEntityDeactivated: vi.fn(),
      });
      e.add(new PositionComponent());
      expect(onAdd).toHaveBeenCalledWith(e, PositionComponent);
    });

    it("notifies on component remove", () => {
      const e = new Entity("test");
      const onAdd = vi.fn();
      const onRemove = vi.fn();
      e._setScene(null, {
        onComponentAdded: onAdd,
        onComponentRemoved: onRemove,
        onEntityActivated: vi.fn(),
        onEntityDeactivated: vi.fn(),
      });
      e.add(new PositionComponent());
      e.remove(PositionComponent);
      expect(onRemove).toHaveBeenCalledWith(e, PositionComponent);
    });

    it("notifies on _performDestroy", () => {
      const e = new Entity("test");
      const onRemove = vi.fn();
      e._setScene(null, {
        onComponentAdded: vi.fn(),
        onComponentRemoved: onRemove,
        onEntityActivated: vi.fn(),
        onEntityDeactivated: vi.fn(),
      });
      e.add(new PositionComponent());
      e.add(new VelocityComponent());
      e._performDestroy();
      expect(onRemove).toHaveBeenCalledTimes(2);
    });
  });

  describe("_setScene", () => {
    it("sets scene reference", () => {
      const e = new Entity("test");
      const mockScene = { name: "test-scene" } as never;
      e._setScene(mockScene, null);
      expect(e.scene).toBe(mockScene);
    });
  });

  describe("spawnChild", () => {
    it("spawns an anonymous child entity and parents it", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");

      const child = parent.spawnChild("ui");

      expect(child.parent).toBe(parent);
      expect(parent.getChild("ui")).toBe(child);
      expect(child.tryScene).toBe(scene);
    });

    it("links the parent only after the child's setup() has run", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");

      let parentDuringSetup: Entity | null | undefined;
      let parentDuringOnAdd: Entity | null | undefined;
      class Probe extends Component {
        onAdd() {
          parentDuringOnAdd = this.entity.parent;
        }
      }
      class Kid extends Entity {
        setup() {
          parentDuringSetup = this.parent;
          this.add(new Probe());
        }
      }

      const child = parent.spawnChild("kid", Kid);

      expect(parentDuringSetup).toBeNull();
      expect(parentDuringOnAdd).toBeNull();
      expect(child.parent).toBe(parent);
    });

    it("forwards the child name as the entity name when no factory is given", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");

      const child = parent.spawnChild("ui");

      // Keeps `entity.name` in sync with the child-map key.
      expect(child.name).toBe("ui");
    });

    it("spawns an Entity subclass with setup params", () => {
      class HpComp extends Component {
        constructor(public max: number) {
          super();
        }
      }
      class HealthBar extends Entity {
        setup(params: { max: number }): void {
          this.add(new HpComp(params.max));
        }
      }
      const { scene } = createMockScene();
      const parent = scene.spawn("enemy");

      const bar = parent.spawnChild("hp", HealthBar, { max: 200 });

      expect(bar).toBeInstanceOf(HealthBar);
      expect(bar.get(HpComp).max).toBe(200);
      expect(bar.parent).toBe(parent);
    });

    it("spawns from a blueprint", () => {
      class NameTag extends Component {
        constructor(public label: string) {
          super();
        }
      }
      const Bp = defineBlueprint<{ label: string }>("bp", (entity, params) => {
        entity.add(new NameTag(params.label));
      });
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");

      const child = parent.spawnChild("tag", Bp, { label: "grunt" });

      expect(child.get(NameTag).label).toBe("grunt");
      expect(child.parent).toBe(parent);
    });

    it("throws if the parent is detached from a scene", () => {
      const parent = new Entity("parent");

      expect(() => parent.spawnChild("ui")).toThrow(/not attached to a scene/);
    });

    it("throws if the child name is already taken on the parent", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      parent.spawnChild("ui");

      expect(() => parent.spawnChild("ui")).toThrow(
        'Entity "parent" already has a live child named "ui". A name holds ' +
          "one child. For children spawned repeatedly, omit the name " +
          "(spawnChild(Class, params)) and keep the returned reference; to " +
          "reuse the name, destroy() or removeChild() the current holder first.",
      );
    });

    it("does not leave an orphan in scene.entities on duplicate-name failure", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      parent.spawnChild("ui");
      const before = scene.getEntities().size;

      expect(() => parent.spawnChild("ui")).toThrow();

      // The second call must validate before spawning so no entity is
      // inserted into scene.entities.
      expect(scene.getEntities().size).toBe(before);
    });

    it("replaces a destroyed child of the same name before the flush", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      const old = parent.spawnChild("ui");
      old.add(new LifecycleComponent());

      old.destroy();
      const next = parent.spawnChild("ui");

      expect(parent.getChild("ui")).toBe(next);
      expect(next.parent).toBe(parent);
      expect(old.parent).toBeNull();

      scene._flushDestroyQueue();

      // The flush tears the old child down without touching the new holder.
      expect(old.tryScene).toBeNull();
      expect(old.parent).toBeNull();
      expect(parent.getChild("ui")).toBe(next);
      expect(next.parent).toBe(parent);
      expect(next.isDestroyed).toBe(false);
      expect(scene.getEntities().has(old)).toBe(false);
      expect(scene.getEntities().has(next)).toBe(true);
    });

    it("lets addChild take the name of a destroyed child before the flush", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      const old = parent.spawnChild("arm");

      old.destroy();
      const replacement = scene.spawn("replacement");
      parent.addChild("arm", replacement);

      expect(parent.getChild("arm")).toBe(replacement);
      scene._flushDestroyQueue();
      expect(parent.getChild("arm")).toBe(replacement);
      expect(replacement.parent).toBe(parent);
    });

    it("still throws on a name held by a live child", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      parent.spawnChild("ui");

      expect(() => parent.addChild("ui", scene.spawn("other"))).toThrow(
        /already has a live child named "ui"\. A name holds one child\./,
      );
    });

    it("detaches a replaced destroyed child, so its world transform reads as local", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      parent.add(new Transform({ position: new Vec2(100, 50) }));
      const old = parent.spawnChild("ui");
      old.add(new Transform({ position: new Vec2(5, 0) }));
      const grandchild = old.spawnChild("icon");
      grandchild.add(new Transform({ position: new Vec2(1, 0) }));
      expect(old.get(Transform).worldPosition.x).toBe(105);
      expect(grandchild.get(Transform).worldPosition.x).toBe(106);

      old.destroy();
      parent.spawnChild("ui");

      expect(old.parent).toBeNull();
      expect(old.get(Transform).worldPosition.x).toBe(5);
      expect(grandchild.get(Transform).worldPosition.x).toBe(6);

      // A later parent move does not reach it either.
      parent.get(Transform).setPosition(200, 50);
      expect(old.get(Transform).worldPosition.x).toBe(5);
    });
  });

  describe("unnamed children", () => {
    class Cracker extends Entity {
      size = 0;
      setup(params?: { size: number }): void {
        this.size = params?.size ?? 1;
        this.add(new Transform({ position: new Vec2(5, 0) }));
      }
    }

    it("holds several live children of one class", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");

      const first = parent.spawnChild(Cracker);
      const second = parent.spawnChild(Cracker, { size: 3 });

      expect(first).toBeInstanceOf(Cracker);
      expect(second.size).toBe(3);
      expect(first.parent).toBe(parent);
      expect(second.parent).toBe(parent);
      expect(parent.children.size).toBe(2);
      expect([...parent.children]).toEqual([first, second]);
      expect(scene.getEntities().has(first)).toBe(true);
      expect(scene.getEntities().has(second)).toBe(true);
    });

    it("spawns an anonymous child, with or without options", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");

      const plain = parent.spawnChild();
      const keyed = parent.spawnChild({ key: "marker-01" });
      const keyedClass = parent.spawnChild(Cracker, undefined, {
        key: "cracker-01",
      });

      expect(plain.name).toBe("Entity");
      expect(scene.findByKey("marker-01")).toBe(keyed);
      expect(scene.findByKey("cracker-01")).toBe(keyedClass);
      expect(parent.children.size).toBe(3);
    });

    it("follows the parent's transform, activeness and destruction", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      parent.add(new Transform({ position: new Vec2(100, 50) }));
      const child = parent.spawnChild(Cracker);

      expect(child.get(Transform).worldPosition.x).toBe(105);
      parent.get(Transform).setPosition(200, 50);
      expect(child.get(Transform).worldPosition.x).toBe(205);

      parent.setActive(false);
      expect(child.isActive).toBe(false);
      parent.setActive(true);
      expect(child.isActive).toBe(true);

      parent.destroy();
      expect(child.isDestroyed).toBe(true);
    });

    it("rejects a blueprint without a child name before spawning anything", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      const build = vi.fn();
      const Bp = defineBlueprint("bp", build);
      const before = scene.getEntities().size;
      const spawnUntyped = parent.spawnChild.bind(parent) as (
        ...args: unknown[]
      ) => Entity;

      expect(() => spawnUntyped(Bp)).toThrow(
        'Entity "parent": spawnChild(blueprint) needs a child name.',
      );
      expect(build).not.toHaveBeenCalled();
      expect(scene.getEntities().size).toBe(before);
      expect(parent.children.size).toBe(0);
      expect(parent.spawnChild("bp", Bp).parent).toBe(parent);
    });

    it("spawns dormant under a dormant parent", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      parent.setActive(false);

      expect(parent.spawnChild(Cracker).isActive).toBe(false);
    });

    it("is not reachable by name, while a named sibling still is", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      const unnamed = parent.spawnChild(Cracker);
      const named = parent.spawnChild("cracker", Cracker);

      expect(parent.tryGetChild("cracker")).toBe(named);
      expect(parent.getChild("cracker")).toBe(named);
      expect(parent.tryGetChild("Cracker")).toBeUndefined();
      expect(parent.tryGetChild(unnamed.name)).toBeUndefined();
      expect(parent.children.has(unnamed)).toBe(true);
      expect(parent.children.has(named)).toBe(true);
    });

    it("reports the name a child holds through childName", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      const unnamed = parent.spawnChild(Cracker);
      const named = parent.spawnChild("cracker", Cracker);

      expect(parent.childName).toBeUndefined();
      expect(unnamed.childName).toBeUndefined();
      expect(named.childName).toBe("cracker");

      parent.removeChild("cracker");
      expect(named.childName).toBeUndefined();

      parent.addChild("again", named);
      expect(named.childName).toBe("again");
      named.destroy();
      scene._flushDestroyQueue();
      expect(named.childName).toBeUndefined();
    });

    it("adds and removes a child by reference", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      parent.add(new Transform({ position: new Vec2(100, 0) }));
      const child = scene.spawn(Cracker);

      parent.addChild(child);
      expect(child.parent).toBe(parent);
      expect(parent.children.has(child)).toBe(true);
      expect(child.get(Transform).worldPosition.x).toBe(105);

      expect(parent.removeChild(child)).toBe(child);
      expect(child.parent).toBeNull();
      expect(parent.children.size).toBe(0);
      expect(child.isDestroyed).toBe(false);
      expect(child.get(Transform).worldPosition.x).toBe(5);
    });

    it("removes a named child by reference and frees its name", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      const named = parent.spawnChild("cracker", Cracker);

      expect(parent.removeChild(named)).toBe(named);
      expect(parent.tryGetChild("cracker")).toBeUndefined();
      expect(parent.spawnChild("cracker", Cracker).parent).toBe(parent);
    });

    it("removeChild by reference throws for an entity that is not a child", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      const other = scene.spawn("other");
      const stranger = other.spawnChild(Cracker);

      expect(() => parent.removeChild(stranger)).toThrow(
        'Entity "Cracker" is not a child of "parent", so it cannot be removed from it.',
      );
      expect(stranger.parent).toBe(other);
    });

    it("keeps a named sibling when an unnamed child is destroyed", () => {
      const { scene } = createMockScene();
      const parent = scene.spawn("parent");
      const unnamed = parent.spawnChild(Cracker);
      const named = parent.spawnChild("cracker", Cracker);

      unnamed.destroy();
      scene._flushDestroyQueue();

      expect([...parent.children]).toEqual([named]);
      expect(parent.getChild("cracker")).toBe(named);
    });
  });

  describe("stable identity", () => {
    it("entity.key is undefined when spawned without a key", () => {
      const { scene } = createMockScene();
      const e = scene.spawn("anon");
      expect(e.key).toBeUndefined();
    });

    it("requireKey() throws when no key is set", () => {
      const e = new Entity("loose");
      expect(() => e.requireKey()).toThrow(/Entity "loose".*has no stable key/);
    });

    it("requireKey() returns the key when set", () => {
      const { scene } = createMockScene();
      const e = scene.spawn("npc", { key: "elder" });
      expect(e.requireKey()).toBe("elder");
    });

    it("_setKey rejects re-keying", () => {
      const e = new Entity("once");
      e._setKey("first");
      expect(() => e._setKey("second")).toThrow(/already has key "first"/);
    });
  });
});

describe("Entity activeness", () => {
  class HookComponent extends Component {
    log: string[] = [];
    onEnable() {
      this.log.push("enable");
    }
    onDisable() {
      this.log.push("disable");
    }
  }

  it("is active by default", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    expect(e.activeSelf).toBe(true);
    expect(e.isActive).toBe(true);
  });

  it("setActive(false) clears both bits, setActive(true) restores them", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    e.setActive(false);
    expect(e.activeSelf).toBe(false);
    expect(e.isActive).toBe(false);
    e.setActive(true);
    expect(e.isActive).toBe(true);
  });

  it("a child of a dormant parent is dormant but keeps its own bit", () => {
    const { scene } = createMockScene();
    const parent = scene.spawn("parent");
    const child = parent.spawnChild("child");
    parent.setActive(false);
    expect(child.activeSelf).toBe(true);
    expect(child.isActive).toBe(false);
    parent.setActive(true);
    expect(child.isActive).toBe(true);
  });

  it("a child deactivated on its own stays dormant when the parent wakes", () => {
    const { scene } = createMockScene();
    const parent = scene.spawn("parent");
    const child = parent.spawnChild("child");
    const comp = child.add(new HookComponent());
    child.setActive(false);
    parent.setActive(false);
    comp.log.length = 0;

    parent.setActive(true);
    expect(child.isActive).toBe(false);
    expect(comp.log).toEqual([]);
  });

  it("fires no hooks while spawning a child under a dormant parent", () => {
    const { scene } = createMockScene();
    const parent = scene.spawn("parent");
    parent.setActive(false);

    // The component has to be added from `setup()`. That runs inside the
    // spawn, before the parent link exists, which is the window being guarded —
    // adding it after `spawnChild` returns exercises nothing.
    let comp!: HookComponent;
    class Kid extends Entity {
      setup() {
        comp = this.add(new HookComponent());
      }
    }
    const child = parent.spawnChild("child", Kid);
    expect(child.isActive).toBe(false);
    expect(comp.log).toEqual([]);

    parent.setActive(true);
    expect(comp.log).toEqual(["enable"]);
  });

  it("leaves an entity setup() spawns on its own active, even under a dormant parent", () => {
    const { scene } = createMockScene();
    class Turret extends Entity {
      sibling?: Entity;
      setup() {
        // Not a child — an independent entity that must not inherit the
        // child's spawn-time suppression, since nothing would resync it.
        this.sibling = this.scene.spawn("sibling");
      }
    }
    const parent = scene.spawn("parent");
    parent.setActive(false);

    const turret = parent.spawnChild("turret", Turret);
    expect(turret.isActive).toBe(false);
    expect(turret.sibling!.isActive).toBe(true);
  });

  it("refuses to spawn or take a child once destroyed", () => {
    const { scene } = createMockScene();
    const parent = scene.spawn("parent");
    const orphan = scene.spawn("orphan");
    parent.destroy();

    // The destruction cascade has already run, so a child attached now would
    // outlive the parent in the scene.
    expect(() => parent.spawnChild("child")).toThrow(/destroyed/);
    expect(() => parent.addChild("child", orphan)).toThrow(/destroyed/);
  });

  it("refuses a child that belongs to another scene", () => {
    const { scene: sceneA } = createMockScene("A");
    const { scene: sceneB } = createMockScene("B");
    const parent = sceneA.spawn("parent");
    const child = sceneB.spawn("child");

    expect(() => parent.addChild("child", child)).toThrow(
      'Entity "child" belongs to scene "B" and cannot be a child of "parent" in scene "A".',
    );
    expect(child.parent).toBeNull();
    expect(parent.children.size).toBe(0);
    expect(child.scene).toBe(sceneB);
  });

  it("accepts a same-scene child and a scene-less parent", () => {
    const { scene } = createMockScene("A");
    const parent = scene.spawn("parent");
    const sibling = scene.spawn("sibling");
    parent.addChild("sibling", sibling);
    expect(parent.getChild("sibling")).toBe(sibling);

    const loose = new Entity("loose");
    const inScene = scene.spawn("inScene");
    loose.addChild("inScene", inScene);
    expect(loose.getChild("inScene")).toBe(inScene);
    expect(inScene.scene).toBe(scene);
  });

  it("does not reactivate a destroyed child when the parent wakes", () => {
    const { scene } = createMockScene();
    const parent = scene.spawn("parent");
    const child = parent.spawnChild("child");
    const comp = child.add(new HookComponent());
    child.destroy();
    parent.setActive(false);
    comp.log.length = 0;

    parent.setActive(true);
    expect(child.isActive).toBe(false);
    expect(comp.log).toEqual([]);
  });

  it("propagates through grandchildren", () => {
    const { scene } = createMockScene();
    const root = scene.spawn("root");
    const mid = root.spawnChild("mid");
    const leaf = mid.spawnChild("leaf");
    root.setActive(false);
    expect(leaf.isActive).toBe(false);
    root.setActive(true);
    expect(leaf.isActive).toBe(true);
  });

  it("does not propagate a stale activation to children after an onEnable deactivates the entity", () => {
    const { scene } = createMockScene();
    const parent = scene.spawn("parent");
    const child = parent.spawnChild("child");
    let armed = false;
    class ReentrantComponent extends Component {
      onEnable() {
        if (armed) this.entity.setActive(false);
      }
    }
    parent.add(new ReentrantComponent());
    parent.setActive(false);

    armed = true;
    parent.setActive(true);

    // The onEnable hook re-deactivated `parent` mid-propagation. Its own
    // reentrant call already pushed `false` to `child` — the outer call must
    // not overwrite that with the stale `true` it started with.
    expect(parent.isActive).toBe(false);
    expect(child.isActive).toBe(false);
  });

  it("does not propagate a stale deactivation to children after an onDisable reactivates the entity", () => {
    const { scene, context } = createMockScene();
    const parent = scene.spawn("parent");
    const child = parent.spawnChild("child");
    let armed = false;
    class ReentrantComponent extends Component {
      onDisable() {
        if (armed) this.entity.setActive(true);
      }
    }
    const queries = context.resolve(QueryCacheKey) as QueryCache;
    const live = queries.register([ReentrantComponent]);
    const component = parent.add(new ReentrantComponent());

    armed = true;
    parent.setActive(false);

    // The onDisable hook reactivated `parent` mid-propagation. Its own
    // reentrant call already pushed `true` to `child` — the outer call must
    // not overwrite that with the stale `false` it started with.
    expect(parent.isActive).toBe(true);
    expect(child.isActive).toBe(true);
    expect(component.effectiveEnabled).toBe(true);
    expect(live.first).toBe(parent);
    expect(queries.queryOnce([ReentrantComponent]).first).toBe(parent);
  });

  it("stops a stale sibling cascade when a child reactivates its parent", () => {
    const { scene } = createMockScene();
    const parent = scene.spawn("parent");
    const first = parent.spawnChild("first");
    const second = parent.spawnChild("second");
    class WakeParent extends Component {
      override onDisable(): void {
        parent.setActive(true);
      }
    }
    first.add(new WakeParent());
    parent.setActive(false);

    expect(parent.isActive).toBe(true);
    expect(first.isActive).toBe(true);
    expect(second.isActive).toBe(true);
  });

  it("re-parenting under a dormant parent puts the subtree to sleep", () => {
    const { scene } = createMockScene();
    const dormant = scene.spawn("dormant");
    dormant.setActive(false);
    const loose = scene.spawn("loose");
    const leaf = loose.spawnChild("leaf");
    expect(leaf.isActive).toBe(true);

    dormant.addChild("adopted", loose);
    expect(loose.isActive).toBe(false);
    expect(leaf.isActive).toBe(false);

    dormant.removeChild("adopted");
    expect(loose.isActive).toBe(true);
    expect(leaf.isActive).toBe(true);
  });

  it("spawns a child of a dormant parent without an enable/disable round trip", () => {
    const { scene, context } = createMockScene();
    const queries = context.resolve(QueryCacheKey) as QueryCache;
    const query = queries.register([HookComponent]);
    const parent = scene.spawn("parent");
    parent.setActive(false);

    class Child extends Entity {
      comp!: HookComponent;
      override setup(): void {
        this.comp = this.add(new HookComponent());
      }
    }
    const child = parent.spawnChild("child", Child);

    expect(child.isActive).toBe(false);
    expect(child.activeSelf).toBe(true);
    expect(child.comp.log).toEqual([]);
    expect(query.size).toBe(0);

    parent.setActive(true);
    expect(child.comp.log).toEqual(["enable"]);
    expect(query.size).toBe(1);
  });

  it("does not write per-component enabled flags", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    const comp = e.add(new HookComponent());
    comp.enabled = false;
    e.setActive(false);
    e.setActive(true);
    expect(comp.enabled).toBe(false);
    expect(comp.effectiveEnabled).toBe(false);
  });

  it("fires onEnable when a component is added to an active entity", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    const comp = e.add(new HookComponent());
    expect(comp.log).toEqual(["enable"]);
    expect(comp.effectiveEnabled).toBe(true);
  });

  it("fires no hook when a component is added to a dormant entity", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    e.setActive(false);
    const comp = e.add(new HookComponent());
    expect(comp.log).toEqual([]);
    expect(comp.effectiveEnabled).toBe(false);
    e.setActive(true);
    expect(comp.log).toEqual(["enable"]);
  });

  it("fires the hooks on each activeness flip, once per flip", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    const comp = e.add(new HookComponent());
    comp.log.length = 0;
    e.setActive(false);
    e.setActive(false);
    e.setActive(true);
    expect(comp.log).toEqual(["disable", "enable"]);
  });

  it("fires the hooks when `enabled` is written directly", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    const comp = e.add(new HookComponent());
    comp.log.length = 0;
    comp.enabled = false;
    comp.enabled = true;
    expect(comp.log).toEqual(["disable", "enable"]);
  });

  it("fires onDisable before onDestroy when a component is removed", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    class OrderedComponent extends HookComponent {
      override onDestroy() {
        this.log.push("destroy");
      }
    }
    const comp = e.add(new OrderedComponent());
    comp.log.length = 0;
    e.remove(OrderedComponent);
    expect(comp.log).toEqual(["disable", "destroy"]);
  });

  it("fires onDisable before onDestroy when the entity is destroyed", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    class OrderedComponent extends HookComponent {
      override onDestroy() {
        this.log.push("destroy");
      }
    }
    const comp = e.add(new OrderedComponent());
    comp.log.length = 0;
    e.destroy();
    scene._flushDestroyQueue();
    expect(comp.log).toEqual(["disable", "destroy"]);
  });

  it("destroy() deactivates the entity immediately, before the destroy queue flushes", () => {
    const { scene, context } = createMockScene();
    const queries = context.resolve(QueryCacheKey) as QueryCache;
    const query = queries.register([HookComponent]);
    const e = scene.spawn("e");
    const comp = e.add(new HookComponent());
    comp.log.length = 0;
    expect(query.size).toBe(1);

    e.destroy();

    expect(e.isActive).toBe(false);
    expect(comp.log).toEqual(["disable"]);
    expect(query.size).toBe(0);
    // Not flushed yet: still in the scene and not yet destroyed-for-real.
    expect(scene.getEntities().has(e)).toBe(true);
    expect(e.isDestroyed).toBe(true);
  });

  it("skips onDisable at teardown for an already-dormant entity", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    const comp = e.add(new HookComponent());
    e.setActive(false);
    comp.log.length = 0;
    e.destroy();
    scene._flushDestroyQueue();
    expect(comp.log).toEqual([]);
  });

  it("propagates a throwing onDisable to the caller", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    class ThrowingComponent extends Component {
      onDisable() {
        throw new Error("boom");
      }
    }
    e.add(new ThrowingComponent());
    expect(() => e.setActive(false)).toThrow("boom");
  });
});

describe("Entity subclass-aware lookup", () => {
  abstract class Base extends Component {
    abstract readonly label: string;
  }
  class Sub extends Base {
    readonly label = "sub";
  }
  class Sub2 extends Base {
    readonly label = "sub2";
  }
  class Unrelated extends Component {}

  it("has() matches a base class through a subclass instance", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    const sub = e.add(new Sub());

    expect(e.has(Base)).toBe(true);
    expect(e.has(Sub)).toBe(true);
    expect(e.has(Sub2)).toBe(false);
    expect(e.has(Unrelated)).toBe(false);

    e.remove(Sub);
    expect(e.has(Base)).toBe(false);
    expect(e.has(Sub)).toBe(false);
    expect(sub.label).toBe("sub");
  });

  it("getAll(cls) lists every assignable component in add order", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    expect(e.getAll(Base)).toEqual([]);

    const sub2 = e.add(new Sub2());
    const sub = e.add(new Sub());
    expect(e.getAll(Base)).toEqual([sub2, sub]);
    expect(e.getAll(Sub)).toEqual([sub]);
    expect([...e.getAll()]).toEqual([sub2, sub]);
  });

  it("get()/tryGet() prefer an exact match, then the single assignable one", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");

    expect(e.tryGet(Base)).toBeUndefined();
    expect(() => e.get(Base)).toThrow("does not have component Base");

    const sub = e.add(new Sub());
    expect(e.get(Base)).toBe(sub);
    expect(e.tryGet(Base)).toBe(sub);
    expect(e.get(Sub)).toBe(sub);

    e.add(new Sub2());
    expect(() => e.get(Base)).toThrow(
      'Entity "e" has 2 components assignable to Base (Sub, Sub2); use getAll(Base).',
    );
    expect(() => e.tryGet(Base)).toThrow("use getAll(Base)");
  });

  it("a walk in flight visits every member present when it started", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    const sub = e.add(new Sub());
    const sub2 = e.add(new Sub2());

    const seen: Component[] = [];
    for (const c of e.getAll(Base)) {
      seen.push(c);
      e.remove(Sub2);
    }
    expect(seen).toEqual([sub, sub2]);
    expect(e.getAll(Base)).toEqual([sub]);
  });

  it("still rejects a second instance of the same exact class", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    e.add(new Sub());
    expect(() => e.add(new Sub())).toThrow("already has component Sub");
  });

  it("clears the index when the entity is destroyed", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    e.add(new Sub());
    e.destroy();
    scene._flushDestroyQueue();
    expect(e.has(Base)).toBe(false);
    expect(e.getAll(Base)).toEqual([]);
  });
});

describe("Entity lookup with a concrete base class", () => {
  class Agent extends Component {}
  class PhysicsAgent extends Agent {}

  it("get(Base) returns the exact instance when base and subclass coexist", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    const sub = e.add(new PhysicsAgent());
    const base = e.add(new Agent());

    expect(e.get(Agent)).toBe(base);
    expect(e.tryGet(Agent)).toBe(base);
    expect(e.get(PhysicsAgent)).toBe(sub);
    expect(e.getAll(Agent)).toEqual([sub, base]);
  });

  it("get(Base) returns the subclass instance when it is the only match", () => {
    const { scene } = createMockScene();
    const e = scene.spawn("e");
    const sub = e.add(new PhysicsAgent());

    expect(e.get(Agent)).toBe(sub);
    expect(e.has(Agent)).toBe(true);
    expect(e.getAll(Agent)).toEqual([sub]);
  });
});
