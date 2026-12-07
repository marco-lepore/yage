import { describe, expect, it } from "vitest";
import {
  allFinite,
  centsBetween,
  energyAbove,
  estimatePitch,
  midiToHz,
  rms,
  spectralCentroid,
} from "./analysis.testing.js";
import {
  pianoDecay,
  pianoInharmonicity,
  pianoStrings,
  renderPiano,
} from "./piano.js";
import { peak } from "./util.js";

const SR = 32000;

function expectHealthy(buf: Float32Array): void {
  expect(allFinite(buf)).toBe(true);
  expect(peak(buf)).toBeLessThanOrEqual(1);
  expect(peak(buf)).toBeGreaterThan(0.3);
}

/** How much the level wobbles between 20 ms windows, with the decay removed. Beating strings wobble. */
function ripple(buf: Float32Array, from: number, to: number): number {
  const w = Math.round(0.02 * SR);
  const levels: number[] = [];
  for (let s = Math.round(from * SR); s + w <= Math.round(to * SR); s += w)
    levels.push(rms(buf, s, s + w));
  let deviation = 0;
  for (let i = 1; i < levels.length - 1; i++) {
    const trend = (levels[i - 1]! + levels[i + 1]!) / 2;
    deviation += Math.abs(levels[i]! - trend) / (trend + 1e-9);
  }
  return deviation / Math.max(1, levels.length - 2);
}

describe("renderPiano", () => {
  it("renders healthy, in-tune notes across the keyboard", () => {
    for (const midi of [31, 43, 55, 64, 76, 88]) {
      const f = midiToHz(midi);
      const b = renderPiano({ frequency: f, seed: midi, maxDuration: 2 }, SR);
      expectHealthy(b);
      const estimate = estimatePitch(
        b,
        SR,
        f / 1.6,
        f * 1.6,
        Math.round(0.15 * SR),
        4096,
      );
      // Detuned strings and stretched partials stay within reach of the note.
      expect(Math.abs(centsBetween(estimate, f))).toBeLessThan(25);
    }
  });

  it("renders the same note for the same seed, a slightly different one for another", () => {
    const a = renderPiano({ frequency: 220, seed: 5, maxDuration: 0.5 }, SR);
    const b = renderPiano({ frequency: 220, seed: 5, maxDuration: 0.5 }, SR);
    const c = renderPiano({ frequency: 220, seed: 6, maxDuration: 0.5 }, SR);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it("rings longer in the bass than in the treble", () => {
    expect(pianoDecay(36)).toBeGreaterThan(pianoDecay(84) * 3);
    const bass = renderPiano({ frequency: midiToHz(36) }, SR);
    const treble = renderPiano({ frequency: midiToHz(84) }, SR);
    expect(bass.length).toBeGreaterThan(treble.length * 2);
    const keep = (b: Float32Array): number =>
      rms(b, SR, SR + 3200) / rms(b, 0, 3200);
    expect(keep(bass)).toBeGreaterThan(keep(treble) * 2);
  });

  it("stretches partials and adds strings up the keyboard", () => {
    expect(pianoInharmonicity(84)).toBeGreaterThan(pianoInharmonicity(40) * 4);
    expect(pianoStrings(30)).toBe(1);
    expect(pianoStrings(40)).toBe(2);
    expect(pianoStrings(60)).toBe(3);
  });

  it("beats more when detuned than in tune", () => {
    const f = midiToHz(67);
    const detuned = renderPiano(
      { frequency: f, seed: 3, detune: 18, maxDuration: 2 },
      SR,
    );
    const tuned = renderPiano(
      { frequency: f, seed: 3, detune: 0, maxDuration: 2 },
      SR,
    );
    expect(ripple(detuned, 0.2, 1.6)).toBeGreaterThan(
      ripple(tuned, 0.2, 1.6) * 1.5,
    );
  });

  it("gets brighter with brightness and a harder hammer", () => {
    const f = midiToHz(60);
    const dark = renderPiano(
      { frequency: f, seed: 2, brightness: 0, maxDuration: 1 },
      SR,
    );
    const bright = renderPiano(
      { frequency: f, seed: 2, brightness: 1, maxDuration: 1 },
      SR,
    );
    expect(spectralCentroid(bright, SR, 0, 8192)).toBeGreaterThan(
      spectralCentroid(dark, SR, 0, 8192) * 1.25,
    );
    const soft = renderPiano(
      { frequency: f, seed: 2, hardness: 0, maxDuration: 1 },
      SR,
    );
    const hard = renderPiano(
      { frequency: f, seed: 2, hardness: 1, maxDuration: 1 },
      SR,
    );
    const attack = Math.round(0.08 * SR);
    expect(energyAbove(hard, SR, 2500, 0, attack)).toBeGreaterThan(
      energyAbove(soft, SR, 2500, 0, attack) * 1.5,
    );
  });

  it("silences the strings soon after the damper lands", () => {
    const f = midiToHz(55);
    const open = renderPiano({ frequency: f, seed: 4, maxDuration: 1.5 }, SR);
    const damped = renderPiano(
      { frequency: f, seed: 4, damper: 0.4, maxDuration: 1.5 },
      SR,
    );
    expect(allFinite(damped)).toBe(true);
    const late = (b: Float32Array): number =>
      rms(b, Math.round(0.8 * SR), Math.min(b.length, Math.round(0.95 * SR)));
    expect(late(damped)).toBeLessThan(late(open) * 0.05);
    expect(damped.length).toBeLessThanOrEqual(Math.round(1.0 * SR) + 1);
  });

  it("respects maxDuration", () => {
    expect(
      renderPiano({ frequency: midiToHz(30), maxDuration: 0.7 }, SR).length,
    ).toBe(Math.round(0.7 * SR));
  });

  it("renders at a low sample rate without NaN", () => {
    expectHealthy(renderPiano({ frequency: 880, maxDuration: 0.5 }, 8000));
  });

  it.each([
    [{ frequency: 0 }, SR, "frequency must be a positive finite number, got 0"],
    [{ frequency: 20000 }, SR, "frequency must be below half the sample rate"],
    [{ frequency: 440, brightness: 2 }, SR, "brightness must be 0..1, got 2"],
    [
      { frequency: 440, detune: -1 },
      SR,
      "detune must be a finite number of zero or more",
    ],
    [
      { frequency: 440, maxDuration: 0 },
      SR,
      "maxDuration must be a positive finite number",
    ],
    [
      { frequency: 440 },
      Number.NaN,
      "sampleRate must be a positive finite number",
    ],
  ])("rejects %o at %d Hz", (options, rate, message) => {
    expect(() => renderPiano(options, rate)).toThrow(`renderPiano: ${message}`);
  });
});

describe("renderPiano band limits (review round)", () => {
  it("throws when every partial is above the band", () => {
    expect(() => renderPiano({ frequency: 19000 }, 44100)).toThrow(
      "renderPiano: frequency 19000 leaves no partial below the 12000 Hz band limit",
    );
  });

  it("rejects a frequency below 20 Hz", () => {
    expect(() => renderPiano({ frequency: 5 }, 44100)).toThrow(
      "renderPiano: frequency must be at least 20 Hz, got 5",
    );
  });
});

describe("renderPiano duration (review round 2)", () => {
  it("honours a maxDuration below 50 ms", () => {
    const out = renderPiano({ frequency: 440, maxDuration: 0.02 }, 44100);
    expect(out.length).toBe(882);
    expect(allFinite(out)).toBe(true);
  });
});
