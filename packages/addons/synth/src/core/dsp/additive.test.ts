import { describe, expect, it } from "vitest";
import { renderAdditive, type SynthAdditiveOptions } from "./additive.js";
import { centsBetween, estimatePitch, midiToHz } from "./analysis.testing.js";

const SR = 44100;
const wind = (o: Partial<SynthAdditiveOptions> = {}): SynthAdditiveOptions => ({
  frequency: midiToHz(79),
  seed: 1,
  harmonics: [1, 0.1, 0.03],
  breath: true,
  ...o,
});

function pitchCents(
  samples: Float32Array,
  frequency: number,
  startSeconds: number,
): number {
  return centsBetween(
    estimatePitch(
      samples,
      SR,
      frequency / 1.6,
      frequency * 1.6,
      Math.round(startSeconds * SR),
      1024,
    ),
    frequency,
  );
}

describe("renderAdditive", () => {
  it("holds six whole vibrato cycles in its sustain loop", () => {
    const { loopStart, loopEnd } = renderAdditive(wind(), SR);
    expect(loopStart).toBe(Math.round(0.6 * SR));
    // The phase-matched end lies within one period of six 5.1 Hz cycles.
    const period = SR / midiToHz(79);
    expect(Math.abs(loopEnd - loopStart - (6 / 5.1) * SR)).toBeLessThanOrEqual(
      period + 1,
    );
  });

  it("scoops up into the note by scoopCents", () => {
    const f = midiToHz(79);
    const deep = renderAdditive(wind({ scoopCents: -50 }), SR).samples;
    const plain = renderAdditive(wind(), SR).samples;
    expect(pitchCents(deep, f, 0.005)).toBeLessThan(-15);
    expect(pitchCents(deep, f, 0.005)).toBeLessThan(
      pitchCents(plain, f, 0.005) - 10,
    );
  });

  it("deepens the vibrato with vibratoCents", () => {
    const f = midiToHz(79);
    const spread = (samples: Float32Array): number => {
      const cents: number[] = [];
      for (let k = 0; k < 8; k++)
        cents.push(pitchCents(samples, f, 0.8 + k * 0.024));
      return Math.max(...cents) - Math.min(...cents);
    };
    const deep = renderAdditive(wind({ vibratoCents: 16 }), SR).samples;
    const plain = renderAdditive(wind(), SR).samples;
    expect(spread(deep)).toBeGreaterThan(1.4 * spread(plain));
  });

  it("checks vibratoCents and scoopCents at the entry", () => {
    for (const [name, value] of [
      ["vibratoCents", Number.NaN],
      ["vibratoCents", 1201],
      ["scoopCents", -1201],
      ["scoopCents", Infinity],
    ] as const)
      expect(() => renderAdditive(wind({ [name]: value }), SR)).toThrow(
        `renderAdditive: ${name} must be -1200..1200, got ${value}`,
      );
  });

  it("throws when the vibrato would carry the fundamental to the band limit", () => {
    expect(() =>
      renderAdditive(wind({ frequency: 2000, vibratoCents: 1200 }), 8000),
    ).toThrow(/0\.45 × sampleRate/);
  });

  it("throws when the pitch wander would carry the fundamental to the band limit", () => {
    // 2000 Hz with 1017 cents of vibrato peaks at 3598.9 Hz, below 3600 Hz,
    // but the 0.9-cent wander on top takes it past. The render left the
    // fundamental out and returned breath noise alone.
    expect(() =>
      renderAdditive(
        {
          frequency: 2000,
          vibratoCents: 1017,
          breath: true,
          harmonics: [1],
          seed: 1,
        },
        8000,
      ),
    ).toThrow(
      /^renderAdditive: the fundamental's highest pitch with the vibrato, the scoop and the 0\.9-cent pitch wander must be below 0\.45 × sampleRate \(3600 Hz\), got 3600\.\d+ Hz$/,
    );
  });

  it("keeps the fundamental of every note it accepts", () => {
    // Sweep the vibrato and the scoop across the band limit at the highest
    // frequency each sample rate allows. A note either throws or sounds its
    // fundamental: its samples differ from the same note's breath alone.
    let accepted = 0;
    let refused = 0;
    for (const sampleRate of [8000, 11025, 16000]) {
      for (const [vibratoCents, scoopCents] of [
        ...Array.from({ length: 41 }, (_, k) => [1012 + k * 0.25, -3] as const),
        ...Array.from({ length: 41 }, (_, k) => [-1012 - k * 0.25, 0] as const),
        ...Array.from({ length: 41 }, (_, k) => [600, 412 + k * 0.25] as const),
        [8.6, 1008.5] as const,
        [0, 1016.6] as const,
        [0, 1016.8] as const,
      ]) {
        const note = {
          frequency: sampleRate / 4,
          vibratoCents,
          scoopCents,
          breath: true,
          seed: 1,
        };
        let samples: Float32Array;
        try {
          samples = renderAdditive(
            { ...note, harmonics: [1] },
            sampleRate,
          ).samples;
        } catch (error) {
          expect(String(error)).toMatch(/fundamental's highest pitch/);
          refused++;
          continue;
        }
        accepted++;
        const breathAlone = renderAdditive(
          { ...note, harmonics: [0] },
          sampleRate,
        ).samples;
        expect(
          samples.some((v, i) => v !== breathAlone[i]),
          `${sampleRate} Hz, vibrato ${vibratoCents}, scoop ${scoopCents}`,
        ).toBe(true);
      }
    }
    expect(accepted).toBeGreaterThan(50);
    expect(refused).toBeGreaterThan(50);
  });

  it("leaves out a harmonic the vibrato would carry past the band limit", () => {
    // 1790 Hz is below 3600 Hz at 8 kHz, but 16 cents of vibrato would take
    // it past; the render must match one without the second harmonic.
    const options = wind({ frequency: 1795, vibratoCents: 16 });
    const withSecond = renderAdditive(
      { ...options, harmonics: [1, 0.3] },
      8000,
    ).samples;
    const without = renderAdditive(
      { ...options, harmonics: [1, 0] },
      8000,
    ).samples;
    expect(withSecond).toEqual(without);
  });
});
