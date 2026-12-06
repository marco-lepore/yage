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
});
