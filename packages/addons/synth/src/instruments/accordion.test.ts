import { describe, expect, it } from "vitest";
import { instrumentHealth, SR, renderNote } from "./health.testing.js";
import { accordion } from "./accordion.js";
import { rms } from "../core/dsp/analysis.testing.js";

const {
  expectDeterministic,
  expectHealthy,
  expectSoftAttack,
  expectSustainLoop,
  expectTopNoteRenders,
} = instrumentHealth(expect);

describe("accordion", () => {
  it("renders an in-tune sustain loop across its range", () => {
    for (const midi of [54, 64, 74]) {
      const sample = renderNote(accordion, midi);
      expectHealthy(sample, 2.2, 2.4);
      expectSustainLoop(sample, midi, 25);
      expect(sample.rootNote).toBeCloseTo(midi, 3);
    }
  });

  it("starts softly and holds the loop", () => {
    expectSoftAttack(renderNote(accordion, 64));
  });

  it("pulses with the bellows tremolo", () => {
    const sample = renderNote(accordion, 64, 5);
    const window = Math.round(0.02 * SR);
    const levels: number[] = [];
    const start = Math.round(sample.loopStart! * SR);
    for (let s = start; s < start + Math.round(0.4 * SR); s += window)
      levels.push(rms(sample.samples, s, s + window));
    expect(Math.max(...levels) / Math.min(...levels)).toBeGreaterThan(1.05);
  });

  it("renders the same samples for a seed, also in the worker", () => {
    expectDeterministic(accordion);
  });

  it("renders its top note at the lowest sample rate", () => {
    expectTopNoteRenders(accordion);
  });
});
