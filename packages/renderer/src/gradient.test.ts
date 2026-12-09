import { describe, it, expect, vi } from "vitest";

const { captured } = vi.hoisted(() => {
  const captured: { calls: unknown[] } = { calls: [] };
  return { captured };
});

vi.mock("pixi.js", () => ({
  // eslint-disable-next-line @typescript-eslint/no-extraneous-class
  FillGradient: class {
    constructor(options: unknown) {
      captured.calls.push(options);
    }
  },
}));

import { linearGradient, radialGradient } from "./gradient.js";

describe("linearGradient", () => {
  it("defaults to a vertical top-to-bottom gradient in local space", () => {
    captured.calls.length = 0;
    linearGradient({
      stops: [
        { offset: 0, color: 0x000000, alpha: 1 },
        { offset: 1, color: 0xffffff, alpha: 0 },
      ],
    });
    expect(captured.calls[0]).toMatchObject({
      type: "linear",
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      textureSpace: "local",
    });
  });

  it("honours the horizontal axis shorthand", () => {
    captured.calls.length = 0;
    linearGradient({
      axis: "horizontal",
      stops: [
        { offset: 0, color: 0x000000 },
        { offset: 1, color: 0xffffff },
      ],
    });
    expect(captured.calls[0]).toMatchObject({
      start: { x: 0, y: 0 },
      end: { x: 1, y: 0 },
    });
  });

  it("prefers explicit start/end over axis shorthand", () => {
    captured.calls.length = 0;
    linearGradient({
      axis: "horizontal",
      start: { x: 10, y: 20 },
      end: { x: 30, y: 40 },
      space: "global",
      stops: [
        { offset: 0, color: 0x000000 },
        { offset: 1, color: 0xffffff },
      ],
    });
    expect(captured.calls[0]).toMatchObject({
      start: { x: 10, y: 20 },
      end: { x: 30, y: 40 },
      textureSpace: "global",
    });
  });

  it("passes each stop to pixi as numeric channels and alpha", () => {
    captured.calls.length = 0;
    linearGradient({
      stops: [
        { offset: 0, color: 0xff8040, alpha: 0.5 },
        { offset: 1, color: 0x102030 },
      ],
    });
    const opts = captured.calls[0] as { colorStops: unknown[] };
    expect(opts.colorStops).toEqual([
      { offset: 0, color: { r: 255, g: 128, b: 64, a: 0.5 } },
      { offset: 1, color: { r: 16, g: 32, b: 48, a: 1 } },
    ]);
  });
});

describe("radialGradient", () => {
  it("defaults to a centered local-space gradient from r=0 to r=0.5", () => {
    captured.calls.length = 0;
    radialGradient({
      stops: [
        { offset: 0, color: 0xff0000 },
        { offset: 1, color: 0x000000, alpha: 0 },
      ],
    });
    expect(captured.calls[0]).toMatchObject({
      type: "radial",
      center: { x: 0.5, y: 0.5 },
      innerRadius: 0,
      outerRadius: 0.5,
      textureSpace: "local",
    });
  });

  it("passes custom center, radii, and space through", () => {
    captured.calls.length = 0;
    radialGradient({
      center: { x: 100, y: 100 },
      innerRadius: 5,
      outerRadius: 80,
      space: "global",
      stops: [
        { offset: 0, color: 0xffffff },
        { offset: 1, color: 0x000000 },
      ],
    });
    expect(captured.calls[0]).toMatchObject({
      center: { x: 100, y: 100 },
      innerRadius: 5,
      outerRadius: 80,
      textureSpace: "global",
    });
  });

  it("defaults outerCenter to center and forwards an explicit value", () => {
    captured.calls.length = 0;
    radialGradient({
      center: { x: 50, y: 50 },
      stops: [{ offset: 0, color: 0xffffff }],
    });
    expect(captured.calls[0]).toMatchObject({
      outerCenter: { x: 50, y: 50 },
    });

    captured.calls.length = 0;
    radialGradient({
      center: { x: 0.5, y: 0.5 },
      outerCenter: { x: 0.7, y: 0.3 },
      stops: [{ offset: 0, color: 0xffffff }],
    });
    expect(captured.calls[0]).toMatchObject({
      outerCenter: { x: 0.7, y: 0.3 },
    });
  });

  it("passes each stop to pixi as numeric channels and alpha (radial)", () => {
    captured.calls.length = 0;
    radialGradient({
      stops: [
        { offset: 0, color: 0xff8040, alpha: 0.5 },
        { offset: 1, color: 0x102030 },
      ],
    });
    const opts = captured.calls[0] as { colorStops: unknown[] };
    expect(opts.colorStops).toEqual([
      { offset: 0, color: { r: 255, g: 128, b: 64, a: 0.5 } },
      { offset: 1, color: { r: 16, g: 32, b: 48, a: 1 } },
    ]);
  });
});

