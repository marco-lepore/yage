import { describe, expect, it } from "vitest";
import { instrumentHealth, pitchCents, renderNote } from "./health.testing.js";
import { theatreOrgan } from "./theatreOrgan.js";

const {
  expectDeterministic,
  expectHealthy,
  expectSoftAttack,
  expectSustainLoop,
  expectTopNoteRenders,
} = instrumentHealth(expect);

describe("theatreOrgan", () => {
  it("renders an in-tune sustain loop across its range", () => {
    for (const midi of [41, 53, 65, 77]) {
      const sample = renderNote(theatreOrgan, midi);
      expectHealthy(sample, 2.3, 2.5);
      expectSustainLoop(sample, midi, 25);
      expect(sample.rootNote).toBeCloseTo(midi, 3);
    }
  });

  it("starts softly and holds the loop", () => {
    expectSoftAttack(renderNote(theatreOrgan, 60));
  });

  it("sways in pitch on its tremulant", () => {
    const sample = renderNote(theatreOrgan, 60, 3);
    const cents: number[] = [];
    for (let k = 0; k < 10; k++)
      cents.push(pitchCents(sample, 60, sample.loopStart! + k * 0.015, 1024));
    expect(Math.max(...cents) - Math.min(...cents)).toBeGreaterThan(8);
  });

  it("renders the same samples for a seed, also in the worker", () => {
    expectDeterministic(theatreOrgan);
  });

  it("renders its top note at the lowest sample rate", () => {
    expectTopNoteRenders(theatreOrgan);
  });
});
