import { describe, expect, it } from "vitest";
import {
  allFinite,
  centsBetween,
  energyAbove,
  estimatePitch,
  midiToHz,
  rms,
} from "./analysis.testing.js";
import { biquad } from "./filters.js";
import { renderSynth, type SynthSubtractiveOptions } from "./subtractive.js";
import { fadeOut, limit, normalize, peak, samples } from "./util.js";

const SR = 44100;

/** Finish a voice as an instrument would. */
function finish(out: Float32Array, highpass: number): Float32Array {
  biquad(out, "highpass", highpass, 0.7, SR);
  fadeOut(out, samples(0.04, SR));
  return limit(normalize(out, 0.9));
}

const sawBass = (frequency: number, seed: number): SynthSubtractiveOptions => ({
  frequency,
  duration: 1.2,
  oscillators: [
    { wave: "sawtooth" },
    { wave: "sawtooth", cents: 9, gain: 0.8 },
  ],
  sub: 0.7,
  cutoff: 140,
  keyTrack: 0.5,
  envelopeOctaves: 3.4,
  filterEnvelope: { attack: 0.002, decay: 0.09, sustain: 0.12 },
  q: 2.4,
  amplitudeEnvelope: { attack: 0.003, decay: 0.5, sustain: 0.7 },
  drive: 2.2,
  seed,
});

const acid = (
  frequency: number,
  seed: number,
  accent: boolean,
): SynthSubtractiveOptions => ({
  frequency,
  duration: 0.7,
  oscillators: [{ wave: "sawtooth" }],
  cutoff: 210,
  keyTrack: 0.35,
  envelopeOctaves: accent ? 4.4 : 3.3,
  filterEnvelope: {
    attack: 0.001,
    decay: accent ? 0.075 : 0.14,
    sustain: 0.04,
  },
  q: accent ? 9 : 6,
  amplitudeEnvelope: { attack: 0.002, decay: 0.28, sustain: 0.55 },
  drive: accent ? 2.2 : 1.6,
  seed,
});

const stab = (frequency: number, seed: number): SynthSubtractiveOptions => ({
  frequency,
  duration: 0.5,
  oscillators: [
    { wave: "sawtooth", unison: 3, spread: 14 },
    { wave: "square", semitones: -12, gain: 0.35 },
  ],
  cutoff: 500,
  keyTrack: 0.6,
  envelopeOctaves: 3.5,
  filterEnvelope: { attack: 0.001, decay: 0.07, sustain: 0.1 },
  q: 1.8,
  amplitudeEnvelope: { attack: 0.002, decay: 0.11, sustain: 0 },
  drive: 1.3,
  seed,
});

const hoover = (frequency: number, seed: number): SynthSubtractiveOptions => ({
  frequency,
  duration: 1,
  oscillators: [
    { wave: "sawtooth", unison: 3, spread: 24 },
    {
      wave: "pulse",
      gain: 0.8,
      width: 0.5,
      widthModulation: { rate: 0.8, depth: 0.3 },
    },
    { wave: "sawtooth", semitones: -12, gain: 0.55, cents: -6 },
  ],
  pitchEnvelope: { semitones: 7, time: 0.05 },
  cutoff: 1900,
  keyTrack: 0.5,
  envelopeOctaves: 0.8,
  filterEnvelope: { attack: 0.004, decay: 0.15, sustain: 0.2 },
  q: 1.3,
  amplitudeEnvelope: { attack: 0.006, decay: 0.3, sustain: 0.85 },
  drive: 1.4,
  seed,
});

function expectHealthy(buf: Float32Array, seconds: number): void {
  expect(allFinite(buf)).toBe(true);
  expect(peak(buf)).toBeLessThanOrEqual(1);
  expect(peak(buf)).toBeGreaterThan(0.3);
  expect(buf.length).toBe(Math.round(seconds * SR));
}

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