describe.each([
  ["linearGradient", linearGradient],
  ["radialGradient", radialGradient],
] as const)("%s stop validation", (name, create) => {
  const first = { offset: 0, color: 0xffffff };

  it.each([NaN, Infinity, 2, -0.5])("throws for alpha %s", (alpha) => {
    captured.calls.length = 0;
    expect(() =>
      create({ stops: [first, { offset: 1, color: 0xffffff, alpha }] }),
    ).toThrow(
      new RangeError(
        `${name}: stops[1].alpha must be a finite number from 0 to 1, got ${alpha}`,
      ),
    );
    expect(captured.calls).toHaveLength(0);
  });

  it.each([NaN, -Infinity, 1.5, -0.1])("throws for offset %s", (offset) => {
    captured.calls.length = 0;
    expect(() =>
      create({ stops: [first, { offset, color: 0xffffff }] }),
    ).toThrow(
      new RangeError(
        `${name}: stops[1].offset must be a finite number from 0 to 1, got ${offset}`,
      ),
    );
    expect(captured.calls).toHaveLength(0);
  });

  it.each([NaN, -1, 0x1000000, 1.5])("throws for color %s", (color) => {
    captured.calls.length = 0;
    expect(() => create({ stops: [{ offset: 0, color }] })).toThrow(
      new RangeError(
        `${name}: stops[0].color must be an integer from 0x000000 to 0xffffff, got ${color}`,
      ),
    );
    expect(captured.calls).toHaveLength(0);
  });

  it("accepts the ends of each range", () => {
    expect(() =>
      create({
        stops: [
          { offset: 0, color: 0x000000, alpha: 0 },
          { offset: 1, color: 0xffffff, alpha: 1 },
        ],
      }),
    ).not.toThrow();
  });
});

const stops = [
  { offset: 0, color: 0x000000 },
  { offset: 1, color: 0xffffff },
];

describe("linearGradient geometry validation", () => {
  it.each([
    ["start", "x", NaN],
    ["start", "y", Infinity],
    ["end", "x", -Infinity],
    ["end", "y", NaN],
  ] as const)("throws for %s.%s %s", (point, axis, value) => {
    captured.calls.length = 0;
    expect(() =>
      linearGradient({ stops, [point]: { x: 0, y: 0, [axis]: value } }),
    ).toThrow(
      new RangeError(
        `linearGradient: ${point}.${axis} must be a finite number, got ${value}`,
      ),
    );
    expect(captured.calls).toHaveLength(0);
  });

  it("accepts negative and large finite points", () => {
    expect(() =>
      linearGradient({
        stops,
        start: { x: -50, y: 0 },
        end: { x: 4000, y: -3 },
        space: "global",
      }),
    ).not.toThrow();
  });
});

describe("radialGradient geometry validation", () => {
  it.each([
    ["center", "x", NaN],
    ["center", "y", Infinity],
    ["outerCenter", "x", -Infinity],
    ["outerCenter", "y", NaN],
  ] as const)("throws for %s.%s %s", (point, axis, value) => {
    captured.calls.length = 0;
    expect(() =>
      radialGradient({ stops, [point]: { x: 0, y: 0, [axis]: value } }),
    ).toThrow(
      new RangeError(
        `radialGradient: ${point}.${axis} must be a finite number, got ${value}`,
      ),
    );
    expect(captured.calls).toHaveLength(0);
  });

  it.each([
    ["innerRadius", NaN],
    ["innerRadius", -1],
    ["innerRadius", Infinity],
    ["outerRadius", NaN],
    ["outerRadius", -0.5],
    ["outerRadius", Infinity],
  ] as const)("throws for %s %s", (radius, value) => {
    captured.calls.length = 0;
    expect(() => radialGradient({ stops, [radius]: value })).toThrow(
      new RangeError(
        `radialGradient: ${radius} must be a finite number ≥ 0, got ${value}`,
      ),
    );
    expect(captured.calls).toHaveLength(0);
  });

  it("accepts a radius of 0 and a negative center", () => {
    expect(() =>
      radialGradient({
        stops,
        center: { x: -10, y: -10 },
        innerRadius: 0,
        outerRadius: 0,
        space: "global",
      }),
    ).not.toThrow();
  });
});
