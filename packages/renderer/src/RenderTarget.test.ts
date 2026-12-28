import { describe, it, expect } from "vitest";
import { Container, WebGLRenderer } from "pixi.js";
import type { Renderer } from "pixi.js";
import { createRenderTarget } from "./RenderTarget.js";
import type {
  RenderTargetDrawing,
  RenderTargetOptions,
} from "./RenderTarget.js";

interface CapturedRender {
  container: Container;
  target: unknown;
  clear?: boolean;
  clearColor?: unknown;
  transform?: unknown;
}

/**
 * Stand-in for the live Pixi renderer: records what would have been drawn.
 * `resolution` mirrors a HiDPI canvas so the resolution math is visible.
 */
function fakeRenderer(resolution = 2): {
  renderer: Renderer;
  calls: CapturedRender[];
} {
  const calls: CapturedRender[] = [];
  const renderer = {
    resolution,
    render(options: CapturedRender) {
      calls.push(options);
    },
  };
  return { renderer: renderer as unknown as Renderer, calls };
}

function makeTarget(
  options?: Partial<RenderTargetOptions>,
  resolution = 2,
): {
  source: Container;
  calls: CapturedRender[];
  renderer: Renderer;
  target: ReturnType<typeof createRenderTarget>;
} {
  const { renderer, calls } = fakeRenderer(resolution);
  const source = new Container();
  const target = createRenderTarget(renderer, source, {
    width: 400,
    height: 300,
    ...options,
  });
  return { source, calls, renderer, target };
}

