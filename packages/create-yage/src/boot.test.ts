import { Engine, InspectorPlugin } from "@yagejs/core";
import { DebugPlugin } from "@yagejs/debug";
import { afterEach, expect, it, vi } from "vitest";

// Observe the options and plugins the real template registers, without
// starting a renderer, loading physics or running the game.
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
vi.mock("@yagejs/debug", () => ({ DebugPlugin: vi.fn() }));
vi.mock("@yagejs/physics", () => ({ PhysicsPlugin: vi.fn() }));
vi.mock("@yagejs/input", () => ({ InputPlugin: vi.fn() }));
vi.mock("@yagejs/audio", () => ({ AudioPlugin: vi.fn() }));
vi.mock("@yagejs/save", () => ({ SavePlugin: vi.fn(), createSave() {} }));
vi.mock("../templates/minimal/src/scenes/MainScene", () => ({
  MainScene: vi.fn(),
}));
vi.mock("../templates/recommended/src/scenes/GameScene", () => ({
  GameScene: vi.fn(),
}));
vi.mock("../templates/recommended/src/fullscreen", () => ({
  setupFullscreenButton() {},
}));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each(["minimal", "recommended"])(
  "enables debug tools only in development in the %s starter",
  async (id) => {
    vi.stubGlobal("document", { getElementById: () => null });
    const { boot } = (await import(`../templates/${id}/src/boot.ts`)) as {
      boot(options: { hostPlugins: []; saveAdapter: object }): Promise<Engine>;
    };
    vi.stubEnv("DEV", true);
    const dev = await boot({ hostPlugins: [], saveAdapter: {} });
    expect(Engine).toHaveBeenLastCalledWith({ debug: true });
    expect(dev.use).toHaveBeenCalledWith(
      expect.any(id === "minimal" ? InspectorPlugin : DebugPlugin),
    );

    vi.stubEnv("DEV", false);
    const prod = await boot({ hostPlugins: [], saveAdapter: {} });
    expect(Engine).toHaveBeenLastCalledWith({ debug: false });
    expect(prod.use).not.toHaveBeenCalledWith(expect.any(InspectorPlugin));
    expect(prod.use).not.toHaveBeenCalledWith(expect.any(DebugPlugin));
  },
);