describe("renderSynth", () => {
  it("renders an in-tune saw bass whose filter snaps open and closes", () => {
    for (const midi of [28, 36, 45, 52]) {
      const b = finish(renderSynth(sawBass(midiToHz(midi), midi), SR), 30);
      expectHealthy(b, 1.2);
      expect(Math.abs(pitchCents(b, midi, 0.25, 8192))).toBeLessThan(15);
    }
    const b = finish(renderSynth(sawBass(midiToHz(40), 1), SR), 30);
    const late = Math.round(0.4 * SR);
    expect(energyAbove(b, SR, 800, 0, 1)).toBeGreaterThan(
      energyAbove(b, SR, 800, late, late + 8192) * 10,
    );
  });

  it("renders an in-tune acid note whose accent opens the filter further", () => {
    for (const midi of [36, 43, 50, 57]) {
      const a = finish(renderSynth(acid(midiToHz(midi), midi, false), SR), 45);
      expectHealthy(a, 0.7);
      expect(Math.abs(pitchCents(a, midi, 0.3, 8192))).toBeLessThan(20);
    }
    const plain = finish(renderSynth(acid(midiToHz(45), 3, false), SR), 45);
    const accent = finish(renderSynth(acid(midiToHz(45), 3, true), SR), 45);
    const head = Math.round(0.04 * SR);
    expect(energyAbove(accent, SR, 1500, 0, head)).toBeGreaterThan(
      energyAbove(plain, SR, 1500, 0, head) * 1.3,
    );
    const late = Math.round(0.3 * SR);
    expect(energyAbove(accent, SR, 1500, late, late + 4096)).toBeLessThan(
      energyAbove(accent, SR, 1500, 0, head) * 0.3,
    );
  });

  it("renders a short, in-tune stab that dies fast", () => {
    for (const midi of [55, 64, 72]) {
      const s = finish(renderSynth(stab(midiToHz(midi), midi), SR), 120);
      expectHealthy(s, 0.5);
      expect(Math.abs(pitchCents(s, midi, 0.01, 2048))).toBeLessThan(20);
      expect(rms(s, Math.round(0.35 * SR), Math.round(0.45 * SR))).toBeLessThan(
        rms(s, 0, Math.round(0.05 * SR)) * 0.1,
      );
    }
  });

  it("dives into its note from above with a pitch envelope", () => {
    const r = finish(renderSynth(hoover(midiToHz(57), 2), SR), 80);
    expect(allFinite(r)).toBe(true);
    expect(pitchCents(r, 57, 0.004, 1024)).toBeGreaterThan(150);
    expect(Math.abs(pitchCents(r, 57, 0.6, 8192))).toBeLessThan(30);
  });

  it("phases two saws a fixed number of hertz apart", () => {
    const r = renderSynth(
      {
        frequency: midiToHz(33),
        duration: 3,
        oscillators: [
          { wave: "sawtooth", hz: -0.625 },
          { wave: "sawtooth", hz: 0.625 },
        ],
        cutoff: 420,
        envelopeOctaves: 1,
        filterEnvelope: { attack: 0.005, decay: 0.05, sustain: 0 },
        q: 1.6,
        amplitudeEnvelope: { attack: 0.006, decay: 0.05, sustain: 1 },
      },
      SR,
    );
    const window = Math.round(0.05 * SR);
    const levels: number[] = [];
    for (let s = Math.round(0.4 * SR); s + window < r.length; s += window)
      levels.push(rms(r, s, s + window));
    expect(Math.max(...levels) / Math.min(...levels)).toBeGreaterThan(1.15);
  });

  it("renders the same samples for the same seed", () => {
    expect(renderSynth(stab(440, 5), SR)).toEqual(
      renderSynth(stab(440, 5), SR),
    );
    expect(renderSynth(acid(110, 5, true), SR)).toEqual(
      renderSynth(acid(110, 5, true), SR),
    );
  });

  it.each([
    [{ frequency: 0 }, "frequency must be a positive finite number, got 0"],
    [{ q: Number.NaN }, "q must be a positive finite number, got NaN"],
    [
      { oscillators: [{ wave: "sawtooth", unison: 0 }] },
      "oscillators[0].unison must be an integer from 1 to 16, got 0",
    ],
    [
      { filterEnvelope: { attack: 0, decay: 0.1, sustain: 2 } },
      "filterEnvelope.sustain must be 0..1, got 2",
    ],
    [
      { envelopeOctaves: Infinity },
      "envelopeOctaves must be a finite number, got Infinity",
    ],
  ] as const)("rejects %o", (change, message) => {
    expect(() =>
      renderSynth(
        { ...stab(440, 1), ...change } as SynthSubtractiveOptions,
        SR,
      ),
    ).toThrow(`renderSynth: ${message}`);
  });
});

describe("renderSynth band limits (review round)", () => {
  const near = (semitones: number): SynthSubtractiveOptions => ({
    frequency: 15000,
    duration: 0.3,
    oscillators: [
      { wave: "sawtooth", gain: 0.5 },
      { wave: "pulse", gain: 0.3, semitones: -24 },
    ],
    pitchEnvelope: { semitones, time: 0.1 },
    cutoff: 19000,
    envelopeOctaves: 0,
    filterEnvelope: { attack: 0, decay: 0.1, sustain: 1 },
    q: 0.7,
    amplitudeEnvelope: { attack: 0, decay: 1, sustain: 1 },
  });

  it("drops a voice that a pitch envelope would bend past the band, keeping the peak in range", () => {
    const out = renderSynth(near(24), SR);
    expect(allFinite(out)).toBe(true);
    expect(peak(out)).toBeLessThanOrEqual(1);
    // The octave-down pulse stays in the band and still sounds.
    expect(rms(out)).toBeGreaterThan(0.01);
  });

  it("bounds the pitch envelope and the duration", () => {
    expect(() => renderSynth(near(60), SR)).toThrow(
      "renderSynth: pitchEnvelope.semitones must be -48..48, got 60",
    );
    expect(() => renderSynth({ ...near(0), duration: 61 }, SR)).toThrow(
      "renderSynth: duration must be at most 60 seconds, got 61",
    );
  });
});
