import { describe, expect, it } from "vitest";
import {
  instrumentHealth,
  pitchCents,
  SR,
  renderNote,
} from "./health.testing.js";
import { mutedTrumpet } from "./mutedTrumpet.js";
import { energyAbove, spectralCentroid } from "../core/dsp/analysis.testing.js";

const {
  expectDeterministic,
  expectHealthy,
  expectSoftAttack,
  expectSustainLoop,
  expectTopNoteRenders,
} = instrumentHealth(expect);

describe("mutedTrumpet", () => {
  it("renders an in-tune sustain loop across its range", () => {
    for (const midi of [57, 67, 79]) {
      const sample = renderNote(mutedTrumpet, midi);
      expectHealthy(sample, 1.5, 2.1);
      expectSustainLoop(sample, midi, 25);
      expect(sample.rootNote).toBeCloseTo(midi, 3);
    }
  });

  it("starts softly and holds the loop", () => {
    expectSoftAttack(renderNote(mutedTrumpet, 65));
  });

  it("sounds muted: little body, a nasal peak and a scoop up into pitch", () => {
    const sample = renderNote(mutedTrumpet, 65, 2);
    const sustain = sample.samples.subarray(
      Math.round(sample.loopStart! * SR),
      Math.round(sample.loopEnd! * SR),
    );
    // F4 is 349 Hz: the mute leaves most of the energy above 600 Hz.
    expect(energyAbove(sustain, SR, 600)).toBeGreaterThan(0.75);
    expect(spectralCentroid(sustain, SR)).toBeGreaterThan(1200);
    expect(pitchCents(sample, 65, 0.01, 2048)).toBeLessThan(-6);
  });

  it("renders the same samples for a seed, also in the worker", () => {
    expectDeterministic(mutedTrumpet);
  });

  it("renders its top note at the lowest sample rate", () => {
    expectTopNoteRenders(mutedTrumpet);
  });
});
