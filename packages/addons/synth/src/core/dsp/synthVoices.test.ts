import { describe, expect, it } from "vitest";
import {
  allFinite,
  centsBetween,
  energyAbove,
  estimatePitch,
  midiToHz,
  rms,
  toneMagnitude,
} from "./analysis.testing.js";
import type { SynthRenderLoop } from "../result.js";
import {
  HOOVER_PWM_RATE,
  SAW_PAD_PWM_RATE,
  renderAcid,
  renderAcidAccent,
  renderHoover,
  renderReese,
  renderSawBass,
  renderSawPad,
  renderStab,
  renderSupersaw,
} from "./synthVoices.js";
import { peak } from "./util.js";

const SR = 44100;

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

function expectHealthy(buf: Float32Array, seconds: number): void {
  expect(allFinite(buf)).toBe(true);
  expect(peak(buf)).toBeLessThanOrEqual(1);
  expect(peak(buf)).toBeGreaterThan(0.3);
  expect(buf.length).toBe(Math.round(seconds * SR));
}

describe("subtractive voices", () => {
  const shots: {
    name: string;
    render: (f: number, sr: number, seed: number) => Float32Array;
    seconds: number;
    midis: number[];
    at: number;
    window: number;
    tolerance: number;
  }[] = [
    {
      name: "saw bass",
      render: renderSawBass,
      seconds: 1.2,
      midis: [28, 36, 45, 52],
      at: 0.25,
      window: 8192,
      tolerance: 15,
    },
    {
      name: "acid",
      render: renderAcid,
      seconds: 0.7,
      midis: [36, 43, 50, 57],
      at: 0.3,
      window: 8192,
      tolerance: 20,
    },
    {
      name: "accented acid",
      render: renderAcidAccent,
      seconds: 0.7,
      midis: [36, 43, 50, 57],
      at: 0.3,
      window: 8192,
      tolerance: 20,
    },
    {
      name: "stab",
      render: renderStab,
      seconds: 0.5,
      midis: [55, 64, 72],
      at: 0.01,
      window: 2048,
      tolerance: 20,
    },
  ];
  for (const c of shots) {
    it(`renders an in-tune, healthy ${c.name} that decays`, () => {
      for (const midi of c.midis) {
        const b = c.render(midiToHz(midi), SR, midi);
        expectHealthy(b, c.seconds);
        expect(Math.abs(pitchCents(b, midi, c.at, c.window))).toBeLessThan(
          c.tolerance,
        );
        expect(Math.abs(b[b.length - 1]!)).toBeLessThan(0.01);
      }
    });
  }

  it("snaps the saw bass filter open and closes it", () => {
    const b = renderSawBass(midiToHz(40), SR, 1);
    const late = Math.round(0.4 * SR);
    expect(energyAbove(b, SR, 800, 0, 1)).toBeGreaterThan(
      energyAbove(b, SR, 800, late, late + 8192) * 10,
    );
  });

  it("squelches the accented acid note harder, then closes", () => {
    const plain = renderAcid(midiToHz(45), SR, 3);
    const accent = renderAcidAccent(midiToHz(45), SR, 3);
    const head = Math.round(0.04 * SR);
    expect(energyAbove(accent, SR, 1500, 0, head)).toBeGreaterThan(
      energyAbove(plain, SR, 1500, 0, head) * 1.3,
    );
    const late = Math.round(0.3 * SR);
    expect(energyAbove(accent, SR, 1500, late, late + 4096)).toBeLessThan(
      energyAbove(accent, SR, 1500, 0, head) * 0.3,
    );
  });

  it("lets the stab die fast", () => {
    const s = renderStab(midiToHz(64), SR, 1);
    expect(rms(s, Math.round(0.35 * SR), Math.round(0.45 * SR))).toBeLessThan(
      rms(s, 0, Math.round(0.05 * SR)) * 0.1,
    );
  });

  const sustained: {
    name: string;
    render: (f: number, sr: number, seed: number) => SynthRenderLoop;
    midis: number[];
    tolerance: number;
    /** Seconds of the seam's cross-fade. */
    crossfade: number;
  }[] = [
    {
      name: "reese",
      render: renderReese,
      midis: [28, 33, 38, 45],
      tolerance: 20,
      crossfade: 0.08,
    },
    {
      name: "supersaw",
      render: renderSupersaw,
      midis: [60, 67, 74, 81],
      tolerance: 25,
      crossfade: 0.25,
    },
    {
      name: "saw pad",
      render: renderSawPad,
      midis: [45, 52, 60, 69],
      tolerance: 25,
      crossfade: 0.25,
    },
    {
      name: "hoover",
      render: renderHoover,
      midis: [48, 55, 62, 69],
      tolerance: 30,
      crossfade: 0.25,
    },
  ];
  for (const c of sustained) {
    it(`renders a ${c.name} with a seamless loop, in tune`, () => {
      for (const midi of c.midis) {
        const r = c.render(midiToHz(midi), SR, midi);
        const data = r.samples;
        expect(allFinite(data)).toBe(true);
        expect(peak(data)).toBeLessThanOrEqual(1);
        expect(r.loopStart).toBeGreaterThan(0);
        expect(r.loopEnd).toBeGreaterThan(r.loopStart);
        expect(r.loopEnd).toBeLessThanOrEqual(data.length);
        const level = rms(data, r.loopStart, r.loopEnd);
        expect(level).toBeGreaterThan(0.08);
        // No hole or bump where the loop's end is cross-faded into its start.
        const fade = Math.round(c.crossfade * SR);
        const seam = rms(data, r.loopEnd - fade, r.loopEnd);
        const rest = rms(data, r.loopStart, r.loopEnd - fade);
        expect(seam / rest).toBeGreaterThan(0.8);
        expect(seam / rest).toBeLessThan(1.25);
        expect(
          Math.abs(pitchCents(data, midi, r.loopStart / SR + 0.05, 8192)),
        ).toBeLessThan(c.tolerance);
      }
    });
  }

  it("closes the reese loop on whole cycles of its sub, so the sub holds its level at the seam", () => {
    for (const midi of [33, 38, 45, 52]) {
      const f = midiToHz(midi);
      const r = renderReese(f, SR, midi);
      // The sub sounds an octave down: a whole number of its cycles is an
      // even number of periods of the note.
      const periods = ((r.loopEnd - r.loopStart) * f) / SR;
      expect(Math.abs(periods - 2 * Math.round(periods / 2))).toBeLessThan(
        0.02,
      );
      const fade = Math.round(0.08 * SR);
      const sub = (start: number): number =>
        toneMagnitude(r.samples, SR, f / 2, start, fade);
      const neighbours = Math.sqrt(
        sub(r.loopEnd - 2 * fade) * sub(r.loopStart),
      );
      const db = 20 * Math.log10(sub(r.loopEnd - fade) / neighbours);
      expect(Math.abs(db)).toBeLessThan(0.5);
    }
  });

  it("closes the pulse-width sweep inside the loop of the pad and the hoover", () => {
    for (const [render, rate] of [
      [renderSawPad, SAW_PAD_PWM_RATE],
      [renderHoover, HOOVER_PWM_RATE],
    ] as const) {
      const r = render(midiToHz(57), SR, 1);
      const cycles = (rate * (r.loopEnd - r.loopStart)) / SR;
      expect(Math.abs(cycles - Math.round(cycles))).toBeLessThan(1e-3);
    }
  });

  it("phases the reese: its level beats slowly across the loop", () => {
    const r = renderReese(midiToHz(33), SR, 1);
    const win = Math.round(0.05 * SR);
    const levels: number[] = [];
    for (let s = r.loopStart; s + win < r.loopEnd; s += win)
      levels.push(rms(r.samples, s, s + win));
    expect(Math.max(...levels) / Math.min(...levels)).toBeGreaterThan(1.15);
  });

  it("dives the hoover into its note from above", () => {
    const r = renderHoover(midiToHz(57), SR, 2);
    expect(pitchCents(r.samples, 57, 0.004, 1024)).toBeGreaterThan(150);
    expect(Math.abs(pitchCents(r.samples, 57, 0.6, 8192))).toBeLessThan(30);
  });

  it("keeps the pad dark and soft-edged", () => {
    const pad = renderSawPad(midiToHz(57), SR, 1);
    const lead = renderSupersaw(midiToHz(57), SR, 1);
    const ls = pad.loopStart;
    expect(energyAbove(pad.samples, SR, 2000, ls, ls + 8192)).toBeLessThan(
      energyAbove(
        lead.samples,
        SR,
        2000,
        lead.loopStart,
        lead.loopStart + 8192,
      ) * 0.5,
    );
    expect(rms(pad.samples, 0, Math.round(0.05 * SR))).toBeLessThan(
      rms(pad.samples, ls, pad.loopEnd) * 0.3,
    );
  });

  it("stays finite and in range at the highest pitch every sample rate allows", () => {
    const voices = [
      renderSawBass,
      renderAcid,
      renderAcidAccent,
      renderStab,
      (f: number, sr: number, seed: number) => renderReese(f, sr, seed).samples,
      (f: number, sr: number, seed: number) =>
        renderSupersaw(f, sr, seed).samples,
      (f: number, sr: number, seed: number) =>
        renderSawPad(f, sr, seed).samples,
      (f: number, sr: number, seed: number) =>
        renderHoover(f, sr, seed).samples,
    ];
    for (const sr of [8000, 16000]) {
      for (const render of voices) {
        const b = render(Math.min(4000, sr / 4), sr, 1);
        expect(allFinite(b)).toBe(true);
        expect(peak(b)).toBeLessThanOrEqual(1);
      }
    }
  });

  it("is deterministic for a seed", () => {
    expect(renderStab(440, SR, 5)).toEqual(renderStab(440, SR, 5));
    expect(renderAcidAccent(110, SR, 5)).toEqual(renderAcidAccent(110, SR, 5));
    expect(renderSupersaw(440, SR, 5).samples).toEqual(
      renderSupersaw(440, SR, 5).samples,
    );
  });
});
