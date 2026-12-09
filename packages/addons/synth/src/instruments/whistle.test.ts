import { describe, expect, it } from "vitest";
import { instrumentHealth, pitchCents, renderNote } from "./health.testing.js";
import { whistle } from "./whistle.js";

const {
  expectDeterministic,
  expectHealthy,
  expectSoftAttack,
  expectSustainLoop,
  expectTopNoteRenders,
} = instrumentHealth(expect);

describe("whistle", () => {
  it("renders an in-tune sustain loop across its range", () => {
    for (const midi of [76, 86]) {
      const sample = renderNote(whistle, midi);
      expectHealthy(sample, 1.9, 2.1);
      expectSustainLoop(sample, midi, 25);
      expect(sample.rootNote).toBeCloseTo(midi, 3);
    }
  });

  it("starts softly and holds the loop", () => {
    expectSoftAttack(renderNote(whistle, 79));
  });

  it("scoops into the note and swells into a vibrato", () => {
    const sample = renderNote(whistle, 79, 1);
    expect(pitchCents(sample, 79, 0.005, 1024)).toBeLessThan(-8);
    const cents: number[] = [];
    for (let k = 0; k < 8; k++)
      cents.push(pitchCents(sample, 79, sample.loopStart! + k * 0.024, 1024));
    expect(Math.max(...cents) - Math.min(...cents)).toBeGreaterThan(8);
  });

  it("renders the same samples for a seed, also in the worker", () => {
    expectDeterministic(whistle);
  });

  it("renders its top note at the lowest sample rate", () => {
    expectTopNoteRenders(whistle);
  });
});
