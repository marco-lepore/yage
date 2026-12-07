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
