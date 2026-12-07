import { describe, expect, it } from "vitest";
import { instrumentHealth, SR, renderNote } from "./health.testing.js";
import { glockenspiel } from "./glockenspiel.js";
import { spectralCentroid } from "../core/dsp/analysis.testing.js";

const {
  expectDecay,
  expectDeterministic,
  expectHealthy,
  expectPitch,
  expectValidated,
} = instrumentHealth(expect);

describe("glockenspiel", () => {
  it("renders an in-tune note across its range that rings out", () => {
    for (const midi of [79, 86, 93, 100]) {
      const sample = renderNote(glockenspiel, midi);
      expectHealthy(sample, 0.7, 2.21);
      expectPitch(sample, midi, 0.15, 12);
      expectDecay(sample);
      expect(sample.rootNote).toBeCloseTo(midi, 3);
    }
  });

  it("fades its overtones first, leaving the fundamental", () => {
    const { samples: data } = renderNote(glockenspiel, 84, 2);
    const late = Math.round(0.4 * SR);
    expect(spectralCentroid(data, SR, late, late + 2048)).toBeLessThan(
      spectralCentroid(data, SR, 0, 2048),
    );
  });

  it("renders the same samples for a seed, also in the worker", () => {
    expectDeterministic(glockenspiel);
  });

  it("checks its options before rendering", () => {
    expectValidated(glockenspiel);
  });
});
