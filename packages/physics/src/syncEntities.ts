import type { Entity, Scene } from "@yagejs/core";
import type { PhysicsWorld } from "./PhysicsWorld.js";
import { RigidBodyComponent } from "./RigidBodyComponent.js";

/** Independent bodies can sync in registration order instead of scene order. */
export function syncEntities(
  scene: Scene,
  world: PhysicsWorld,
): Iterable<Entity> {
  const entities = scene.getEntities();
  const { bodyMap } = world;
  // Checking the map and then syncing it costs two passes.
  if (bodyMap.size * 2 >= entities.size) return entities;

  // A parent's pose affects its children's world transforms. Keep scene
  // order for those, and visit each entity only once even if low-level
  // code registered extra bodies for it.
  for (const [handle, entity] of bodyMap) {
    if (
      entity.parent ||
      !entities.has(entity) ||
      entity.getAll(RigidBodyComponent)[0]?._bodyHandle !== handle
    ) {
      return sceneBodies(entities);
    }
  }
  return bodyMap.values();
}

/** Stay in live scene order when the sparse map cannot be walked directly. */
function* sceneBodies(entities: ReadonlySet<Entity>): Iterable<Entity> {
  for (const entity of entities) {
    if (entity.has(RigidBodyComponent)) yield entity;
  }
}
