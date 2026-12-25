import { Engine, InspectorPlugin } from "@yagejs/core";
import { afterEach, expect, it, vi } from "vitest";

// Observe the options and plugins the template registers without starting a game.
vi.mock("@yagejs/core", () => ({
  Engine: vi.fn(
    class {
      use = vi.fn();
      start = vi.fn();
      scenes = { push() {} };
    },
  ),
  InspectorPlugin: vi.fn(),
}));
vi.mock("@yagejs/renderer", () => ({ RendererPlugin: vi.fn() }));
vi.mock("@yagejs/save", () => ({ SavePlugin: vi.fn(), createSave() {} }));
vi.mock("../templates/minimal/src/scenes/MainScene", () => ({
  MainScene: vi.fn(),
}));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("enables debug mode and the Inspector together in the minimal starter", async () => {
  vi.stubGlobal("document", { getElementById: () => null });
  const { boot } = await vi.importActual<{
    boot(options: { hostPlugins: []; saveAdapter: object }): Promise<Engine>;
  }>("../templates/minimal/src/boot.ts");

  vi.stubEnv("DEV", true);
  const dev = await boot({ hostPlugins: [], saveAdapter: {} });
  expect(Engine).toHaveBeenLastCalledWith({ debug: true });
  expect(dev.use).toHaveBeenCalledWith(expect.any(InspectorPlugin));

  vi.stubEnv("DEV", false);
  const prod = await boot({ hostPlugins: [], saveAdapter: {} });
  expect(Engine).toHaveBeenLastCalledWith({ debug: false });
  expect(prod.use).not.toHaveBeenCalledWith(expect.any(InspectorPlugin));
});
