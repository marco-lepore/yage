import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- Rapier mocks (hoisted) ----
const { mocks } = vi.hoisted(() => {
  let nextBodyHandle = 0;
  let nextColliderHandle = 0;

  class MockRigidBodyDesc {
    static dynamic() {
      return new MockRigidBodyDesc();
    }
    static fixed() {
      return new MockRigidBodyDesc();
    }
    static kinematicPositionBased() {
      return new MockRigidBodyDesc();
    }
    setLinearDamping() {
      return this;
    }
    setAngularDamping() {
      return this;
    }
    lockRotations() {
      return this;
    }
    setGravityScale() {
      return this;
    }
    setCcdEnabled() {
      return this;
    }
  }

  class MockCollider {
    handle: number;
    constructor() {
      this.handle = nextColliderHandle++;
    }
    isSensor() {
      return false;
    }
    setEnabled() {}
  }

  class MockRigidBody {
    handle: number;
    _translation = { x: 0, y: 0 };
    _rotation = 0;
    _linvel = { x: 0, y: 0 };
    _angvel = 0;
    _colliders: MockCollider[] = [];
    _bodyType: string;

    setNextKinematicTranslationSpy = vi.fn();
    setNextKinematicRotationSpy = vi.fn();

    constructor(bodyType = "dynamic") {
      this.handle = nextBodyHandle++;
      this._bodyType = bodyType;
    }

    translation() {
      return { ...this._translation };
    }
    rotation() {
      return this._rotation;
    }
    linvel() {
      return { ...this._linvel };
    }
    angvel() {
      return this._angvel;
    }
    setTranslation(t: { x: number; y: number }) {
      this._translation = { ...t };
    }
    setRotation(r: number) {
      this._rotation = r;
    }
    setLinvel() {}
    setAngvel() {}
    addForce() {}
    applyImpulse() {}
    addTorque() {}
    setNextKinematicTranslation(t: { x: number; y: number }) {
      this._translation = { ...t };
      this.setNextKinematicTranslationSpy(t);
    }
    setNextKinematicRotation(r: number) {
      this._rotation = r;
      this.setNextKinematicRotationSpy(r);
    }
    isDynamic() {
      return this._bodyType === "dynamic";
    }
    isFixed() {
      return this._bodyType === "fixed";
    }
    isKinematic() {
      return this._bodyType === "kinematic";
    }
    /** Rapier's `setBodyType` value → the mock's body kind. */
    setBodyType(type: number) {
      this._bodyType =
        type === 1 ? "fixed" : type === 2 ? "kinematic" : "dynamic";
    }
    recomputeMassPropertiesFromColliders() {}
    numColliders() {
      return this._colliders.length;
    }
    collider(i: number) {
      return this._colliders[i];
    }
    sleep() {}
    wakeUp() {}
    setEnabled() {}
    resetForces() {}
    resetTorques() {}
  }

  class MockColliderDesc {
    static cuboid() {
      return new MockColliderDesc();
    }
    static ball() {
      return new MockColliderDesc();
    }
    static capsule() {
      return new MockColliderDesc();
    }
    static convexHull() {
      return new MockColliderDesc();
    }
    setTranslation() {
      return this;
    }
    setRestitution() {
      return this;
    }
    setFriction() {
      return this;
    }
    setDensity() {
      return this;
    }
    setSensor() {
      return this;
    }
    setCollisionGroups() {
      return this;
    }
    setActiveEvents() {
      return this;
    }
    setActiveCollisionTypes() {
      return this;
    }
  }

  class MockEventQueue {
    drainCollisionEvents() {}
    free() {}
  }

  class MockWorld {
    gravity = { x: 0, y: 0 };
    timestep = 0;
    _bodies = new Map<number, MockRigidBody>();
    _colliders = new Map<number, MockCollider>();
    stepSpy = vi.fn();

    constructor(gravity: { x: number; y: number }) {
      this.gravity = { ...gravity };
    }

    step(eq: MockEventQueue) {
      this.stepSpy(eq);
    }

    createRigidBody(desc: MockRigidBodyDesc): MockRigidBody {
      const body = new MockRigidBody(
        (desc as unknown as { _type?: string })._type ?? "dynamic",
      );
      this._bodies.set(body.handle, body);
      return body;
    }

    createCollider(
      _desc: MockColliderDesc,
      parent: MockRigidBody,
    ): MockCollider {
      const collider = new MockCollider();
      parent._colliders.push(collider);
      this._colliders.set(collider.handle, collider);
      return collider;
    }

    getRigidBody(handle: number) {
      return this._bodies.get(handle);
    }

    getCollider(handle: number) {
      return this._colliders.get(handle);
    }

    removeRigidBody(body: MockRigidBody) {
      this._bodies.delete(body.handle);
    }

    free() {}
  }

  function resetHandles() {
    nextBodyHandle = 0;
    nextColliderHandle = 0;
  }

  return {
    mocks: {
      MockWorld,
      MockRigidBody,
      MockRigidBodyDesc,
      MockColliderDesc,
      MockEventQueue,
      resetHandles,
    },
  };
});

