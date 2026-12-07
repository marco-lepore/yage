import { describe, expect, it } from "vitest";
import {
  allFinite,
  centsBetween,
  estimatePitch,
  rms,
} from "./analysis.testing.js";
import { timeStretch } from "./stretch.js";
import { sinCycles } from "./util.js";

const SR = 24000;

/** A voice-like test tone: a 160 Hz buzz with harmonics, its level moving like syllables. */
function voiceLike(seconds: number): Float32Array {
  const n = Math.round(seconds * SR);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let v = 0;
    for (let h = 1; h <= 8; h++) v += sinCycles(160 * h * t) / h;
    out[i] = 0.3 * v * (0.6 + 0.4 * sinCycles(4 * t));
  }
  return out;
}

describe("timeStretch", () => {
  it("slows a line to 0.85× speed at the same pitch and level", () => {
    const source = voiceLike(1.5);
    const slow = timeStretch(source, SR, 1 / 0.85);
    expect(allFinite(slow)).toBe(true);
    expect(slow.length).toBe(Math.round(source.length / 0.85));
    const f = estimatePitch(slow, SR, 100, 300, Math.round(0.6 * SR), 4096);
    expect(Math.abs(centsBetween(f, 160))).toBeLessThan(5);
    const a = rms(source, Math.round(0.2 * SR), Math.round(1.3 * SR));
    const b = rms(slow, Math.round(0.2 * SR), Math.round(1.5 * SR));
    expect(Math.abs(20 * Math.log10(b / a))).toBeLessThan(1.5);
  });

  it("speeds up at the same pitch", () => {
    const source = voiceLike(1);
    const fast = timeStretch(source, SR, 0.8);
    expect(fast.length).toBe(Math.round(source.length * 0.8));
    const f = estimatePitch(fast, SR, 100, 300, Math.round(0.3 * SR), 4096);
    expect(Math.abs(centsBetween(f, 160))).toBeLessThan(5);
  });

  it("returns a copy for a factor of 1 or an empty input", () => {
    const source = voiceLike(0.2);
    const same = timeStretch(source, SR, 1);
    expect(same).not.toBe(source);
    expect(same).toEqual(source);
    expect(timeStretch(new Float32Array(0), SR, 1.2).length).toBe(0);
  });

  it("renders the same samples for the same input", () => {
    const source = voiceLike(0.4);
    expect(timeStretch(source, SR, 1.3)).toEqual(timeStretch(source, SR, 1.3));
  });

  it.each([Number.NaN, -2, 0, 0.2, 5])("rejects a factor of %d", (factor) => {
    expect(() => timeStretch(voiceLike(0.1), SR, factor)).toThrow(
      `timeStretch: factor must be 0.25..4, got ${factor}`,
    );
  });
});

describe("timeStretch inputs (review round)", () => {
  it("requires a Float32Array and bounded frame and search lengths", () => {
    expect(() =>
      timeStretch([0, 1] as unknown as Float32Array, SR, 1.2),
    ).toThrow("timeStretch: input must be a Float32Array");
    expect(() => timeStretch(voiceLike(0.1), SR, 1.2, { frame: 1 })).toThrow(
      "timeStretch: frame must be 0.005..0.2 seconds, got 1",
    );
    expect(() => timeStretch(voiceLike(0.1), SR, 1.2, { search: 0.5 })).toThrow(
      "timeStretch: search must be 0..0.05 seconds, got 0.5",
    );
  });

  it("resamples an input shorter than one frame to the new length", () => {
    const short = new Float32Array(10).fill(0.5);
    const out = timeStretch(short, SR, 1.5);
    expect(out.length).toBe(15);
    expect(Math.min(...out)).toBeCloseTo(0.5, 5);
    expect(Math.max(...out)).toBeCloseTo(0.5, 5);
  });
});
