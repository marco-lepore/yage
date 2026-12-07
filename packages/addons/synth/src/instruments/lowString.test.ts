import { describe, expect, it } from "vitest";
import {
  instrumentHealth,
  pitchCents,
  SR,
  renderNote,
} from "./health.testing.js";
import { lowString } from "./lowString.js";
import { rms } from "../core/dsp/analysis.testing.js";

const {
  expectDeterministic,
  expectHealthy,
  expectSustainLoop,
  expectTopNoteRenders,
} = instrumentHealth(expect);

describe("lowString", () => {
  it("renders an in-tune sustain loop across its range", () => {
    for (const midi of [36, 48]) {
      const sample = renderNote(lowString, midi);
      expectHealthy(sample, 0.9, 1.1);
      expectSustainLoop(sample, midi, 25);
      expect(sample.rootNote).toBeCloseTo(midi, 3);
    }
  });

  it("bites at once and holds its pitch without vibrato", () => {
    const sample = renderNote(lowString, 48);
    const { samples: data } = sample;
    const start = Math.round(sample.loopStart! * SR);
    const end = Math.round(sample.loopEnd! * SR);
    // Up to level within 30 ms, so a fast re-bowed tremolo speaks on every note.
    expect(
      rms(data, Math.round(0.015 * SR), Math.round(0.03 * SR)),
    ).toBeGreaterThan(rms(data, start, end) * 0.5);
    const cents: number[] = [];
    for (let k = 0; k < 8; k++)
      cents.push(pitchCents(sample, 48, sample.loopStart! + k * 0.05, 2048));
    expect(Math.max(...cents) - Math.min(...cents)).toBeLessThan(4);
  });

  it("renders the same samples for a seed, also in the worker", () => {
    expectDeterministic(lowString);
  });

  it("renders its top note at the lowest sample rate", () => {
    expectTopNoteRenders(lowString);
  });
});