vi.mock("@dimforge/rapier2d", () => ({
  default: {
    World: mocks.MockWorld,
    RigidBodyDesc: mocks.MockRigidBodyDesc,
    ColliderDesc: mocks.MockColliderDesc,
    EventQueue: mocks.MockEventQueue,
    ActiveEvents: { COLLISION_EVENTS: 1, CONTACT_FORCE_EVENTS: 2 },
    QueryFilterFlags: { EXCLUDE_SENSORS: 8, EXCLUDE_SOLIDS: 16 },
    RigidBodyType: {
      Dynamic: 0,
      Fixed: 1,
      KinematicPositionBased: 2,
      KinematicVelocityBased: 3,
    },
    ActiveCollisionTypes: { ALL: 60943 },
  },
}));

import { Transform, Vec2, Phase, SceneTime, SceneTimeKey } from "@yagejs/core";
import { RigidBodyComponent } from "./RigidBodyComponent.js";
import type { PhysicsWorld } from "./PhysicsWorld.js";
import { PhysicsSystem } from "./PhysicsSystem.js";
import { MAX_PHYSICS_STEPS_PER_UPDATE } from "./stepSchedule.js";
import {
  createPhysicsTestContext,
  createTestScene,
  spawnEntityInScene,
} from "./test-helpers.js";