describe("createRenderTarget", () => {
  it("sizes the texture in source coordinates at the renderer's resolution", () => {
    const { target } = makeTarget();
    expect(target.width).toBe(400);
    expect(target.height).toBe(300);
    expect(target.resolution).toBe(2);
    expect(target.texture.source.pixelWidth).toBe(800);
    expect(target.texture.source.pixelHeight).toBe(600);
  });

  it("resolutionScale trades texels for sharpness without changing the size", () => {
    const { target } = makeTarget({ resolutionScale: 0.5 });
    // Same measured size, a quarter of the texels.
    expect(target.width).toBe(400);
    expect(target.height).toBe(300);
    expect(target.resolution).toBe(1);
    expect(target.texture.source.pixelWidth).toBe(400);
    expect(target.texture.source.pixelHeight).toBe(300);
  });

  it("rejects a non-positive size or scale", () => {
    expect(() => makeTarget({ width: 0 })).toThrow(/width/);
    expect(() => makeTarget({ height: -10 })).toThrow(/height/);
    expect(() => makeTarget({ resolutionScale: 0 })).toThrow(/resolutionScale/);
  });

  it("starts pending, renders once, then stays clean until invalidated", () => {
    const { target, calls } = makeTarget();
    expect(target.needsRender).toBe(true);

    expect(target.renderIfNeeded()).toBe(true);
    expect(calls).toHaveLength(1);
    expect(target.needsRender).toBe(false);

    expect(target.renderIfNeeded()).toBe(false);
    expect(calls).toHaveLength(1);

    target.invalidate();
    expect(target.renderIfNeeded()).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("render() draws whether or not anything is pending", () => {
    const { target, calls } = makeTarget();
    target.render();
    target.render();
    expect(calls).toHaveLength(2);
    expect(target.needsRender).toBe(false);
  });

  it("draws the source into its own texture, clearing first", () => {
    const { target, source, calls } = makeTarget({ clearColor: 0x101020 });
    target.render();
    expect(calls[0]?.container).toBe(source);
    expect(calls[0]?.target).toBe(target.texture);
    expect(calls[0]?.clear).toBe(true);
    const clearColor = calls[0]?.clearColor as number[];
    expect(clearColor).toHaveLength(4);
    expect(clearColor[0]).toBeCloseTo(16 / 255, 5);
    expect(clearColor[1]).toBeCloseTo(16 / 255, 5);
    expect(clearColor[2]).toBeCloseTo(32 / 255, 5);
    expect(clearColor[3]).toBe(1);
  });

  it("normalises an opaque-black clearColor to RGBA", () => {
    // Pixi only converts a *truthy* clearColor, so a bare `0` would reach the
    // backend as a number where an array is expected.
    const { target, calls } = makeTarget({ clearColor: 0x000000 });
    target.render();
    expect(calls[0]?.clearColor).toEqual([0, 0, 0, 1]);
  });

  it("omits clearColor when none was configured", () => {
    const { target, calls } = makeTarget();
    target.render();
    expect(calls[0]).not.toHaveProperty("clearColor");
  });

  it("draws in the source's own space — the fit and camera transforms do not reach it", () => {
    const { target, source, calls } = makeTarget();
    // Stands in for the chain the renderer really parents scenes under: the
    // fit transform on `_worldRoot` plus a camera offset.
    const fitAndCamera = new Container();
    fitAndCamera.scale.set(3);
    fitAndCamera.position.set(120, 45);
    fitAndCamera.addChild(source);

    const child = new Container();
    child.position.set(100, 50);
    source.addChild(child);

    target.render();

    // No transform is supplied, so Pixi draws with the source's own local
    // transform — identity here despite the scaled, offset ancestor.
    expect(calls[0]).not.toHaveProperty("transform");
    source.updateLocalTransform();
    expect(source.localTransform.a).toBe(1);
    expect(source.localTransform.tx).toBe(0);
    expect(source.localTransform.ty).toBe(0);
  });

  it("a moved source shifts its content inside the buffer", () => {
    const { target, source, calls } = makeTarget();
    source.position.set(25, 10);
    target.render();

    // The source's OWN transform is the one Pixi applies, so offsetting the
    // source offsets everything it holds within the texture.
    expect(calls[0]).not.toHaveProperty("transform");
    source.updateLocalTransform();
    expect(source.localTransform.tx).toBe(25);
    expect(source.localTransform.ty).toBe(10);
  });

  it("skips a hidden source and keeps the render pending", () => {
    const { target, source, calls } = makeTarget();
    source.visible = false;

    expect(target.renderIfNeeded()).toBe(false);
    expect(calls).toHaveLength(0);
    expect(target.needsRender).toBe(true);

    source.visible = true;
    expect(target.renderIfNeeded()).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("a forced render on a hidden source re-arms instead of being dropped", () => {
    const { target, source, calls } = makeTarget();
    target.renderIfNeeded();
    expect(target.needsRender).toBe(false);

    // The caller changed the source and forced a draw, but it is hidden. The
    // request has to survive, or the change is lost with nothing to replay it.
    source.visible = false;
    target.render();
    expect(calls).toHaveLength(1);
    expect(target.needsRender).toBe(true);

    source.visible = true;
    expect(target.renderIfNeeded()).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("resize changes the measured size and re-arms the render", () => {
    const { target } = makeTarget();
    target.renderIfNeeded();
    expect(target.needsRender).toBe(false);

    target.resize(200, 100);
    expect(target.width).toBe(200);
    expect(target.height).toBe(100);
    expect(target.resolution).toBe(2);
    expect(target.needsRender).toBe(true);
  });

  it("resize can also change the texel density", () => {
    const { target } = makeTarget();
    target.resize(200, 100, 0.25);
    expect(target.resolution).toBe(0.5);
    expect(target.texture.source.pixelWidth).toBe(100);
  });

  it("a size that lands between texels is rounded up to a whole one", () => {
    // Pixi stores whole texels, so at a reduced density the measured size is
    // quantised to the nearest size that divides evenly. Documented, not fixed:
    // rounding here would only move the discrepancy somewhere less visible.
    const { target } = makeTarget();
    target.resize(1279, 719, 0.25);
    expect(target.resolution).toBe(0.5);
    expect(target.texture.source.pixelWidth).toBe(640);
    expect(target.width).toBe(1280);
    expect(target.height).toBe(720);
  });

  it("throws a named error when the source was destroyed first", () => {
    const { target, source } = makeTarget();
    source.destroy();

    // Without the guard this surfaces as a TypeError from inside Pixi's own
    // transform update, naming nothing the caller can act on.
    expect(() => target.render()).toThrow(
      /source container has been destroyed/,
    );
    expect(() => target.renderIfNeeded()).toThrow(
      /source container has been destroyed/,
    );
  });

  it("resize keeps the configured density when the renderer's resolution changes", () => {
    const { target, renderer } = makeTarget({ resolutionScale: 0.5 });
    expect(target.resolution).toBe(1); // renderer 2 x scale 0.5

    renderer.resolution = 3;
    target.resize(200, 100);
    expect(target.resolution).toBe(1.5); // renderer 3 x the SAME scale 0.5
  });

  it("resize with an explicit scale replaces the configured one", () => {
    const { target, renderer } = makeTarget({ resolutionScale: 0.5 });
    target.resize(200, 100, 0.25);
    expect(target.resolution).toBe(0.5);

    renderer.resolution = 4;
    target.resize(200, 100);
    expect(target.resolution).toBe(1); // 4 x 0.25, the replacement scale
  });

  it("destroy releases the texture and is repeatable", () => {
    const { target } = makeTarget();
    const texture = target.texture;
    target.destroy();
    expect(texture.destroyed).toBe(true);
    expect(() => target.destroy()).not.toThrow();
  });

  it("every read after destroy names the handle and the member", () => {
    const { target } = makeTarget();
    target.destroy();

    expect(() => target.width).toThrow(
      "RenderTargetHandle.width: the handle is destroyed.",
    );
    expect(() => target.height).toThrow("RenderTargetHandle.height");
    expect(() => target.resolution).toThrow("RenderTargetHandle.resolution");
    expect(() => target.texture).toThrow("RenderTargetHandle.texture");
    expect(() => target.render()).toThrow("RenderTargetHandle.render");
    expect(() => target.resize(10, 10)).toThrow("RenderTargetHandle.resize");
  });
});

/** Pixi's own dispatch lists, which a target joins while it follows them. */
function fakeRunners(): WebGLRenderer["runners"] {
  return new WebGLRenderer().runners;
}

describe("deferred target drawing", () => {
  it("keeps dependent draws pending while their input is hidden", () => {
    const { renderer, calls } = fakeRenderer();
    const runners = fakeRunners();
    const prerender = runners.prerender;
    Object.assign(renderer, { runners });
    const stage = new Container();
    const drawing: RenderTargetDrawing = {
      stage,
      isEnabled: () => true,
      live: new Set(),
    };
    const source = new Container();
    const input = createRenderTarget(
      renderer,
      source,
      { width: 10, height: 10 },
      drawing,
    );
    const output = createRenderTarget(
      renderer,
      new Container(),
      {
        width: 10,
        height: 10,
        dependsOn: [input],
      },
      drawing,
    );
    input.render();
    output.render();
    calls.length = 0;
    source.visible = false;
    input.invalidate();
    expect(input.renderIfNeeded()).toBe(false);
    output.render();
    prerender.emit({ container: stage });
    expect(calls).toHaveLength(0);
    expect(output.needsRender).toBe(true);
    source.visible = true;
    prerender.emit({ container: stage });
    expect(calls.map((call) => call.target)).toEqual([
      input.texture,
      output.texture,
    ]);
    expect(input.needsRender).toBe(false);
    expect(output.renderIfNeeded()).toBe(false);
    output.destroy();
    input.destroy();
  });

  it("flushes only requested targets, in order, before drawing the stage", () => {
    const { renderer, calls } = fakeRenderer();
    const runners = fakeRunners();
    const prerender = runners.prerender;
    Object.assign(renderer, { runners });
    const stage = new Container();
    let enabled = false;
    const drawing: RenderTargetDrawing = {
      stage,
      isEnabled: () => enabled,
      live: new Set(),
    };
    const source = new Container();
    const first = createRenderTarget(
      renderer,
      source,
      { width: 10, height: 10 },
      drawing,
    );
    const second = createRenderTarget(
      renderer,
      new Container(),
      { width: 10, height: 10 },
      drawing,
    );
    const unrequested = createRenderTarget(
      renderer,
      new Container(),
      { width: 10, height: 10 },
      drawing,
    );
    expect(first.renderIfNeeded()).toBe(false);
    second.render();
    expect(calls).toHaveLength(0);
    prerender.emit({ container: source });
    expect(calls).toHaveLength(0);
    prerender.emit({ container: stage });
    expect(calls.map((call) => call.target)).toEqual([
      first.texture,
      second.texture,
    ]);
    expect(first.needsRender).toBe(false);
    expect(unrequested.needsRender).toBe(true);
    first.invalidate();
    prerender.emit({ container: stage });
    expect(calls).toHaveLength(2);
    enabled = true;
    expect(first.renderIfNeeded()).toBe(true);
    enabled = false;
    first.render();
    first.destroy();
    prerender.emit({ container: stage });
    expect(calls).toHaveLength(3);
    second.destroy();
    unrequested.destroy();
    expect(prerender.items).toHaveLength(0);
  });
});

describe("render-target layer drawing", () => {
  function layerTarget(refresh: "every-frame" | "on-demand") {
    const { renderer, calls } = fakeRenderer();
    const runners = fakeRunners();
    const prerender = runners.prerender;
    Object.assign(renderer, { runners });
    const stage = new Container();
    const source = new Container();
    const target = createRenderTarget(
      renderer,
      source,
      { width: 10, height: 10 },
      { stage, isEnabled: () => true, refresh, live: new Set() },
    );
    return { calls, prerender, stage, source, target };
  }

  it("redraws an every-frame target before each stage render", () => {
    const { calls, prerender, stage, source, target } =
      layerTarget("every-frame");
    prerender.emit({ container: stage });
    prerender.emit({ container: stage });
    expect(calls.map((call) => call.container)).toEqual([source, source]);
    expect(target.needsRender).toBe(false);
    target.destroy();
  });

  it("ignores renders of anything but the stage", () => {
    const { calls, prerender, source, target } = layerTarget("every-frame");
    prerender.emit({ container: source });
    expect(calls).toHaveLength(0);
    target.destroy();
  });

  it("redraws an on-demand target only after invalidate or resize", () => {
    const { calls, prerender, stage, target } = layerTarget("on-demand");
    prerender.emit({ container: stage });
    prerender.emit({ container: stage });
    expect(calls).toHaveLength(1);
    target.invalidate();
    expect(target.needsRender).toBe(true);
    prerender.emit({ container: stage });
    expect(calls).toHaveLength(2);
    target.resize(20, 20);
    prerender.emit({ container: stage });
    prerender.emit({ container: stage });
    expect(calls).toHaveLength(3);
    target.destroy();
  });
});

describe("a replaced graphics context", () => {
  function followed(options?: Partial<RenderTargetOptions>): {
    target: ReturnType<typeof createRenderTarget>;
    runners: WebGLRenderer["runners"];
    stage: Container;
    source: Container;
    calls: CapturedRender[];
    renderer: Renderer;
  } {
    const { renderer, calls } = fakeRenderer(1);
    const runners = fakeRunners();
    Object.assign(renderer, { runners });
    const stage = new Container();
    const source = new Container();
    const target = createRenderTarget(
      renderer,
      source,
      { width: 10, height: 10, ...options },
      { stage, isEnabled: () => true, live: new Set() },
    );
    return { target, runners, stage, source, calls, renderer };
  }

  it("follows the context only while the renderer draws the buffer", () => {
    const { target, runners } = followed();
    expect(runners.contextChange.items).toHaveLength(1);

    target.destroy();
    expect(runners.contextChange.items).toHaveLength(0);
    expect(runners.prerender.items).toHaveLength(0);

    const { renderer } = fakeRenderer(1);
    const runnersWithoutDrawing = fakeRunners();
    Object.assign(renderer, { runners: runnersWithoutDrawing });
    createRenderTarget(renderer, new Container(), { width: 10, height: 10 });
    expect(runnersWithoutDrawing.contextChange.items).toHaveLength(0);
  });

  it("draws a clean buffer again at the next frame", () => {
    const { target, runners, stage, calls } = followed();
    target.render();
    calls.length = 0;
    expect(target.needsRender).toBe(false);

    runners.contextChange.emit();
    expect(target.needsRender).toBe(true);

    runners.prerender.emit({ container: stage });
    expect(calls).toHaveLength(1);
    expect(target.needsRender).toBe(false);
  });

  it("waits for its input before drawing again", () => {
    const { renderer, calls } = fakeRenderer(1);
    const runners = fakeRunners();
    Object.assign(renderer, { runners });
    const stage = new Container();
    const drawing: RenderTargetDrawing = {
      stage,
      isEnabled: () => true,
      live: new Set(),
    };
    const inputSource = new Container();
    const input = createRenderTarget(
      renderer,
      inputSource,
      { width: 10, height: 10 },
      drawing,
    );
    const output = createRenderTarget(
      renderer,
      new Container(),
      { width: 10, height: 10, dependsOn: [input] },
      drawing,
    );
    input.render();
    output.render();
    calls.length = 0;

    inputSource.visible = false;
    runners.contextChange.emit();
    runners.prerender.emit({ container: stage });
    expect(calls).toHaveLength(0);

    inputSource.visible = true;
    runners.prerender.emit({ container: stage });
    expect(calls.map((call) => call.target)).toEqual([
      input.texture,
      output.texture,
    ]);
  });

  it("names the destroyed source when it cannot draw again", () => {
    const { target, runners, stage, source } = followed();
    target.render();
    source.destroy();

    runners.contextChange.emit();
    expect(() => runners.prerender.emit({ container: stage })).toThrow(
      /source container has been destroyed/,
    );
  });

  it("keeps the requested size across a round trip through fractional density", () => {
    const { target, runners, renderer } = followed({ followResolution: true });
    target.resize(101, 51);
    (renderer as { resolution: number }).resolution = 0.5;
    runners.resolutionChange.emit(0.5);
    expect(target.width).toBe(102);
    (renderer as { resolution: number }).resolution = 1;
    runners.resolutionChange.emit(1);
    expect(target.width).toBe(101);
    expect(target.height).toBe(51);
    target.destroy();
  });

  it("keeps the texel density of a following buffer and leaves the others", () => {
    const { target, runners, stage, calls, renderer } = followed({
      followResolution: true,
      resolutionScale: 0.5,
    });
    const other = followed();
    target.render();
    calls.length = 0;

    (renderer as { resolution: number }).resolution = 2;
    runners.resolutionChange.emit(2);

    expect(target.resolution).toBe(1);
    expect(target.width).toBe(10);
    expect(target.needsRender).toBe(true);
    runners.prerender.emit({ container: stage });
    expect(calls).toHaveLength(1);

    expect(other.runners.resolutionChange.items).toHaveLength(0);
  });
});
