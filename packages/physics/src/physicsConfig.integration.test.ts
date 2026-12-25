import { describe, expect, it, onTestFinished } from "vitest";
import { Transform } from "@yagejs/core";
import { ColliderComponent } from "./ColliderComponent.js";
import { RigidBodyComponent } from "./RigidBodyComponent.js";
import {
  createPhysicsTestContext,
  spawnEntityInScene,
} from "./test-helpers.js";
import type {
  ColliderConfig,
  ColliderShape,
  RigidBodyConfig,
} from "./types.js";

async function setup(
  body: RigidBodyConfig = { type: "dynamic" },
  collider: ColliderConfig = { shape: { type: "circle", radius: 5 } },
) {
  const { scene, physicsWorld, manager } = await createPhysicsTestContext();
  onTestFinished(() => manager.destroy());

  function spawn(x: number) {
    const entity = spawnEntityInScene(scene);
    entity.add(new Transform({ position: { x, y: 0 } }));
    const rb = entity.add(new RigidBodyComponent(body));
    const col = entity.add(new ColliderComponent(collider));
    return { entity, rb, col };
  }

  return { world: physicsWorld, spawn };
}

describe("physics configuration (real Rapier)", () => {
  it("keeps a sensor switch local to each instance of a shared preset", async () => {
    const preset: ColliderConfig = { shape: { type: "circle", radius: 5 } };
    const { world, spawn } = await setup({ type: "dynamic" }, preset);
    const a = spawn(0);
    const b = spawn(100);
    a.col.setSensor(true);
    b.col.setSensor(true);

    expect(b.col.config.sensor).toBe(true);
    expect(world.getCollider(b.col._colliderHandle)?.isSensor()).toBe(true);
    expect(world.queryRadius({ x: 100, y: 0 }, 10)).not.toContain(b.entity);
    expect(
      world.queryRadius({ x: 100, y: 0 }, 10, { sensors: "only" }),
    ).toContain(b.entity);
    expect(preset.sensor).toBeUndefined();
    const c = spawn(200);
    expect(world.getCollider(c.col._colliderHandle)?.isSensor()).toBe(false);
  });

  it("keeps a body preset intact for later spawns", async () => {
    const preset: RigidBodyConfig = { type: "dynamic" };
    const { world, spawn } = await setup(preset);
    const a = spawn(0);
    a.rb.setType("static");
    a.rb.lockRotations(true);
    a.rb.setGravityScale(2);

    const b = spawn(100);
    expect(b.rb.type).toBe("dynamic");
    expect(world.getBody(b.rb._bodyHandle)?.isDynamic()).toBe(true);
    expect(b.rb.rotationsLocked).toBe(false);
    expect(b.rb.gravityScale).toBe(1);
    expect(preset).toEqual({ type: "dynamic" });
  });

  it("accepts frozen presets and owns each occurrence of a repeated part", async () => {
    const part = Object.freeze({
      shape: { type: "circle", radius: 5 } as const,
    });
    const { world, spawn } = await setup(
      Object.freeze({ type: "dynamic" }),
      Object.freeze({ parts: [part, part] }),
    );
    const { rb, col } = spawn(0);
    rb.setLinearDamping(3);
    col.setFriction(0.25);
    col.setShape(
      { type: "circle", radius: 8 },
      { index: 1, offset: { x: 15, y: 0 } },
    );
    col.setSensor(true);

    expect(world.getBody(rb._bodyHandle)?.linearDamping()).toBe(3);
    expect(col.config.parts).toEqual([
      { shape: { type: "circle", radius: 5 } },
      { shape: { type: "circle", radius: 8 }, offset: { x: 15, y: 0 } },
    ]);
    for (const handle of col._colliderHandles) {
      expect(world.getCollider(handle)?.friction()).toBe(0.25);
    }
  });

  it("copies authored coordinates at construction and on shape replacement", () => {
    const vertex = { x: 5, y: 0 };
    const offset = { x: 10, y: 0 };
    const direction = { x: 0, y: -1 };
    const shape: ColliderShape = {
      type: "polygon",
      vertices: [vertex, { x: 0, y: 5 }, { x: 0, y: 0 }],
    };
    const a = new ColliderComponent({ shape, offset, oneWay: { direction } });
    const b = new ColliderComponent({ shape: { type: "circle", radius: 5 } });
    b.setShape(shape, { offset });

    vertex.x = 25;
    offset.x = 40;
    direction.y = 1;
    for (const col of [a, b]) {
      expect(col.config.shape).toEqual({
        type: "polygon",
        vertices: [
          { x: 5, y: 0 },
          { x: 0, y: 5 },
          { x: 0, y: 0 },
        ],
      });
      expect(col.config.offset).toEqual({ x: 10, y: 0 });
    }
    expect(a.config.oneWay?.direction).toEqual({ x: 0, y: -1 });
  });

  it("rejects a bad gravity component without changing either axis", async () => {
    const { world, spawn } = await setup();
    const { rb } = spawn(0);
    world.setGravity(60, -120);
    expect(() => world.setGravity(NaN, 0)).toThrow(
      "PhysicsWorld.setGravity: x must be finite, got NaN.",
    );
    expect(() => world.setGravity(0, Infinity)).toThrow(
      "PhysicsWorld.setGravity: y must be finite, got Infinity.",
    );

    world.step(1 / 60);
    expect(rb.velocityX).toBeCloseTo(1);
    expect(rb.velocityY).toBeCloseTo(-2);
  });
});
