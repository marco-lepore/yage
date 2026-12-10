import { Container, Texture } from "pixi.js";
import { createMockScene, Transform, Vec2, Vec2Buffer } from "@yagejs/core";
import { SceneRenderTreeKey } from "@yagejs/renderer";
import type {
  CameraComponent,
  RenderTargetHandle,
  RendererPlugin,
  SceneRenderTree,
} from "@yagejs/renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LightSource } from "./LightSource.js";
import { LightingWorld } from "./LightingWorld.js";
import { OverlayLightingRenderer } from "./OverlayLightingRenderer.js";
import { LightingWorldKey } from "./types.js";

// This file leaves `@yagejs/renderer` unmocked, so lights are drawn with the
// renderer's own `radialGradient`.

/**
 * Stub `document` with a canvas whose 2D context records the color stops it
 * is given. The stub lists what Pixi's gradient build calls.
 */
function stubCanvas(): string[] {
  const colorStops: string[] = [];
  const canvasGradient = {
    addColorStop: (_offset: number, color: string) => {
      colorStops.push(color);
    },
  };
  const context = {
    createRadialGradient: () => canvasGradient,
    fillRect: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
  };
  vi.stubGlobal("document", {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  });
  return colorStops;
}

function createBackend(): {
  world: LightingWorld;
  backend: OverlayLightingRenderer;
} {
  const { scene } = createMockScene();
  const tree = {
    ensureLayer: vi.fn(() => ({
      name: "lighting",
      space: "screen",
      group: "world",
      container: new Container(),
    })),
  } as unknown as SceneRenderTree;
  scene.registerScoped(SceneRenderTreeKey, tree);
  const target = {
    texture: Texture.EMPTY,
    invalidate: vi.fn(),
    renderIfNeeded: vi.fn(() => true),
    resize: vi.fn(),
    destroy: vi.fn(),
  } as unknown as RenderTargetHandle;
  const renderer = {
    virtualSize: { width: 800, height: 600 },
    createRenderTarget: vi.fn(() => target),
  } as unknown as RendererPlugin;
  const world = new LightingWorld(scene, { level: 0.2 });
  scene.registerScoped(LightingWorldKey, world);
  const backend = new OverlayLightingRenderer({
    scene,
    world,
    renderer,
    bounce: null,
  });
  return { world, backend };
}

function addLight(
  world: LightingWorld,
  x: number,
  intensity: number,
  cone?: number,
): LightSource {
  const entity = world.scene.spawn("light");
  entity.add(new Transform({ position: new Vec2(x, 80) }));
  return entity.add(
    new LightSource({
      radius: 30,
      intensity,
      color: 0xff8844,
      ...(cone === undefined ? {} : { cone: { angle: cone } }),
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("OverlayLightingRenderer with the renderer's gradients", () => {
  it("draws a light whose intensity has faded below 1e-6", () => {
    const colorStops = stubCanvas();
    const { world, backend } = createBackend();
    // A full circle and a cone build their gradients in different spaces.
    const light = addLight(world, 120, 0.8);
    const cone = addLight(world, 200, 0.8, Math.PI / 2);
    const camera = {
      zoom: 2,
      effectiveZoom: 2,
      effectiveRotation: 0,
      viewportWidth: 800,
      viewportHeight: 600,
      getEffectivePositionInto: (out: Vec2Buffer) => out.set(0, 0),
      worldToScreenInto: (out: Vec2Buffer) => out.set(44, 55),
    } as unknown as CameraComponent;
    const frame = { camera, width: 800, height: 600 };

    backend.render(frame);
    expect(colorStops).toEqual([
      "#ff8844cc",
      "#ff884400",
      "#ff8844cc",
      "#ff884400",
    ]);

    // JavaScript prints this intensity as "9.7e-7".
    colorStops.length = 0;
    light.intensity = 9.7e-7;
    cone.intensity = 9.7e-7;
    expect(() => {
      backend.render(frame);
    }).not.toThrow();
    expect(colorStops).toEqual([
      "#ff884400",
      "#ff884400",
      "#ff884400",
      "#ff884400",
    ]);

    // A light created already faded builds its gradient at another call.
    colorStops.length = 0;
    addLight(world, 10, 9.7e-7);
    expect(() => {
      backend.render(frame);
    }).not.toThrow();
    expect(colorStops).toEqual(["#ff884400", "#ff884400"]);

    backend.destroy();
  });
});
