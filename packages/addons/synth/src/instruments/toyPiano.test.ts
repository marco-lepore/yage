import { describe, expect, it } from "vitest";
import { instrumentHealth, renderNote } from "./health.testing.js";
import { toyPiano } from "./toyPiano.js";

const {
  expectDecay,
  expectDeterministic,
  expectHealthy,
  expectPitch,
  expectTopNoteRenders,
} = instrumentHealth(expect);

describe("toyPiano", () => {
  it("renders an in-tune note across its range that rings out", () => {
    for (const midi of [24, 36, 60, 67, 74, 81]) {
      const sample = renderNote(toyPiano, midi);
      expectHealthy(sample, 0.5, 1.81);
      expectPitch(sample, midi, 0.12, 25);
      expectDecay(sample);
      expect(sample.rootNote).toBeCloseTo(midi, 3);
    }
  });

  it("holds its pitch as the clang fades", () => {
    for (const midi of [60, 74]) {
      const sample = renderNote(toyPiano, midi);
      expectPitch(sample, midi, 0.35, 25);
    }
  });

  it("renders the same samples for a seed, also in the worker", () => {
    expectDeterministic(toyPiano);
  });

  it("renders its top note at the lowest sample rate", () => {
    expectTopNoteRenders(toyPiano);
  });
});
