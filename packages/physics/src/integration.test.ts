import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- Rapier mocks (hoisted) ----
const { mocks } = vi.hoisted(() => {
  let nextBodyHandle = 0;
  let nextColliderHandle = 0;

  class MockRigidBodyDesc {
    _type = "dynamic";
    static dynamic() {
      const d = new MockRigidBodyDesc();
      d._type = "dynamic";
      return d;
    }
    static fixed() {
      const d = new MockRigidBodyDesc();
      d._type = "fixed";
      return d;
    }
    static kinematicPositionBased() {
      const d = new MockRigidBodyDesc();
      d._type = "kinematic";
      return d;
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
    _sensor = false;
    _activeCollisionTypes = 0;
    _parent: MockRigidBody | undefined;
    constructor() {
      this.handle = nextColliderHandle++;
    }
    parent() {
      return this._parent;
    }
    isSensor() {
      return this._sensor;
    }
    setSensor(s: boolean) {
      this._sensor = s;
    }
    setShape() {}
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
    setLinvel(v: { x: number; y: number }) {
      this._linvel = { ...v };
    }
    setAngvel(v: number) {
      this._angvel = v;
    }
    addForce() {}
    applyImpulse() {}
    addTorque() {}
    setNextKinematicTranslation(t: { x: number; y: number }) {
      this._translation = { ...t };
    }
    setNextKinematicRotation(r: number) {
      this._rotation = r;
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
    recomputeMassPropertiesFromColliders() {}
  }

  class MockColliderDesc {
    _sensor = false;
    _activeCollisionTypes = 0;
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
    setSensor(s: boolean) {
      this._sensor = s;
      return this;
    }
    setCollisionGroups() {
      return this;
    }
    setActiveEvents() {
      return this;
    }
    setActiveCollisionTypes(t: number) {
      this._activeCollisionTypes = t;
      return this;
    }
  }

  type DrainCallback = (h1: number, h2: number, started: boolean) => void;

  class MockEventQueue {
    _events: Array<[number, number, boolean]> = [];
    drainCollisionEvents(f: DrainCallback) {
      for (const [h1, h2, started] of this._events) f(h1, h2, started);
      this._events = [];
    }
    free() {}
  }

  class MockWorld {
    gravity = { x: 0, y: 0 };
    timestep = 0;
    _bodies = new Map<number, MockRigidBody>();
    _colliders = new Map<number, MockCollider>();
    stepSpy = vi.fn();
    // No pairs ever registered: contact manifolds are out of scope for
    // these integration tests, so contactPair() is always a no-op.
    narrowPhase = { contactPair: () => {} };

    constructor(gravity: { x: number; y: number }) {
      this.gravity = { ...gravity };
    }

    step(eq: MockEventQueue) {
      this.stepSpy(eq);
    }
    // The plugin's install-time probe of the WebAssembly module.
    takeSnapshot(): Uint8Array {
      return new Uint8Array(1);
    }
    createRigidBody(desc: MockRigidBodyDesc): MockRigidBody {
      const body = new MockRigidBody(desc._type);
      this._bodies.set(body.handle, body);
      return body;
    }
    createCollider(
      desc: MockColliderDesc,
      parent: MockRigidBody,
    ): MockCollider {
      const collider = new MockCollider();
      if (desc._sensor) collider._sensor = true;
      collider._activeCollisionTypes = desc._activeCollisionTypes;
      collider._parent = parent;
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
      for (const c of body._colliders) this._colliders.delete(c.handle);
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
      MockCollider,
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
    ActiveEvents: { COLLISION_EVENTS: 1 },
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

import {
  Transform,
  Vec2,
  EngineContext,
  SystemScheduler,
  ErrorBoundary,
  Logger,
  LogLevel,
  Phase,
  SceneHookRegistry,
  SceneHookRegistryKey,
} from "@yagejs/core";
import {
  PhysicsPlugin,
  PhysicsWorld,
  PhysicsWorldManager,
  PhysicsWorldManagerKey,
  RigidBodyComponent,
  ColliderComponent,
  PhysicsSystem,
  PhysicsInterpolationSystem,
  CollisionLayers,
} from "./index.js";
import type { CollisionEvent, TriggerEvent } from "./index.js";
import {
  createPhysicsTestContext,
  createTestScene,
  spawnEntityInScene,
} from "./test-helpers.js";

describe("Integration Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resetHandles();
  });

  it("spawn entity with physics components → tick → Transform updated", async () => {
    const { scene, physicsWorld, context } = await createPhysicsTestContext({
      pixelsPerMeter: 50,
    });
    const system = new PhysicsSystem();
    system._setContext(context);

    const entity = spawnEntityInScene(scene, "ball");
    const transform = entity.add(
      new Transform({ position: new Vec2(100, 100) }),
    );
    const rb = entity.add(new RigidBodyComponent({ type: "dynamic" }));
    entity.add(
      new ColliderComponent({ shape: { type: "circle", radius: 25 } }),
    );

    // Simulate physics moving the body
    const body = physicsWorld.getBody(
      rb._bodyHandle,
    ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
    body._translation = { x: 2.2, y: 3.0 }; // meters → 110px, 150px
    body._rotation = 0.5;

    system.update(16.67);

    expect(transform.position.x).toBeCloseTo(110);
    expect(transform.position.y).toBeCloseTo(150);
    expect(transform.rotation).toBeCloseTo(0.5);
  });

  it("two colliding entities → collision handler called", async () => {
    const { scene, physicsWorld, context } = await createPhysicsTestContext();
    const system = new PhysicsSystem();
    system._setContext(context);

    const e1 = spawnEntityInScene(scene, "e1");
    e1.add(new Transform());
    e1.add(new RigidBodyComponent({ type: "dynamic" }));
    const col1 = e1.add(
      new ColliderComponent({ shape: { type: "box", width: 10, height: 10 } }),
    );

    const e2 = spawnEntityInScene(scene, "e2");
    e2.add(new Transform());
    e2.add(new RigidBodyComponent({ type: "dynamic" }));
    const col2 = e2.add(
      new ColliderComponent({ shape: { type: "box", width: 10, height: 10 } }),
    );

    const events: CollisionEvent[] = [];
    col1.onCollision((e) => events.push(e));

    // Inject collision event
    const eq = (
      physicsWorld as unknown as {
        eventQueue: InstanceType<typeof mocks.MockEventQueue>;
      }
    ).eventQueue;
    eq._events.push([col1._colliderHandle, col2._colliderHandle, true]);

    system.update(16.67);

    expect(events).toHaveLength(1);
    const ev = events[0] as CollisionEvent;
    expect(ev.other).toBe(e2);
    expect(ev.started).toBe(true);
  });

  it("sensor trigger event dispatched correctly", async () => {
    const { scene, physicsWorld, context } = await createPhysicsTestContext();
    const system = new PhysicsSystem();
    system._setContext(context);

    const player = spawnEntityInScene(scene, "player");
    player.add(new Transform());
    player.add(new RigidBodyComponent({ type: "dynamic" }));
    const playerCol = player.add(
      new ColliderComponent({
        shape: { type: "box", width: 16, height: 16 },
      }),
    );

    const trigger = spawnEntityInScene(scene, "trigger");
    trigger.add(new Transform());
    trigger.add(new RigidBodyComponent({ type: "static" }));
    const triggerCol = trigger.add(
      new ColliderComponent({
        shape: { type: "box", width: 32, height: 32 },
        sensor: true,
      }),
    );

    const triggers: TriggerEvent[] = [];
    triggerCol.onTrigger((e) => triggers.push(e));

    const eq = (
      physicsWorld as unknown as {
        eventQueue: InstanceType<typeof mocks.MockEventQueue>;
      }
    ).eventQueue;
    eq._events.push([
      triggerCol._colliderHandle,
      playerCol._colliderHandle,
      true,
    ]);

    system.update(16.67);

    expect(triggers).toHaveLength(1);
    const trig = triggers[0] as TriggerEvent;
    expect(trig.other).toBe(player);
    expect(trig.entered).toBe(true);
  });

  it("fires trigger events between two kinematic bodies when sensor is set", async () => {
    // Regression guard: Rapier's DEFAULT ActiveCollisionTypes mask excludes
    // KINEMATIC_KINEMATIC pairs, so without setActiveCollisionTypes(ALL) these
    // trigger events silently drop. See dimforge/rapier#594.
    const { scene, physicsWorld, context } = await createPhysicsTestContext();
    const system = new PhysicsSystem();
    system._setContext(context);

    const player = spawnEntityInScene(scene, "player");
    player.add(new Transform());
    player.add(new RigidBodyComponent({ type: "kinematic" }));
    const playerCol = player.add(
      new ColliderComponent({
        shape: { type: "box", width: 16, height: 16 },
      }),
    );

    const asteroid = spawnEntityInScene(scene, "asteroid");
    asteroid.add(new Transform());
    asteroid.add(new RigidBodyComponent({ type: "kinematic" }));
    const asteroidCol = asteroid.add(
      new ColliderComponent({
        shape: { type: "box", width: 32, height: 32 },
        sensor: true,
      }),
    );

    // All colliders must be created with ActiveCollisionTypes.ALL so the
    // kinematic-kinematic pair generates events.
    const playerBodyHandle = player.get(RigidBodyComponent)._bodyHandle;
    const playerMockBody = physicsWorld.getBody(
      playerBodyHandle,
    ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
    const playerMockCol = playerMockBody
      ._colliders[0] as unknown as InstanceType<typeof mocks.MockCollider>;
    expect(playerMockCol._activeCollisionTypes).toBe(60943); // ActiveCollisionTypes.ALL

    const triggers: TriggerEvent[] = [];
    asteroidCol.onTrigger((e) => triggers.push(e));

    const eq = (
      physicsWorld as unknown as {
        eventQueue: InstanceType<typeof mocks.MockEventQueue>;
      }
    ).eventQueue;
    eq._events.push([
      asteroidCol._colliderHandle,
      playerCol._colliderHandle,
      true,
    ]);

    system.update(16.67);

    expect(triggers).toHaveLength(1);
    const trig = triggers[0] as TriggerEvent;
    expect(trig.other).toBe(player);
    expect(trig.entered).toBe(true);
  });

  it("kinematic body driven by Transform", async () => {
    const { scene, physicsWorld, context } = await createPhysicsTestContext({
      pixelsPerMeter: 50,
    });
    const system = new PhysicsSystem();
    system._setContext(context);
    const interpSystem = new PhysicsInterpolationSystem();
    interpSystem._setContext(context);

    const entity = spawnEntityInScene(scene, "platform");
    const transform = entity.add(
      new Transform({ position: new Vec2(100, 100) }),
    );
    const rb = entity.add(new RigidBodyComponent({ type: "kinematic" }));

    const body = physicsWorld.getBody(
      rb._bodyHandle,
    ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
    body._bodyType = "kinematic";

    // Move transform; the interpolation pass captures it as the step target.
    transform.setPosition(200, 300);
    interpSystem.update(0);

    system.update(16.67);

    // Rapier body should have been synced
    expect(body._translation.x).toBeCloseTo(4); // 200/50
    expect(body._translation.y).toBeCloseTo(6); // 300/50
  });

  it("entity destroy removes body from physics world", async () => {
    const { scene, physicsWorld } = await createPhysicsTestContext();
    const entity = spawnEntityInScene(scene, "test");
    entity.add(new Transform());
    const rb = entity.add(new RigidBodyComponent({ type: "dynamic" }));
    entity.add(
      new ColliderComponent({ shape: { type: "box", width: 10, height: 10 } }),
    );

    const bodyHandle = rb._bodyHandle;
    expect(physicsWorld.bodyMap.has(bodyHandle)).toBe(true);

    // Remove RigidBodyComponent triggers onDestroy
    entity.remove(RigidBodyComponent);

    expect(physicsWorld.bodyMap.has(bodyHandle)).toBe(false);
  });

  it("collision layers applied correctly", async () => {
    const layers = new CollisionLayers();
    const playerLayer = layers.define("player");
    const enemyLayer = layers.define("enemy");
    const projectileLayer = layers.define("projectile");

    expect(playerLayer).toBe(1);
    expect(enemyLayer).toBe(2);
    expect(projectileLayer).toBe(4);

    // Player interacts with enemy and projectile
    const playerMask = layers.combine("enemy", "projectile");
    expect(playerMask).toBe(2 | 4);

    // Interaction groups encoding
    const groups = CollisionLayers.interactionGroups(playerLayer, playerMask);
    expect(groups).toBe((1 << 16) | 6);
  });

  it("interpolation blends positions between prev and curr using per-scene alpha", async () => {
    const { scene, manager, gameLoop, context } =
      await createPhysicsTestContext();
    const interpSystem = new PhysicsInterpolationSystem();
    interpSystem._setContext(context);

    const entity = spawnEntityInScene(scene, "test");
    const transform = entity.add(new Transform());
    const rb = entity.add(new RigidBodyComponent({ type: "dynamic" }));

    rb._prevPositionX = 0;
    rb._prevPositionY = 0;
    rb._currPositionX = 100;
    rb._currPositionY = 200;
    rb._prevRotation = 0;
    rb._currRotation = Math.PI;

    // Nothing accumulated → alpha 0 → prev position
    interpSystem.update(0);
    expect(transform.position.x).toBeCloseTo(0);
    expect(transform.position.y).toBeCloseTo(0);

    // Half a fixed step of scene time waiting to be simulated → alpha 0.5
    manager.getContext(scene)!.accumulator = gameLoop.fixedTimestep * 0.5;

    interpSystem.update(0);
    expect(transform.position.x).toBeCloseTo(50);
    expect(transform.position.y).toBeCloseTo(100);
  });

  it("full round-trip: plugin installs manager and systems", async () => {
    const context = new EngineContext();
    context.register(SceneHookRegistryKey, new SceneHookRegistry());
    const scheduler = new SystemScheduler();
    const logger = new Logger({ level: LogLevel.Debug });
    const boundary = new ErrorBoundary(logger);
    scheduler.setErrorBoundary(boundary);

    const plugin = new PhysicsPlugin({
      gravity: { x: 0, y: 500 },
      pixelsPerMeter: 100,
    });
    plugin.install(context);

    expect(context.has(PhysicsWorldManagerKey)).toBe(true);
    const mgr = context.resolve(PhysicsWorldManagerKey);
    expect(mgr).toBeInstanceOf(PhysicsWorldManager);

    plugin.registerSystems(scheduler);

    const fixedSystems = scheduler.getSystems(Phase.FixedUpdate);
    const updateSystems = scheduler.getSystems(Phase.Update);
    expect(fixedSystems.length).toBe(1);
    expect(updateSystems.length).toBe(1);

    // Cleanup
    plugin.onDestroy();
  });

  it("multiple entities with different body types coexist", async () => {
    const { scene, physicsWorld, context } = await createPhysicsTestContext({
      pixelsPerMeter: 50,
    });
    const system = new PhysicsSystem();
    system._setContext(context);
    const interpSystem = new PhysicsInterpolationSystem();
    interpSystem._setContext(context);

    // Dynamic ball
    const ball = spawnEntityInScene(scene, "ball");
    ball.add(new Transform({ position: new Vec2(100, 100) }));
    const ballRb = ball.add(new RigidBodyComponent({ type: "dynamic" }));
    ball.add(new ColliderComponent({ shape: { type: "circle", radius: 10 } }));

    // Static ground
    const ground = spawnEntityInScene(scene, "ground");
    ground.add(new Transform({ position: new Vec2(400, 500) }));
    const groundRb = ground.add(new RigidBodyComponent({ type: "static" }));
    ground.add(
      new ColliderComponent({ shape: { type: "box", width: 800, height: 20 } }),
    );

    // Kinematic platform
    const platform = spawnEntityInScene(scene, "platform");
    const platTransform = platform.add(
      new Transform({ position: new Vec2(200, 300) }),
    );
    const platRb = platform.add(new RigidBodyComponent({ type: "kinematic" }));
    platform.add(
      new ColliderComponent({ shape: { type: "box", width: 100, height: 10 } }),
    );

    // Adjust body types in mock
    const groundBody = physicsWorld.getBody(
      groundRb._bodyHandle,
    ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
    groundBody._bodyType = "fixed";
    const platBody = physicsWorld.getBody(
      platRb._bodyHandle,
    ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
    platBody._bodyType = "kinematic";

    // Move platform transform; the interpolation pass captures the target
    platTransform.setPosition(250, 310);
    interpSystem.update(0);

    // Move ball in physics
    const ballBody = physicsWorld.getBody(
      ballRb._bodyHandle,
    ) as unknown as InstanceType<typeof mocks.MockRigidBody>;
    ballBody._translation = { x: 2.2, y: 2.4 }; // 110px, 120px

    system.update(16.67);

    // Ball transform updated
    const ballTransform = ball.get(Transform);
    expect(ballTransform.position.x).toBeCloseTo(110);
    expect(ballTransform.position.y).toBeCloseTo(120);

    // Ground transform unchanged (static)
    const groundTransform = ground.get(Transform);
    expect(groundTransform.position.x).toBe(400);
    expect(groundTransform.position.y).toBe(500);

    // Platform kinematic position synced to Rapier
    expect(platBody._translation.x).toBeCloseTo(5); // 250/50
    expect(platBody._translation.y).toBeCloseTo(6.2); // 310/50
  });

  it("exports all public APIs from index", async () => {
    // Verify all expected exports exist
    expect(PhysicsPlugin).toBeDefined();
    expect(PhysicsWorld).toBeDefined();
    expect(PhysicsWorldManager).toBeDefined();
    expect(PhysicsWorldManagerKey).toBeDefined();
    expect(RigidBodyComponent).toBeDefined();
    expect(ColliderComponent).toBeDefined();
    expect(PhysicsSystem).toBeDefined();
    expect(PhysicsInterpolationSystem).toBeDefined();
    expect(CollisionLayers).toBeDefined();
  });

  it("two scenes with physics coexist without interference", async () => {
    const { scene, manager, sceneManager, context } =
      await createPhysicsTestContext({ pixelsPerMeter: 50 });
    const system = new PhysicsSystem();
    system._setContext(context);

    // Scene 1: ball
    const e1 = spawnEntityInScene(scene, "ball1");
    e1.add(new Transform({ position: new Vec2(100, 100) }));
    const rb1 = e1.add(new RigidBodyComponent({ type: "dynamic" }));

    // Scene 2: ball (separate physics world)
    const scene2 = await createTestScene(sceneManager, "scene2", {
      pauseBelow: false,
    });
    const e2 = spawnEntityInScene(scene2, "ball2");
    e2.add(new Transform({ position: new Vec2(200, 200) }));
    const rb2 = e2.add(new RigidBodyComponent({ type: "dynamic" }));

    // Each scene should have its own world
    const world1 = manager.getContext(scene)!.world;
    const world2 = manager.getContext(scene2)!.world;
    expect(world1).not.toBe(world2);

    // Move bodies in their respective worlds
    const body1 = world1.getBody(rb1._bodyHandle) as unknown as InstanceType<
      typeof mocks.MockRigidBody
    >;
    body1._translation = { x: 3, y: 3 }; // 150px, 150px

    const body2 = world2.getBody(rb2._bodyHandle) as unknown as InstanceType<
      typeof mocks.MockRigidBody
    >;
    body2._translation = { x: 5, y: 5 }; // 250px, 250px

    system.update(16.67);

    expect(e1.get(Transform).position.x).toBeCloseTo(150);
    expect(e2.get(Transform).position.x).toBeCloseTo(250);
  });

  it("pausing one scene freezes its world but other keeps running", async () => {
    const { scene, manager, sceneManager, context } =
      await createPhysicsTestContext({ pixelsPerMeter: 50 });
    const system = new PhysicsSystem();
    system._setContext(context);

    const e1 = spawnEntityInScene(scene, "ball1");
    e1.add(new Transform());
    e1.add(new RigidBodyComponent({ type: "dynamic" }));

    const scene2 = await createTestScene(sceneManager, "scene2", {
      pauseBelow: false,
    });
    const e2 = spawnEntityInScene(scene2, "ball2");
    e2.add(new Transform());
    e2.add(new RigidBodyComponent({ type: "dynamic" }));

    const mock1 = (
      manager.getContext(scene)!.world as unknown as {
        world: InstanceType<typeof mocks.MockWorld>;
      }
    ).world;
    const mock2 = (
      manager.getContext(scene2)!.world as unknown as {
        world: InstanceType<typeof mocks.MockWorld>;
      }
    ).world;

    // First tick — both step
    system.update(16.67);
    expect(mock1.stepSpy).toHaveBeenCalled();
    expect(mock2.stepSpy).toHaveBeenCalled();

    mock1.stepSpy.mockClear();
    mock2.stepSpy.mockClear();

    // Pause scene 1
    scene.paused = true;
    system.update(16.67);

    // Scene 1 frozen, scene 2 still steps
    expect(mock1.stepSpy).not.toHaveBeenCalled();
    expect(mock2.stepSpy).toHaveBeenCalled();
  });
});
