import { describe, expect, it } from "vitest";
import {
  allFinite,
  midiToHz,
  rms,
  spectralCentroid,
  toneMagnitude,
} from "./analysis.testing.js";
import {
  ANVIL_ROOT,
  WOODBLOCK_ROOT,
  renderAnvil,
  renderConcertBassDrum,
  renderBreakSnare,
  renderClockTick,
  renderClockTock,
  renderCrash,
  renderCymbal,
  renderGong,
  renderHatClosed,
  renderHatOpen,
  renderHatPedal,
  renderHeartbeat,
  renderShaker,
  renderSnare,
  renderWoodblock,
} from "./drums.js";
import { peak } from "./util.js";

const SR = 44100;

describe("percussion", () => {
  const cases: [string, (sr: number, seed: number) => Float32Array, number][] =
    [
      ["anvil", renderAnvil, 1.4],
      ["concert bass drum", renderConcertBassDrum, 1.2],
      ["break snare", renderBreakSnare, 0.25],
      ["clock tick", renderClockTick, 0.09],
      ["clock tock", renderClockTock, 0.09],
      ["crash", renderCrash, 2.16],
      ["gong", renderGong, 4.2],
      ["closed hi-hat", renderHatClosed, 0.09],
      ["open hi-hat", renderHatOpen, 0.5175],
      ["hi-hat pedal", renderHatPedal, 0.16],
      ["heartbeat", renderHeartbeat, 0.4],
      ["snare", renderSnare, 0.3],
      ["woodblock", renderWoodblock, 0.2],
    ];
  for (const [name, render, seconds] of cases) {
    it(`renders a healthy ${name} at every supported sample rate`, () => {
      for (const sr of [8000, 16000, SR, 96000]) {
        const b = render(sr, 1);
        expect(allFinite(b)).toBe(true);
        expect(peak(b)).toBeLessThanOrEqual(1);
        expect(peak(b)).toBeGreaterThan(0.3);
        expect(b.length).toBe(Math.round(seconds * sr));
        // Decays: the last 10% is far quieter than the loudest moment.
        expect(rms(b, Math.floor(b.length * 0.9))).toBeLessThan(peak(b) * 0.1);
      }
    });
    it(`renders the same ${name} for a seed and another for the next seed`, () => {
      expect(render(SR, 5)).toEqual(render(SR, 5));
      const a = render(SR, 1);
      const b = render(SR, 2);
      let diff = 0;
      for (let i = 0; i < a.length; i++) diff += Math.abs(a[i]! - b[i]!);
      expect(diff).toBeGreaterThan(1);
    });
  }

  it("gives the snare a tuned body and a bright crack, the break snare higher and shorter", () => {
    const s = renderSnare(SR, 2);
    expect(toneMagnitude(s, SR, 190, 0, 4096)).toBeGreaterThan(
      toneMagnitude(s, SR, 120, 0, 4096) * 2,
    );
    expect(spectralCentroid(s, SR)).toBeGreaterThan(1500);
    const brk = renderBreakSnare(SR, 2);
    expect(toneMagnitude(brk, SR, 235, 0, 4096)).toBeGreaterThan(
      toneMagnitude(brk, SR, 190, 0, 4096),
    );
    const tail = Math.round(0.15 * SR);
    expect(rms(brk, tail, tail + 2048)).toBeLessThan(rms(s, tail, tail + 2048));
  });

  it("keeps the hats in the sizzle, the closed one short and the open one ringing", () => {
    const closed = renderHatClosed(SR, 1);
    const open = renderHatOpen(SR, 1);
    expect(spectralCentroid(closed, SR)).toBeGreaterThan(5000);
    expect(spectralCentroid(open, SR)).toBeGreaterThan(5000);
    expect(closed.length).toBeLessThan(open.length / 4);
    expect(spectralCentroid(closed, SR)).toBeGreaterThan(
      spectralCentroid(renderShaker(SR, 1), SR),
    );
    const pedal = renderHatPedal(SR, 3);
    expect(rms(pedal, Math.round(0.1 * SR))).toBeLessThan(
      rms(pedal, 0, 2000) * 0.1,
    );
  });

  it("gives the crash more body than the cymbal wash", () => {
    expect(spectralCentroid(renderCrash(SR, 1), SR)).toBeLessThan(
      spectralCentroid(renderCymbal(SR, 1), SR),
    );
  });

  it("tunes the woodblock to its root and keeps it dry", () => {
    const w = renderWoodblock(SR, 2);
    const f = midiToHz(WOODBLOCK_ROOT);
    expect(toneMagnitude(w, SR, f, 0, 2048)).toBeGreaterThan(
      toneMagnitude(w, SR, f * 1.25, 0, 2048) * 3,
    );
    expect(rms(w, Math.round(0.15 * SR))).toBeLessThan(rms(w, 0, 1000) * 0.05);
  });

  it("tunes the anvil to its root and lets it ring", () => {
    const a = renderAnvil(SR, 1);
    const f = midiToHz(ANVIL_ROOT);
    const start = Math.round(0.3 * SR);
    const at = (hz: number): number => toneMagnitude(a, SR, hz, start, 8192);
    expect(at(f)).toBeGreaterThan(at(f * 1.06) * 5);
    expect(at(f)).toBeGreaterThan(at(f / 1.06) * 5);
    const half = Math.round(0.5 * SR);
    expect(rms(a, half, half + 4410)).toBeGreaterThan(rms(a, 0, 4410) * 0.01);
  });

  it("blooms the gong: its upper modes grow after the strike, and it rings for seconds", () => {
    const g = renderGong(SR, 3);
    const early = spectralCentroid(g, SR, 0, 2048);
    const bloom = Math.round(0.35 * SR);
    expect(spectralCentroid(g, SR, bloom, bloom + 4096)).toBeGreaterThan(early);
    expect(rms(g, 2 * SR, 2 * SR + 4410)).toBeGreaterThan(
      rms(g, 0, 4410) * 0.05,
    );
  });

  it("keeps the heartbeat low and the concert bass drum deep", () => {
    expect(spectralCentroid(renderHeartbeat(SR, 1), SR)).toBeLessThan(300);
    expect(spectralCentroid(renderConcertBassDrum(SR, 1), SR)).toBeLessThan(
      400,
    );
  });

  it("keeps the clock dry and short, the tock lower than the tick", () => {
    const tick = renderClockTick(SR, 3);
    const tock = renderClockTock(SR, 3);
    expect(rms(tick, Math.round(0.06 * SR))).toBeLessThan(
      rms(tick, 0, 1000) * 0.1,
    );
    expect(spectralCentroid(tock, SR)).toBeLessThan(spectralCentroid(tick, SR));
  });
});
