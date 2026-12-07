import { describe, expect, it } from "vitest";
import { instrumentHealth, renderNote } from "./health.testing.js";
import { piano } from "./piano.js";

const {
  expectDecay,
  expectDeterministic,
  expectHealthy,
  expectPitch,
  expectTopNoteRenders,
} = instrumentHealth(expect);

describe("piano", () => {
  it("renders an in-tune note across its range that rings out", () => {
    for (const midi of [36, 48, 60, 72, 84]) {
      const sample = renderNote(piano, midi);
      expectHealthy(sample, 0.7, 12);
      expectPitch(sample, midi, 0.25, 12);
      expectDecay(sample);
      expect(sample.rootNote).toBeCloseTo(midi, 3);
    }
  });

  it("rings longer in the bass than in the treble", () => {
    expect(renderNote(piano, 40, 1).samples.length).toBeGreaterThan(
      renderNote(piano, 84, 1).samples.length,
    );
  });

  it("renders the same samples for a seed, also in the worker", () => {
    expectDeterministic(piano);
  });

  it("renders its top note at the lowest sample rate", () => {
    expectTopNoteRenders(piano);
  });
});
