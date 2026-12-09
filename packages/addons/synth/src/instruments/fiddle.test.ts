import { describe, expect, it } from "vitest";
import { instrumentHealth, pitchCents, renderNote } from "./health.testing.js";
import { fiddle } from "./fiddle.js";

const {
  expectDeterministic,
  expectHealthy,
  expectSoftAttack,
  expectSustainLoop,
  expectTopNoteRenders,
} = instrumentHealth(expect);

describe("fiddle", () => {
  it("renders an in-tune sustain loop across its range", () => {
    for (const midi of [57, 67, 77]) {
      const sample = renderNote(fiddle, midi);
      expectHealthy(sample, 2.2, 2.4);
      expectSustainLoop(sample, midi, 25);
      expect(sample.rootNote).toBeCloseTo(midi, 3);
    }
  });

  it("starts softly and holds the loop", () => {
    expectSoftAttack(renderNote(fiddle, 67));
  });

  it("swells into a vibrato after the bow bites", () => {
    const sample = renderNote(fiddle, 69, 4);
    const settled: number[] = [];
    const inLoop: number[] = [];
    for (let k = 0; k < 6; k++) {
      settled.push(pitchCents(sample, 69, 0.06 + k * 0.012, 1024));
      inLoop.push(pitchCents(sample, 69, sample.loopStart! + k * 0.03, 1024));
    }
    const spread = (cents: number[]): number =>
      Math.max(...cents) - Math.min(...cents);
    expect(spread(inLoop)).toBeGreaterThan(2 * spread(settled));
  });

  it("renders the same samples for a seed, also in the worker", () => {
    expectDeterministic(fiddle);
  });

  it("renders its top note at the lowest sample rate", () => {
    expectTopNoteRenders(fiddle);
  });
});
