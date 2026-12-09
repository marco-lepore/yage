import { describe, expect, it } from "vitest";
import {
  allFinite,
  centsBetween,
  energyAbove,
  estimatePitch,
  midiToHz,
  rms,
  spectralCentroid,
  toneMagnitude,
} from "./analysis.testing.js";
import { renderKick } from "./drums.js";
import {
  SYNTH_TOM_ROOT,
  renderDownlifter,
  renderPunchKick,
  renderRiser,
  renderScratch,
  renderSynthTom,
} from "./electro.js";
import { crackle } from "./noise.js";
import { peak } from "./util.js";

const SR = 44100;

describe("electronic kit", () => {
  const cases: [
    string,
    (sr: number, seed: number) => Float32Array,
    number,
    number,
  ][] = [
    ["punch kick", renderPunchKick, 0.45, 0.45],
    ["synth tom", renderSynthTom, 0.5, 0.5],
    ["scratch", renderScratch, 0.4, 0.5],
    ["riser", renderRiser, 2, 2],
    ["downlifter", renderDownlifter, 1.5, 1.5],
  ];
  for (const [name, render, min, max] of cases) {
    it(`renders a healthy ${name} at every supported sample rate`, () => {
      for (const sr of [8000, 16000, SR, 96000]) {
        const b = render(sr, 1);
        expect(allFinite(b)).toBe(true);
        expect(peak(b)).toBeLessThanOrEqual(1);
        expect(peak(b)).toBeGreaterThan(0.3);
        expect(b.length).toBeGreaterThanOrEqual(Math.round(min * sr) - 1);
        expect(b.length).toBeLessThanOrEqual(Math.round(max * sr) + 1);
        // Ends quiet: the last sample has faded.
        expect(Math.abs(b[b.length - 1]!)).toBeLessThan(0.01);
      }
    });
    it(`renders the same ${name} for a seed and another for the next seed`, () => {
      expect(render(SR, 5)).toEqual(render(SR, 5));
      const a = render(SR, 1);
      const b = render(SR, 2);
      let diff = 0;
      for (let i = 0; i < Math.min(a.length, b.length); i++)
        diff += Math.abs(a[i]! - b[i]!);
      expect(diff).toBeGreaterThan(1);
    });
  }

  it("punches harder than the felt kick: a brighter attack over the same low body", () => {
    const punch = renderPunchKick(SR, 1);
    const felt = renderKick(SR, 1);
    expect(energyAbove(punch, SR, 150, 0, 1)).toBeGreaterThan(
      energyAbove(felt, SR, 150, 0, 1) * 5,
    );
    const body = Math.round(0.08 * SR);
    expect(toneMagnitude(punch, SR, 55, body, 4096)).toBeGreaterThan(
      toneMagnitude(punch, SR, 200, body, 4096) * 3,
    );
    // The punch decays: the last 10% is far below the peak.
    expect(rms(punch, Math.floor(punch.length * 0.9))).toBeLessThan(
      peak(punch) * 0.05,
    );
  });

  it("tunes the synth tom to its root and drops into it", () => {
    const t = renderSynthTom(SR, 1);
    const f = midiToHz(SYNTH_TOM_ROOT);
    const settled = Math.round(0.12 * SR);
    expect(toneMagnitude(t, SR, f, settled, 8192)).toBeGreaterThan(
      toneMagnitude(t, SR, f * 1.5, settled, 8192) * 4,
    );
    expect(spectralCentroid(t, SR, 0, 2048)).toBeGreaterThan(
      spectralCentroid(t, SR, settled, settled + 4096),
    );
  });

  it("lands the synth tom on its root while it is still loud", () => {
    const f = midiToHz(SYNTH_TOM_ROOT);
    for (const seed of [1, 2, 3]) {
      const t = renderSynthTom(SR, seed);
      for (const [at, tolerance] of [
        [0.03, 50],
        [0.06, 20],
      ] as const) {
        const start = Math.round(at * SR);
        const pitch = estimatePitch(t, SR, f / 1.6, f * 1.6, start, 2048);
        expect(Math.abs(centsBetween(pitch, f))).toBeLessThan(tolerance);
      }
    }
  });

  it("scratches in strokes: the level drops between them", () => {
    const s = renderScratch(SR, 3);
    const win = Math.round(0.004 * SR);
    const levels: number[] = [];
    for (let i = 0; i + win < s.length; i += win)
      levels.push(rms(s, i, i + win));
    const loud = Math.max(...levels);
    let dips = 0;
    let above = false;
    for (const level of levels) {
      if (level > loud * 0.5) above = true;
      else if (above && level < loud * 0.12) {
        dips++;
        above = false;
      }
    }
    expect(dips).toBeGreaterThanOrEqual(4);
  });

  it("rises into its end, and the downlifter falls away", () => {
    const r = renderRiser(SR, 1);
    const q = Math.floor(r.length / 4);
    expect(rms(r, 3 * q)).toBeGreaterThan(rms(r, 0, q) * 4);
    expect(spectralCentroid(r, SR, 3 * q)).toBeGreaterThan(
      spectralCentroid(r, SR, q, 2 * q),
    );
    const d = renderDownlifter(SR, 1);
    const dq = Math.floor(d.length / 4);
    expect(rms(d, 0, dq)).toBeGreaterThan(rms(d, 3 * dq) * 3);
    expect(spectralCentroid(d, SR, 0, dq)).toBeGreaterThan(
      spectralCentroid(d, SR, 2 * dq, 3 * dq),
    );
  });

  it("scatters crackle at the asked density", () => {
    const c = crackle(SR, 1, 30, SR);
    expect(allFinite(c)).toBe(true);
    expect(peak(c)).toBeCloseTo(0.9, 5);
    expect(crackle(SR, 1, 30, SR)).toEqual(c);
    let clicks = 0;
    for (let i = 1; i < c.length; i++)
      if (Math.abs(c[i]!) > 0.2 && Math.abs(c[i - 1]!) < 0.05) clicks++;
    expect(clicks).toBeGreaterThan(10);
    expect(clicks).toBeLessThan(60);
  });
});
