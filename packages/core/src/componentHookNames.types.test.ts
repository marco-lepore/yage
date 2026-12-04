import { describe, it, expect } from "vitest";
import { Entity } from "./Entity.js";
import type { Vec2 } from "./Vec2.js";

// Type-level coverage for the component hook names on `Entity`. `onAdd`,
// `onEnable` and `onDisable` are component hooks that nothing calls on an
// entity, so `Entity` declares them as `never` and a subclass that defines one
// fails to compile. Each `@ts-expect-error` below fails if the declaration
// ever disappears.

class EntityWithOnAdd extends Entity {
  // @ts-expect-error — onAdd is a component hook; nothing calls it on an entity.
  onAdd(): void {}
}

class EntityWithOnEnable extends Entity {
  // @ts-expect-error — onEnable is a component hook.
  onEnable(): void {}
}

class EntityWithOnDisable extends Entity {
  // @ts-expect-error — onDisable is a component hook.
  onDisable(): void {}
}

/** The entity's own hooks still compile. */
class EntityWithOwnHooks extends Entity {
  setup(params: { hp: number }): void {
    void params;
  }
  onAcquire(x: number, y: number, dir: Vec2): void {
    void x;
    void y;
    void dir;
  }
  onRelease(): void {}
  onDestroy(): void {}
}

describe("component hook names on Entity", () => {
  it("compiles its type assertions", () => {
    expect([
      EntityWithOnAdd,
      EntityWithOnEnable,
      EntityWithOnDisable,
      EntityWithOwnHooks,
    ]).toHaveLength(4);
  });
});
