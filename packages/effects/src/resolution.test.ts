// @vitest-environment happy-dom
import { beforeAll, describe, it, expect, vi } from "vitest";
import type { Effect, EffectFactory, Filter } from "@yagejs/renderer";
import {
  hitFlash,
  bloom,
  outline,
  dropShadow,
  pixelate,
  glow,
  crt,
  chromaticAberration,
  vignette,
  colorGrade,
  godRay,
  shockwave,
  motionBlur,
  oldFilm,
  bulgePinch,
  halftone,
  wave,
  colorize,
  glitch,
  zoomBlur,
  axisBlur,
  implosion,
  dissolve,
} from "./index.js";

function filtersOf(factory: EffectFactory): Filter[] {
  const effect: Effect = factory();
  return Array.isArray(effect.filter) ? effect.filter : [effect.filter];
}

describe("preset filter resolution", () => {
  beforeAll(() => {
    // happy-dom has no 2D canvas; glitch draws its displacement map on one.
    // Every 2D call becomes a no-op so the filter can be built.
    const original = HTMLCanvasElement.prototype.getContext;
    const noop2d = new Proxy(
      {},
      { get: (_target, key) => (key === "canvas" ? undefined : () => {}) },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (type === "2d") return noop2d as CanvasRenderingContext2D;
        return (original as (...args: unknown[]) => unknown).call(
          this,
          type,
          ...rest,
        ) as RenderingContext | null;
      } as HTMLCanvasElement["getContext"],
    );
  });

  // Pixi's filters default to resolution 1, which would draw every preset at
  // half density on a 2x screen. Each preset follows the renderer instead.
  it.each([
    ["hitFlash", hitFlash({})],
    ["bloom", bloom({})],
    ["outline", outline({})],
    ["dropShadow", dropShadow({})],
    ["pixelate", pixelate({})],
    ["glow", glow({})],
    ["crt", crt({})],
    ["chromaticAberration", chromaticAberration({})],
    ["vignette", vignette({})],
    ["colorGrade", colorGrade({ preset: "sepia" })],
    ["godRay", godRay({})],
    ["shockwave", shockwave({})],
    ["motionBlur", motionBlur({})],
    ["oldFilm", oldFilm({})],
    ["bulgePinch", bulgePinch({})],
    ["halftone", halftone({})],
    ["wave", wave({})],
    ["colorize", colorize({ color: 0xf2c14e })],
    ["glitch", glitch({})],
    ["zoomBlur", zoomBlur({})],
    ["axisBlur", axisBlur({})],
    ["implosion", implosion({})],
    ["dissolve", dissolve({})],
  ] as [string, EffectFactory][])(
    "%s builds filters at the renderer's resolution",
    (_name, factory) => {
      const filters = filtersOf(factory);
      expect(filters.length).toBeGreaterThan(0);
      for (const filter of filters) expect(filter.resolution).toBe("inherit");
    },
  );
});
