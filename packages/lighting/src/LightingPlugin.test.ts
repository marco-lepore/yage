import {
  createMockScene,
  EventBusKey,
  InspectorKey,
  Phase,
  Scene,
  SceneHookRegistry,
  SceneHookRegistryKey,
  SystemScheduler,
  Transform,
} from "@yagejs/core";
import { RendererKey, SceneRenderTreeKey } from "@yagejs/renderer";
import type {
  GraphicsCapabilities,
  RenderTargetHandle,
  RendererPlugin,
  SceneRenderTree,
} from "@yagejs/renderer";
import { Container, Texture } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { LightingPlugin } from "./LightingPlugin.js";
import { LightingSystem } from "./LightingSystem.js";
import { LightSource } from "./LightSource.js";
import type { LightingDiagnostics, LightingRenderer } from "./types.js";
import { LightingWorldKey, LightingWorldManagerKey } from "./types.js";

/** A render tree that hands out one screen-space layer. */
function stubRenderTree(): SceneRenderTree {
  const container = new Container();
  return {
    ensureLayer: () => ({
      name: "lighting",
      space: "screen",
      group: "world",
      container,
    }),
  } as unknown as SceneRenderTree;
}

function stubRenderTarget(): RenderTargetHandle {
  return {
    texture: Texture.EMPTY,
    invalidate: vi.fn(),
    render: vi.fn(),
    renderIfNeeded: vi.fn(() => true),
    resize: vi.fn(),
    destroy: vi.fn(),
  } as unknown as RenderTargetHandle;
}