describe("PhysicsSystem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resetHandles();
  });

  it("has phase FixedUpdate and priority 0", async () => {
    const system = new PhysicsSystem();
    expect(system.phase).toBe(Phase.FixedUpdate);
    expect(system.priority).toBe(0);
  });

  describe("update", () => {
    it("steps physicsWorld with the seconds dt directly", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform());
      entity.add(new RigidBodyComponent({ type: "dynamic" }));

      // Get underlying mock world
      const world = (
        physicsWorld as unknown as {
          world: InstanceType<typeof mocks.MockWorld>;
        }
      ).world;

      system.update(1 / 60); // seconds

      expect(world.stepSpy).toHaveBeenCalled();
      expect(world.timestep).toBeCloseTo(1 / 60);
    });

    it("stores prev state before updating curr for dynamic bodies", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext({
        pixelsPerMeter: 50,
      });
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform({ position: new Vec2(100, 200) }));
      const rb = entity.add(new RigidBodyComponent({ type: "dynamic" }));

      // Simulate Rapier updating position after step
      const body = physicsWorld.getBody(
        rb._bodyHandle,
      ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
      body._translation = { x: 2.2, y: 4.2 }; // meters = 110px, 210px
      body._rotation = 0.5;

      system.update(16.67);

      // prev should be the old position
      expect(rb._prevPositionX).toBeCloseTo(100);
      expect(rb._prevPositionY).toBeCloseTo(200);

      // curr should be updated from Rapier
      expect(rb._currPositionX).toBeCloseTo(110);
      expect(rb._currPositionY).toBeCloseTo(210);
      expect(rb._currRotation).toBeCloseTo(0.5);
    });

    it("drives kinematic bodies from the captured target, not the Transform", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext({
        pixelsPerMeter: 50,
      });
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      const transform = entity.add(
        new Transform({ position: new Vec2(150, 250) }),
      );
      const rb = entity.add(new RigidBodyComponent({ type: "kinematic" }));

      const body = physicsWorld.getBody(
        rb._bodyHandle,
      ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
      body._bodyType = "kinematic";

      // The Transform holds the interpolated pose at step time (tracked by
      // the last-written fields); only the captured target may drive the
      // body.
      transform.setPosition(999, 999);
      rb._lastWrittenPositionX = 999;
      rb._lastWrittenPositionY = 999;
      rb._kinematicTargetPositionX = 200;
      rb._kinematicTargetPositionY = 300;
      rb._kinematicTargetRotation = 0.5;

      system.update(16.67);

      expect(body.setNextKinematicTranslationSpy).toHaveBeenCalledWith({
        x: 4, // 200/50
        y: 6, // 300/50
      });
      expect(body.setNextKinematicRotationSpy).toHaveBeenCalledWith(0.5);
    });

    function kinematicFixture(
      physicsWorld: PhysicsWorld,
      rb: RigidBodyComponent,
    ): InstanceType<typeof mocks.MockRigidBody> {
      const body = physicsWorld.getBody(
        rb._bodyHandle,
      ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
      body._bodyType = "kinematic";
      return body;
    }

    it.each([
      [2, [0.5, 1]],
      [3, [1 / 3, 2 / 3, 1]],
    ])(
      "moves a kinematic body by each step's share of the update at time scale %s",
      async (scale, fractions) => {
        const { scene, physicsWorld, context } = await createPhysicsTestContext(
          { pixelsPerMeter: 50 },
        );
        const system = new PhysicsSystem();
        system._setContext(context);
        const entity = spawnEntityInScene(scene, "test");
        entity.add(new Transform());
        const rb = entity.add(new RigidBodyComponent({ type: "kinematic" }));
        const body = kinematicFixture(physicsWorld, rb);

        rb._kinematicTargetPositionX = 300;
        rb._kinematicTargetPositionY = 150;
        rb._kinematicTargetRotation = 1;
        scene.timeScale = scale;
        system.update(16.67);

        const translations = body.setNextKinematicTranslationSpy.mock.calls.map(
          ([t]) => t as { x: number; y: number },
        );
        expect(translations).toHaveLength(fractions.length);
        fractions.forEach((fraction, step) => {
          expect(translations[step]?.x).toBeCloseTo(6 * fraction); // 300 px at 50 px/m
          expect(translations[step]?.y).toBeCloseTo(3 * fraction);
        });
        expect(translations.at(-1)).toEqual({ x: 6, y: 3 });
        const rotations = body.setNextKinematicRotationSpy.mock.calls.map(
          ([r]) => r as number,
        );
        expect(rotations[0]).toBeCloseTo(fractions[0] ?? 0);
        expect(rotations.at(-1)).toBe(1);
      },
    );

    it.each([0.5, 1.5, 2.5])(
      "moves a kinematic body at a steady speed at time scale %s",
      async (scale) => {
        const { scene, physicsWorld, context } = await createPhysicsTestContext(
          { pixelsPerMeter: 50 },
        );
        const system = new PhysicsSystem();
        system._setContext(context);
        const entity = spawnEntityInScene(scene, "test");
        const transform = entity.add(new Transform());
        const rb = entity.add(new RigidBodyComponent({ type: "kinematic" }));
        const body = kinematicFixture(physicsWorld, rb);
        scene.timeScale = scale;

        // The game moves the body 2 px per step of scene time each update.
        let x = 0;
        for (let update = 0; update < 8; update++) {
          x += 2 * scale;
          transform.setPosition(x, 0);
          system.update(16.67);
          // The Transform keeps the game's position, even when the body
          // ends the update short of it.
          expect(transform.position.x).toBeCloseTo(x);
        }

        const positions = body.setNextKinematicTranslationSpy.mock.calls.map(
          ([t]) => (t as { x: number }).x * 50,
        );
        expect(positions.length).toBeGreaterThan(2);
        positions.forEach((position, step) => {
          expect(position).toBeCloseTo(2 * (step + 1));
        });
      },
    );

    it.each([
      [0.5, 1],
      [1, 1],
      [1.5, 2],
      [2.5, 3],
      [10, MAX_PHYSICS_STEPS_PER_UPDATE],
    ])(
      "reports the time the next update has to simulate at time scale %s",
      async (scale, steps) => {
        const { scene, physicsWorld, context } =
          await createPhysicsTestContext();
        const system = new PhysicsSystem();
        system._setContext(context);
        scene.timeScale = scale;

        // The first update leaves the part of its time that does not fill
        // a whole step for the next one.
        system.update(1 / 60);

        expect(physicsWorld.nextUpdateTime).toBeCloseTo(steps / 60);
      },
    );

    it("reports no time for the next update while the scene is frozen", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);
      scene.timeScale = 1.5;
      system.update(1 / 60);

      scene.timeScale = 0;

      expect(physicsWorld.nextUpdateTime).toBe(0);
    });

    it("spreads a kinematic move over the time the next update has to simulate", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext({
        pixelsPerMeter: 50,
      });
      const system = new PhysicsSystem();
      system._setContext(context);
      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform());
      const rb = entity.add(new RigidBodyComponent({ type: "kinematic" }));
      const body = kinematicFixture(physicsWorld, rb);
      scene.timeScale = 1.5;
      system.update(1 / 60);
      body.setNextKinematicTranslationSpy.mockClear();

      const time = physicsWorld.nextUpdateTime;
      rb._kinematicTargetPositionX = 300;
      system.update(1 / 60);

      const first = body.setNextKinematicTranslationSpy.mock.calls[0]?.[0] as {
        x: number;
      };
      expect(first.x * 50).toBeCloseTo((300 / time) * (1 / 60));
    });

    it("puts a kinematic target back into the Transform on an update that runs no step", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);
      const entity = spawnEntityInScene(scene, "test");
      const transform = entity.add(new Transform());
      const rb = entity.add(new RigidBodyComponent({ type: "kinematic" }));
      const body = kinematicFixture(physicsWorld, rb);
      scene.timeScale = 0.5;

      // The interpolation pass left the body's trailing pose in the Transform.
      transform.setPosition(4, 0);
      transform.setRotation(0.2);
      rb._lastWrittenPositionX = 4;
      rb._lastWrittenPositionY = 0;
      rb._lastWrittenRotation = 0.2;
      rb._kinematicTargetPositionX = 10;
      rb._kinematicTargetPositionY = 0;
      rb._kinematicTargetRotation = 0.5;
      system.update(16.67);

      expect(body.setNextKinematicTranslationSpy).not.toHaveBeenCalled();
      // A game that adds to its last write builds on the target.
      transform.translate(2, 0);
      transform.rotate(0.1);
      expect(transform.position.x).toBe(12);
      expect(transform.rotation).toBeCloseTo(0.6);
    });

    it("turns a kinematic body the short way across ±π over an update's steps", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);
      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform());
      const rb = entity.add(new RigidBodyComponent({ type: "kinematic" }));
      const body = kinematicFixture(physicsWorld, rb);
      body._rotation = 3;
      rb._kinematicTargetRotation = -3;
      scene.timeScale = 2;
      system.update(16.67);

      const rotations = body.setNextKinematicRotationSpy.mock.calls.map(
        ([r]) => r as number,
      );
      // Halfway from 3 to -3 the short way is π, not 0.
      expect(Math.abs(rotations[0] ?? 0)).toBeCloseTo(Math.PI);
      expect(rotations[1]).toBe(-3);
    });

    it("syncs kinematic curr from the body pose after the step", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext({
        pixelsPerMeter: 50,
      });
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform({ position: new Vec2(100, 100) }));
      const rb = entity.add(new RigidBodyComponent({ type: "kinematic" }));

      const body = physicsWorld.getBody(
        rb._bodyHandle,
      ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
      body._bodyType = "kinematic";

      rb._kinematicTargetPositionX = 150;
      rb._kinematicTargetPositionY = 200;

      system.update(16.67);

      // The mock adopts the queued pose immediately, so postStep reads it.
      expect(rb._currPositionX).toBeCloseTo(150);
      expect(rb._currPositionY).toBeCloseTo(200);
    });

    it("restores the reached pose into an untouched kinematic Transform, but not over a pending write", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext({
        pixelsPerMeter: 50,
      });
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      const transform = entity.add(
        new Transform({ position: new Vec2(100, 100) }),
      );
      const rb = entity.add(new RigidBodyComponent({ type: "kinematic" }));

      const body = physicsWorld.getBody(
        rb._bodyHandle,
      ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
      body._bodyType = "kinematic";

      // Untouched Transform (still holds what physics last wrote): the
      // reached pose is restored so fixedUpdate authors accumulate on it.
      rb._kinematicTargetPositionX = 150;
      rb._kinematicTargetPositionY = 200;
      system.update(16.67);
      expect(transform.position.x).toBeCloseTo(150);
      expect(transform.position.y).toBeCloseTo(200);

      // A game write that interpolation hasn't captured yet must survive
      // the step untouched.
      transform.setPosition(400, 500);
      system.update(16.67);
      expect(transform.position.x).toBe(400);
      expect(transform.position.y).toBe(500);
    });

    it("does not sync static bodies to Rapier", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform({ position: new Vec2(100, 100) }));
      const rb = entity.add(new RigidBodyComponent({ type: "static" }));

      const body = physicsWorld.getBody(
        rb._bodyHandle,
      ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
      body._bodyType = "fixed";

      system.update(16.67);

      // Static body should not have kinematic methods called
      expect(body.setNextKinematicTranslationSpy).not.toHaveBeenCalled();
      // And isDynamic is false so curr shouldn't be updated from Rapier
    });

    it("updates Transform for dynamic bodies after step", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext({
        pixelsPerMeter: 50,
      });
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      const transform = entity.add(new Transform());
      const rb = entity.add(new RigidBodyComponent({ type: "dynamic" }));

      const body = physicsWorld.getBody(
        rb._bodyHandle,
      ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
      body._translation = { x: 3, y: 4 }; // meters = 150px, 200px
      body._rotation = 1.0;

      system.update(16.67);

      expect(transform.position.x).toBeCloseTo(150);
      expect(transform.position.y).toBeCloseTo(200);
      expect(transform.rotation).toBeCloseTo(1.0);
    });

    it("processes collision events", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      // Spy on processCollisionEvents
      const spy = vi.spyOn(physicsWorld, "processCollisionEvents");

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform());
      entity.add(new RigidBodyComponent({ type: "dynamic" }));

      system.update(16.67);

      expect(spy).toHaveBeenCalled();
    });

    it("skips destroyed entities", async () => {
      const { scene, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform());
      entity.add(new RigidBodyComponent({ type: "dynamic" }));

      entity.destroy(); // Mark for destruction

      // Should not throw
      system.update(16.67);
    });

    it("handles empty scene", async () => {
      const { context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      // Should not throw
      system.update(16.67);
    });

    it("does not step world when scene is paused", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform());
      entity.add(new RigidBodyComponent({ type: "dynamic" }));

      const world = (
        physicsWorld as unknown as {
          world: InstanceType<typeof mocks.MockWorld>;
        }
      ).world;

      // First update to initialize
      system.update(16.67);
      world.stepSpy.mockClear();

      // Pause the scene — activeScenes should be empty
      scene.paused = true;
      system.update(16.67);

      expect(world.stepSpy).not.toHaveBeenCalled();
    });

    it("resumes stepping when scene is unpaused", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform());
      entity.add(new RigidBodyComponent({ type: "dynamic" }));

      const world = (
        physicsWorld as unknown as {
          world: InstanceType<typeof mocks.MockWorld>;
        }
      ).world;

      // Pause
      scene.paused = true;
      system.update(16.67);
      world.stepSpy.mockClear();

      // Resume
      scene.paused = false;
      system.update(16.67);

      expect(world.stepSpy).toHaveBeenCalled();
    });

    it("delivers collision events after every step of a multi-step tick", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);
      scene.timeScale = 2;

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform());
      entity.add(new RigidBodyComponent({ type: "dynamic" }));

      const log: string[] = [];
      const world = (
        physicsWorld as unknown as {
          world: InstanceType<typeof mocks.MockWorld>;
        }
      ).world;
      world.stepSpy.mockImplementation(() => log.push("step"));
      vi.spyOn(physicsWorld, "processCollisionEvents").mockImplementation(
        () => {
          log.push("processCollisionEvents");
        },
      );

      system.update(1 / 60);

      expect(log).toEqual([
        "step",
        "processCollisionEvents",
        "step",
        "processCollisionEvents",
      ]);
    });

    it("steps two scenes with different timeScales independently", async () => {
      const { scene, manager, sceneManager, context } =
        await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      // Scene 1: timeScale 1 (default)
      const e1 = spawnEntityInScene(scene, "e1");
      e1.add(new Transform());
      e1.add(new RigidBodyComponent({ type: "dynamic" }));

      // Scene 2: timeScale 2
      const scene2 = await createTestScene(sceneManager, "scene2", {
        pauseBelow: false,
      });
      scene2.timeScale = 2;
      const world2 = manager.getOrCreateWorld(scene2);
      const e2 = spawnEntityInScene(scene2, "e2");
      e2.add(new Transform());
      e2.add(new RigidBodyComponent({ type: "dynamic" }));

      const mockWorld1 = (
        manager.getContext(scene)!.world as unknown as {
          world: InstanceType<typeof mocks.MockWorld>;
        }
      ).world;
      const mockWorld2 = (
        world2 as unknown as { world: InstanceType<typeof mocks.MockWorld> }
      ).world;

      system.update(16.67);

      // Scene 1 at timeScale 1: accumulator = 16.67, one step
      expect(mockWorld1.stepSpy).toHaveBeenCalledTimes(1);
      // Scene 2 at timeScale 2: accumulator = 33.34, two steps
      expect(mockWorld2.stepSpy).toHaveBeenCalledTimes(2);
    });

    it("steps under SceneTime.effectiveScale — a freeze stops the world", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);
      const time = new SceneTime(scene);
      scene.registerScoped(SceneTimeKey, time);

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform());
      entity.add(new RigidBodyComponent({ type: "dynamic" }));

      const world = (
        physicsWorld as unknown as {
          world: InstanceType<typeof mocks.MockWorld>;
        }
      ).world;

      // Frozen: accumulator never grows, no steps.
      const handle = time.freezeFor(10);
      time._tick(0); // a request applies from the next frame
      system.update(16.67);
      expect(world.stepSpy).not.toHaveBeenCalled();

      // Released: stepping resumes at full speed.
      handle.release();
      time._tick(0);
      system.update(16.67);
      expect(world.stepSpy).toHaveBeenCalledTimes(1);
    });

    it("ignores entity.timeScale — step count is driven by scene.timeScale only", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      // Two bodies in the same shared world with wildly different
      // per-entity timeScales. The world steps once per scaled fixed tick
      // regardless — there is no per-body time.
      const frozen = spawnEntityInScene(scene, "frozen");
      frozen.timeScale = 0;
      frozen.add(new Transform());
      frozen.add(new RigidBodyComponent({ type: "dynamic" }));

      const fast = spawnEntityInScene(scene, "fast");
      fast.timeScale = 8;
      fast.add(new Transform());
      fast.add(new RigidBodyComponent({ type: "dynamic" }));

      const world = (
        physicsWorld as unknown as {
          world: InstanceType<typeof mocks.MockWorld>;
        }
      ).world;

      // scene.timeScale defaults to 1 → exactly one step for 16.67ms.
      system.update(16.67);
      expect(world.stepSpy).toHaveBeenCalledTimes(1);
    });

    it("per-scene accumulators are independent", async () => {
      const { scene, manager, sceneManager, context } =
        await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      const e1 = spawnEntityInScene(scene, "e1");
      e1.add(new Transform());
      e1.add(new RigidBodyComponent({ type: "dynamic" }));

      // Scene 2 with timeScale 0.5
      const scene2 = await createTestScene(sceneManager, "scene2", {
        pauseBelow: false,
      });
      scene2.timeScale = 0.5;
      manager.getOrCreateWorld(scene2);
      const e2 = spawnEntityInScene(scene2, "e2");
      e2.add(new Transform());
      e2.add(new RigidBodyComponent({ type: "dynamic" }));

      // First frame: scene1 accumulates 16.67 (steps once), scene2 accumulates 8.335 (no step)
      system.update(16.67);

      const ctx1 = manager.getContext(scene)!;
      const ctx2 = manager.getContext(scene2)!;

      expect(ctx1.accumulator).toBeCloseTo(0);
      expect(ctx2.accumulator).toBeCloseTo(8.335);

      // Second frame: scene2 now has 16.67, should step once
      const mockWorld2 = (
        ctx2.world as unknown as { world: InstanceType<typeof mocks.MockWorld> }
      ).world;
      mockWorld2.stepSpy.mockClear();

      system.update(16.67);
      expect(mockWorld2.stepSpy).toHaveBeenCalledTimes(1);
      expect(ctx2.accumulator).toBeCloseTo(0);
    });

    it("caps accumulator to prevent unbounded growth at high timeScale", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform());
      entity.add(new RigidBodyComponent({ type: "dynamic" }));

      const world = (
        physicsWorld as unknown as {
          world: InstanceType<typeof mocks.MockWorld>;
        }
      ).world;

      scene.timeScale = 5;

      // Run several frames — step count should be bounded, not growing
      for (let i = 0; i < 10; i++) {
        world.stepSpy.mockClear();
        system.update(16.67);
        // maxSteps = ceil(5) + 1 = 6, but accumulator is capped,
        // so we should never see more than 6 steps per frame
        expect(world.stepSpy.mock.calls.length).toBeLessThanOrEqual(6);
      }
    });

    it("runs MAX_PHYSICS_STEPS_PER_UPDATE steps per update above that time scale", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);
      const world = (
        physicsWorld as unknown as {
          world: InstanceType<typeof mocks.MockWorld>;
        }
      ).world;

      scene.timeScale = MAX_PHYSICS_STEPS_PER_UPDATE * 2;
      for (let i = 0; i < 3; i++) {
        world.stepSpy.mockClear();
        system.update(16.67);
        expect(world.stepSpy).toHaveBeenCalledTimes(
          MAX_PHYSICS_STEPS_PER_UPDATE,
        );
      }
    });

    it("stores prev/curr correctly across multiple steps", async () => {
      const { scene, physicsWorld, context } = await createPhysicsTestContext({
        pixelsPerMeter: 50,
      });
      const system = new PhysicsSystem();
      system._setContext(context);

      const entity = spawnEntityInScene(scene, "test");
      entity.add(new Transform());
      const rb = entity.add(new RigidBodyComponent({ type: "dynamic" }));

      const body = physicsWorld.getBody(
        rb._bodyHandle,
      ) as unknown as InstanceType<typeof mocks.MockRigidBody>;

      // First step: body moves to (1, 1) meters = (50, 50) pixels
      body._translation = { x: 1, y: 1 };
      system.update(16.67);

      expect([rb._prevPositionX, rb._prevPositionY]).toEqual([0, 0]); // was at origin
      expect(rb._currPositionX).toBeCloseTo(50);
      expect(rb._currPositionY).toBeCloseTo(50);

      // Second step: body moves to (2, 2) meters = (100, 100) pixels
      body._translation = { x: 2, y: 2 };
      system.update(16.67);

      expect(rb._prevPositionX).toBeCloseTo(50); // was at (50,50)
      expect(rb._currPositionX).toBeCloseTo(100);
      expect(rb._currPositionY).toBeCloseTo(100);
    });

    it("skips scenes without a physics context", async () => {
      const { sceneManager, context } = await createPhysicsTestContext();
      const system = new PhysicsSystem();
      system._setContext(context);

      // Push a scene that has no physics entities (no world created)
      await createTestScene(sceneManager, "no-physics", { pauseBelow: false });

      // Should not throw
      system.update(16.67);
    });
  });
});
