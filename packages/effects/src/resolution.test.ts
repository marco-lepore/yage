// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, it, expect, vi } from "vitest";
import type { Effect, EffectFactory, Filter } from "@yagejs/renderer";
import * as effects from "./index.js";

/** Options for the presets that need some; every other preset takes `{}`. */
const REQUIRED_OPTIONS: Record<string, unknown> = {
  colorGrade: { preset: "sepia" },
  colorize: { color: 0xf2c14e },
};

/**
 * Every preset the package exports, found from its exports rather than a
 * hand-kept list, so a new preset is covered by this test automatically.
 */
const presets = Object.entries(effects).filter(
  (entry): entry is [string, (options: unknown) => EffectFactory] =>
    typeof entry[1] === "function" &&
    typeof (entry[1] as { name?: unknown }).name === "string" &&
    (entry[1] as { name: string }).name.startsWith("yage:"),
);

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

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("finds every preset the package exports", () => {
    expect(presets.length).toBe(23);
  });

  // Pixi's filters default to resolution 1, which would draw every preset at
  // half density on a 2x screen. Each preset follows the renderer instead.
  it.each(presets)(
    "%s builds filters at the renderer's resolution",
    (name, preset) => {
      const filters = filtersOf(preset(REQUIRED_OPTIONS[name] ?? {}));
      expect(filters.length).toBeGreaterThan(0);
      for (const filter of filters) expect(filter.resolution).toBe("inherit");
    },
  );
});
