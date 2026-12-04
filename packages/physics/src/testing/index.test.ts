import { describe, expect, it } from "vitest";
import { physicsTestConfig } from "./index.js";

describe("physicsTestConfig", () => {
  it("resolves only @dimforge/rapier2d to the initialised stand-in", () => {
    const [alias] = physicsTestConfig().resolve.alias;
    expect(alias?.find.test("@dimforge/rapier2d")).toBe(true);
    expect(alias?.find.test("@dimforge/rapier2d-compat")).toBe(false);
    expect(alias?.find.test("@dimforge/rapier2d/rapier.js")).toBe(false);
    expect(alias?.replacement).toMatch(/[\\/]testing[\\/]rapier\.js$/);
  });

  it("inlines the engine and addon packages so they reach the alias", () => {
    const [inline] = physicsTestConfig().test.server.deps.inline;
    expect(
      inline?.test("/game/node_modules/@yagejs/physics/dist/index.js"),
    ).toBe(true);
    expect(
      inline?.test(
        "C:\\game\\node_modules\\@yagejs-addons\\abilities\\dist\\index.js",
      ),
    ).toBe(true);
    expect(
      inline?.test("/game/node_modules/@dimforge/rapier2d/rapier.js"),
    ).toBe(false);
  });

  it("returns a fresh object each call", () => {
    expect(physicsTestConfig()).not.toBe(physicsTestConfig());
    expect(physicsTestConfig()).toEqual(physicsTestConfig());
  });
});