describe("LightingPlugin", () => {
  it("registers a scoped query-only world for a scene that declares lighting", async () => {
    const { scene, context } = createMockScene();
    Object.assign(scene, { lighting: true });
    const hooks = new SceneHookRegistry();
    context.register(SceneHookRegistryKey, hooks);
    context.register(RendererKey, {} as RendererPlugin);
    const plugin = new LightingPlugin({
      ambient: { level: 0.25, color: 0x123456 },
      renderers: { none: null },
      defaultRenderer: "none",
    });

    plugin.install(context);
    await hooks.runBeforeEnter(scene);

    const world = scene.tryResolveScoped(LightingWorldKey);
    expect(world?.ambientLevel).toBe(0.25);
    expect(world?.ambientColor).toBe(0x123456);
    expect(context.resolve(LightingWorldManagerKey).getWorld(scene)).toBe(
      world,
    );

    hooks.runAfterExit(scene);
    expect(
      context.resolve(LightingWorldManagerKey).getWorld(scene),
    ).toBeUndefined();
    plugin.onDestroy();
  });

  it("gives a scene that declares no lighting no world and no renderer", async () => {
    const { scene, context } = createMockScene("hud");
    const hooks = new SceneHookRegistry();
    const factory = vi.fn(
      (): LightingRenderer => ({ render: vi.fn(), destroy: vi.fn() }),
    );
    context.register(SceneHookRegistryKey, hooks);
    context.register(RendererKey, {} as RendererPlugin);
    const plugin = new LightingPlugin({
      renderers: { custom: factory },
      defaultRenderer: "custom",
    });

    plugin.install(context);
    await hooks.runBeforeEnter(scene);

    expect(factory).not.toHaveBeenCalled();
    expect(scene.tryResolveScoped(LightingWorldKey)).toBeUndefined();
    expect(
      context.resolve(LightingWorldManagerKey).getWorld(scene),
    ).toBeUndefined();
    expect(() => context.resolve(LightingWorldKey)).toThrow(
      "A scene has a lighting world only when it declares `lighting`",
    );
    const lamp = scene.spawn("lamp");
    lamp.add(new Transform());
    expect(() => lamp.add(new LightSource({ radius: 80 }))).toThrow(
      "A scene has a lighting world only when it declares `lighting`",
    );

    hooks.runAfterExit(scene);
    plugin.onDestroy();
  });

  it.each([
    ["true", true],
    ["an options object", { renderer: "none" }],
  ] as const)(
    "lights a scene class whose `lighting` is %s, declared without this package's types",
    async (_shape, declared) => {
      // The editor's Play and preview scenes and the lab's scenario scene opt
      // in with `readonly lighting = true`, from packages that do not import
      // @yagejs/lighting. The assignment below stops compiling if the field
      // the plugin reads is renamed or stops accepting either shape.
      class ToolScene extends Scene {
        readonly name = "tool";
        readonly lighting = declared;
      }
      const contract: Pick<Scene, "lighting"> = new ToolScene();
      const { context } = createMockScene();
      const scene = new ToolScene();
      scene._setContext(context);
      const hooks = new SceneHookRegistry();
      context.register(SceneHookRegistryKey, hooks);
      context.register(RendererKey, {} as RendererPlugin);
      const plugin = new LightingPlugin({
        renderers: { none: null },
        defaultRenderer: "none",
      });

      plugin.install(context);
      await hooks.runBeforeEnter(scene);

      expect(contract.lighting).toEqual(declared);
      expect(scene.tryResolveScoped(LightingWorldKey)).toBeDefined();
      hooks.runAfterExit(scene);
      plugin.onDestroy();
    },
  );

  it("reads the bounce blend again once a lost graphics context is back", () => {
    const { context } = createMockScene();
    context.register(SceneHookRegistryKey, new SceneHookRegistry());
    context.register(RendererKey, {} as RendererPlugin);
    const plugin = new LightingPlugin({
      renderers: { none: null },
      defaultRenderer: "none",
    });

    plugin.install(context);
    const manager = context.resolve(LightingWorldManagerKey);
    const follow = vi.spyOn(manager, "_followGraphicsContext");
    const events = context.resolve(EventBusKey);

    events.emit("graphics:context", { lost: true });
    expect(follow).not.toHaveBeenCalled();
    events.emit("graphics:context", { lost: false });
    expect(follow).toHaveBeenCalledTimes(1);

    plugin.onDestroy();
    events.emit("graphics:context", { lost: false });
    expect(follow).toHaveBeenCalledTimes(1);
  });

  it("creates and destroys one custom renderer per lit scene", async () => {
    const { scene, context } = createMockScene();
    Object.assign(scene, { lighting: true });
    const hooks = new SceneHookRegistry();
    const destroy = vi.fn();
    const backend: LightingRenderer = {
      render: vi.fn(),
      destroy,
    };
    const factory = vi.fn(() => backend);
    context.register(SceneHookRegistryKey, hooks);
    context.register(RendererKey, {} as RendererPlugin);
    const plugin = new LightingPlugin({
      renderers: { custom: factory },
      defaultRenderer: "custom",
    });

    plugin.install(context);
    await hooks.runBeforeEnter(scene);
    expect(factory).toHaveBeenCalledTimes(1);

    hooks.runAfterExit(scene);
    expect(destroy).toHaveBeenCalledTimes(1);
    plugin.onDestroy();
  });

  it('configures the built-in overlay under the name "overlay"', async () => {
    const { scene, context } = createMockScene();
    Object.assign(scene, { lighting: { renderer: "overlay" } });
    const hooks = new SceneHookRegistry();
    const createRenderTarget = vi.fn(() => stubRenderTarget());
    scene.registerScoped(SceneRenderTreeKey, stubRenderTree());
    context.register(SceneHookRegistryKey, hooks);
    context.register(RendererKey, {
      virtualSize: { width: 800, height: 600 },
      createRenderTarget,
    } as unknown as RendererPlugin);
    const plugin = new LightingPlugin();

    plugin.install(context);
    await hooks.runBeforeEnter(scene);

    // Only the built-in overlay builds a light buffer of its own.
    expect(createRenderTarget).toHaveBeenCalledTimes(1);
    plugin.onDestroy();
  });

  it("requires a default renderer once a game configures its own", () => {
    const { context } = createMockScene();
    context.register(SceneHookRegistryKey, new SceneHookRegistry());
    context.register(RendererKey, {} as RendererPlugin);
    const plugin = new LightingPlugin({
      renderers: { hard: null, soft: null },
    });

    expect(() => plugin.install(context)).toThrow(
      "LightingPlugin has its own renderers, so defaultRenderer must name " +
        'one of them: "hard", "soft".',
    );
  });

  it("rejects a default renderer that is not one of the configured ones", () => {
    const { context } = createMockScene();
    context.register(SceneHookRegistryKey, new SceneHookRegistry());
    context.register(RendererKey, {} as RendererPlugin);
    const plugin = new LightingPlugin({
      renderers: { hard: null, soft: null },
      defaultRenderer: "glow",
    });

    expect(() => plugin.install(context)).toThrow(
      'LightingPlugin defaultRenderer "glow" is not one of the configured ' +
        'renderers: "hard", "soft".',
    );
  });

  it("rejects a default renderer named without a renderer map", () => {
    const { context } = createMockScene();
    context.register(SceneHookRegistryKey, new SceneHookRegistry());
    context.register(RendererKey, {} as RendererPlugin);
    const plugin = new LightingPlugin({ defaultRenderer: "glow" });

    expect(() => plugin.install(context)).toThrow(
      'LightingPlugin defaultRenderer "glow" is not one of the configured ' +
        'renderers: "overlay".',
    );
  });

  it("rejects a default bounce outside its ranges", () => {
    const { context } = createMockScene();
    context.register(SceneHookRegistryKey, new SceneHookRegistry());
    context.register(RendererKey, {} as RendererPlugin);

    expect(() =>
      new LightingPlugin({
        renderers: { none: null },
        defaultRenderer: "none",
        bounce: { strength: 1.5, radius: 24 },
      }).install(context),
    ).toThrow("LightingPlugin bounce strength");
    expect(() =>
      new LightingPlugin({
        renderers: { none: null },
        defaultRenderer: "none",
        bounce: { strength: 0.5, radius: 0 },
      }).install(context),
    ).toThrow("LightingPlugin bounce radius");
  });

  it("registers LightingSystem after the renderer's render work", () => {
    const scheduler = new SystemScheduler();
    new LightingPlugin({
      renderers: { none: null },
      defaultRenderer: "none",
    }).registerSystems(scheduler);

    const systems = scheduler.getSystems(Phase.Render);
    expect(systems).toHaveLength(1);
    expect(systems[0]).toBeInstanceOf(LightingSystem);
    expect(systems[0]?.priority).toBe(100);
  });

  it("reports what drew each live scene through the Inspector", async () => {
    const { scene, context } = createMockScene("lit");
    Object.assign(scene, { lighting: true });
    const { scene: queries } = createMockScene("queries");
    Object.assign(queries, { lighting: { renderer: "none" } });
    const hooks = new SceneHookRegistry();
    context.register(SceneHookRegistryKey, hooks);
    context.register(RendererKey, {
      capabilities: { blendMinMax: "unsupported" } as GraphicsCapabilities,
    } as RendererPlugin);
    const extensions = new Map<string, LightingDiagnostics>();
    context.register(InspectorKey, {
      addExtension: (namespace: string, api: LightingDiagnostics) => {
        extensions.set(namespace, api);
      },
      removeExtension: (namespace: string) => {
        extensions.delete(namespace);
      },
    } as never);
    const backend: LightingRenderer = { render: vi.fn(), destroy: vi.fn() };
    const plugin = new LightingPlugin({
      renderers: { custom: () => backend, none: null },
      defaultRenderer: "custom",
      bounce: { strength: 0.4, radius: 18, blend: "max" },
    });

    plugin.install(context);
    plugin.onStart();
    await hooks.runBeforeEnter(scene);
    await hooks.runBeforeEnter(queries);

    const lit = {
      scene: "lit",
      renderer: "custom",
      fallback: null,
      bounce: { requested: "max", drawn: "mix" },
    };
    // A scene no renderer draws reports no bounce, whatever the default.
    const queriesOnly = {
      scene: "queries",
      renderer: "none",
      fallback: null,
      bounce: null,
    };
    const lighting = extensions.get("lighting");
    expect(lighting?.scenes()).toEqual([lit, queriesOnly]);

    hooks.runAfterExit(scene);
    expect(lighting?.scenes()).toEqual([queriesOnly]);
    hooks.runAfterExit(queries);
    expect(lighting?.scenes()).toEqual([]);

    plugin.onDestroy();
    expect(extensions.has("lighting")).toBe(false);
  });

  it("starts without an Inspector", async () => {
    const { scene, context } = createMockScene();
    const hooks = new SceneHookRegistry();
    context.register(SceneHookRegistryKey, hooks);
    context.register(RendererKey, {} as RendererPlugin);
    const plugin = new LightingPlugin({
      renderers: { none: null },
      defaultRenderer: "none",
    });

    plugin.install(context);
    expect(() => plugin.onStart()).not.toThrow();
    await hooks.runBeforeEnter(scene);
    plugin.onDestroy();
  });
});
