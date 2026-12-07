import { describe, expect, it } from "vitest";
import { linearRange, logRange, mapSynthLoop } from "./loops.js";

const drill = {
  gain: [0.5, 2] as const,
  filters: [
    { id: "tone", frequency: [200, 3200] as const, q: [0.7, 4] as const },
  ],
  voices: [{ volume: [0.2, 1] as const }, { speed: [1, 4] as const }],
};

describe("loop value mapping", () => {
  it("maps linear settings linearly and frequency and speed on a log scale", () => {
    expect(linearRange([0.2, 1], 0.5)).toBeCloseTo(0.6, 9);
    expect(linearRange(0.3, 0.9)).toBe(0.3);
    expect(logRange([200, 3200], 0.5)).toBeCloseTo(800, 9);
    expect(logRange([1, 4], 0.5)).toBeCloseTo(2, 9);
    expect(mapSynthLoop(drill, 0.5)).toEqual({
      gain: 1.25,
      filters: {
        tone: { frequency: expect.closeTo(800, 6), q: expect.closeTo(2.35, 9) },
      },
      voices: [
        { volume: expect.closeTo(0.6, 9), speed: 1 },
        { volume: 1, speed: expect.closeTo(2, 9) },
      ],
    });
  });

  it("stays inside its endpoints on a log scale", () => {
    expect(logRange([43, 22050], 1)).toBe(22050);
    expect(linearRange([1000, 0.0001], 1)).toBe(0.0001);
    expect(logRange([43, 22050], 0)).toBe(43);
    expect(logRange([22050, 43], 1)).toBe(43);
    const tiny = logRange([1e-320, 20000], 0.5);
    expect(Number.isFinite(tiny)).toBe(true);
    expect(tiny).toBeLessThanOrEqual(20000);
    expect(tiny).toBeGreaterThan(0);
  });
});
