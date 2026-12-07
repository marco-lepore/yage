import { describe, expect, it } from "vitest";
import { instrumentHealth, renderNote } from "./health.testing.js";
import { musicBox } from "./musicBox.js";

const {
  expectDecay,
  expectDeterministic,
  expectHealthy,
  expectPitch,
  expectTopNoteRenders,
} = instrumentHealth(expect);

describe("musicBox", () => {
  it("renders an in-tune note across its range that rings out", () => {
    for (const midi of [24, 36, 72, 79, 86, 93]) {
      const sample = renderNote(musicBox, midi);
      expectHealthy(sample, 0.9, 2.61);
      expectPitch(sample, midi, 0.15, 12);
      expectDecay(sample);
      expect(sample.rootNote).toBeCloseTo(midi, 3);
    }
  });

  it("lets its bass teeth ring longer than its top", () => {
    expect(renderNote(musicBox, 72, 1).samples.length).toBeGreaterThan(
      renderNote(musicBox, 96, 1).samples.length,
    );
  });

  it("renders the same samples for a seed, also in the worker", () => {
    expectDeterministic(musicBox);
  });

  it("renders its top note at the lowest sample rate", () => {
    expectTopNoteRenders(musicBox);
  });
});
