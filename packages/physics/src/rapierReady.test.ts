import { describe, expect, it } from "vitest";
import { assertRapierReady } from "./rapierReady.js";

// Runs against the real Rapier module: the package's Vitest config resolves
// `@dimforge/rapier2d` to the initialised compat build, as
// `physicsTestConfig()` does for games.
describe("assertRapierReady", () => {
  it("passes when the module is loaded", () => {
    expect(() => assertRapierReady("PhysicsPlugin")).not.toThrow();
  });
});
