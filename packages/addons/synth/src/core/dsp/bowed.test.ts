import { describe, expect, it } from "vitest";
import {
  allFinite,
  centsBetween,
  estimatePitch,
  midiToHz,
  rms,
} from "./analysis.testing.js";
import { renderBowed, type SynthBowedOptions } from "./bowed.js";
import { peak } from "./util.js";

const SR = 44100;

/** A dark low string without vibrato, as an instrument would configure it. */
const lowString = (frequency: number, seed: number): SynthBowedOptions => ({
  frequency,
  seed,
  attack: 0.012,
  vibratoCents: 0,
  vibratoDelay: 1,
  bowNoise: 0.07,
  formants: [
    { frequency: 200, q: 2, gain: 1 },
    { frequency: 420, q: 2.5, gain: 0.7 },
    { frequency: 1500, q: 1.5, gain: 0.35 },
  ],
  dry: 0.2,
  dryCutoff: 2400,
  loopStart: 0.3,
  loopEnd: 0.95,
});

function pitchCents(
  buf: Float32Array,
  midi: number,
  startSec: number,
  window = 4096,
): number {
  const f = midiToHz(midi);
  return centsBetween(
    estimatePitch(buf, SR, f / 1.6, f * 1.6, Math.round(startSec * SR), window),
    f,
  );
}

describe("renderBowed", () => {
  const cases = [
    {
      name: "the default fiddle",
      options: (f: number, seed: number) => ({ frequency: f, seed }),
      midis: [57, 67, 77],
    },
    { name: "a low string", options: lowString, midis: [36, 48] },
  ];
  for (const c of cases) {
    it(`renders ${c.name} with a valid loop, in tune`, () => {
      for (const midi of c.midis) {
        const r = renderBowed(c.options(midiToHz(midi), midi), SR);
        expect(allFinite(r.samples)).toBe(true);
        expect(peak(r.samples)).toBeLessThanOrEqual(1);
        expect(r.loopStart).toBeGreaterThan(0);
        expect(r.loopEnd).toBeGreaterThan(r.loopStart);
        expect(r.loopEnd).toBeLessThanOrEqual(r.samples.length);
        // The loop holds a steady tone, not silence.
        const level = rms(r.samples, r.loopStart, r.loopEnd);
        expect(level).toBeGreaterThan(0.08);
        // The jump from the loop's end back to its start is a small step.
        const jump = Math.abs(
          r.samples[r.loopEnd - 1]! - r.samples[r.loopStart]!,
        );
        const typicalStep = (level * 2 * Math.PI * (midiToHz(midi) * 3)) / SR;
        expect(jump).toBeLessThan(Math.max(0.12, typicalStep * 4));
        expect(
          Math.abs(pitchCents(r.samples, midi, r.loopStart / SR + 0.05)),
        ).toBeLessThan(25);
      }
    });
  }

  it("slides up into the note from below", () => {
    const r = renderBowed(
      { frequency: midiToHz(69), seed: 4, scoopCents: -45, scoopTime: 0.05 },
      SR,
    );
    expect(pitchCents(r.samples, 69, 0.005, 1024)).toBeLessThan(-8);
  });

  it("renders the same samples for the same seed", () => {
    const a = renderBowed({ frequency: 330, seed: 9 }, 16000);
    expect(renderBowed({ frequency: 330, seed: 9 }, 16000)).toEqual(a);
    expect(
      renderBowed({ frequency: 330, seed: 10 }, 16000).samples,
    ).not.toEqual(a.samples);
  });

  it("rejects bad options naming them", () => {
    expect(() => renderBowed({ frequency: Number.NaN }, SR)).toThrow(
      "renderBowed: frequency must be a positive finite number, got NaN",
    );
    expect(() =>
      renderBowed({ frequency: 440, loopStart: 1, loopEnd: 0.5 }, SR),
    ).toThrow("renderBowed: loopEnd must be after loopStart (1), got 0.5");
    expect(() =>
      renderBowed(
        { frequency: 440, formants: [{ frequency: 0, q: 1, gain: 1 }] },
        SR,
      ),
    ).toThrow(
      "renderBowed: formants[0].frequency must be a positive finite number, got 0",
    );
  });
});

describe("renderBowed limits (review round)", () => {
  it("caps the loop end and keeps the bent pitch in the band", () => {
    expect(() => renderBowed({ frequency: 440, loopEnd: 61 }, SR)).toThrow(
      "renderBowed: loopEnd must be at most 60 seconds, got 61",
    );
    expect(() => renderBowed({ frequency: 440, scoopCents: 5000 }, SR)).toThrow(
      "renderBowed: scoopCents must be -1200..1200, got 5000",
    );
    expect(() =>
      renderBowed({ frequency: 15000, scoopCents: 600, vibratoCents: 0 }, SR),
    ).toThrow(
      "renderBowed: the highest pitch with the scoop and vibrato, 20198.60 Hz, must be below 0.45 × sampleRate",
    );
  });
});
