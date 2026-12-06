import { describe, expect, it } from "vitest";
import {
  cueLadderIndex,
  cueStart,
  cueVoicesToSteal,
  pickCueVariant,
  resolveCuePitch,
} from "./cues.js";

describe("cue ladders", () => {
  it("clamps below and above the ladder, or cycles the top rungs", () => {
    expect(cueLadderIndex(-3, 8)).toBe(0);
    expect(cueLadderIndex(0, 8, 4)).toBe(0);
    expect(cueLadderIndex(7, 8, 4)).toBe(7);
    expect(cueLadderIndex(8, 8, 4)).toBe(4);
    expect(cueLadderIndex(11, 8, 4)).toBe(7);
    expect(cueLadderIndex(12, 8, 4)).toBe(4);
    expect(cueLadderIndex(99, 8)).toBe(7);
  });

  it("adds the rung's semitones and gain, counting from the base", () => {
    const ladder = {
      semitones: [0, 2, 4, 7],
      base: 1,
      gains: [0.8, 0.9, 1],
    };
    expect(resolveCuePitch(ladder, 1, 0, 0, 0, 0)).toEqual({
      semitones: 0,
      gain: 0.8,
    });
    expect(resolveCuePitch(ladder, 3, 0, 0, 0, 0)).toEqual({
      semitones: 4,
      gain: 1,
    });
    expect(resolveCuePitch(ladder, 9, 0, 0, 0, 0)).toEqual({
      semitones: 7,
      gain: 1,
    });
    // No step means the first rung.
    expect(resolveCuePitch(ladder, undefined, 0, 0, 0, 0).semitones).toBe(0);
  });

  it("cycles the top of a ladder with wrap", () => {
    const ladder = { semitones: [0, 2, 5, 7, 9, 12, 14, 17], wrap: 4 };
    expect(
      [7, 8, 9, 12].map(
        (s) => resolveCuePitch(ladder, s, 0, 0, 0, 0).semitones,
      ),
    ).toEqual([17, 9, 12, 9]);
  });

  it("adds the caller's pitch, the key shift and the jitter, within two octaves", () => {
    expect(resolveCuePitch(undefined, undefined, -3, 0, 0.5, 1).semitones).toBe(
      -2.5,
    );
    expect(resolveCuePitch(undefined, undefined, 0, 3, 0, 0).semitones).toBe(3);
    expect(resolveCuePitch({ semitones: [12] }, 0, 20, 0, 0, 0).semitones).toBe(
      24,
    );
    expect(resolveCuePitch(undefined, undefined, -24, -5, 0, 0).semitones).toBe(
      -24,
    );
  });
});

describe("cue timing", () => {
  it("starts at once with no previous play or once the interval has passed", () => {
    expect(cueStart(1, undefined, 0.05, 0.1)).toBe(1);
    expect(cueStart(1, 0.8, 0, 0.1)).toBe(1);
  });

  it("drops a play sooner than the minimum interval", () => {
    expect(cueStart(1, 0.95, 0, 0.1)).toBeNull();
    expect(cueStart(1, 0.9, 0, 0.1)).toBe(1);
  });

  it("staggers plays that arrive together, but never far into the future", () => {
    expect(cueStart(1, 1, 0.05, 0)).toBeCloseTo(1.05, 9);
    expect(cueStart(1, 0.98, 0.05, 0)).toBeCloseTo(1.03, 9);
    expect(cueStart(1, 0.9, 0.05, 0)).toBe(1);
    // A start booked ahead: the next one queues behind it until 0.25 s out.
    expect(cueStart(1, 1.2, 0.05, 0)).toBeCloseTo(1.25, 9);
    expect(cueStart(1, 1.21, 0.05, 0)).toBeNull();
  });

  it("applies the interval to a staggered start", () => {
    expect(cueStart(1, 1, 0.05, 0.1)).toBeNull();
    expect(cueStart(1, 1, 0.1, 0.1)).toBeCloseTo(1.1, 9);
  });
});

describe("voice stealing and variants", () => {
  it("steals just enough of the oldest voices to fit the new one", () => {
    expect(cueVoicesToSteal(0, 2)).toBe(0);
    expect(cueVoicesToSteal(1, 2)).toBe(0);
    expect(cueVoicesToSteal(2, 2)).toBe(1);
    expect(cueVoicesToSteal(5, 2)).toBe(4);
  });

  it("never repeats the previous variant and reaches every other one", () => {
    expect(pickCueVariant(1, 0, 0.7)).toBe(0);
    expect(pickCueVariant(4, undefined, 0.99)).toBe(3);
    const picks = new Set<number>();
    for (let r = 0; r < 1; r += 0.01) {
      const v = pickCueVariant(4, 2, r);
      expect(v).not.toBe(2);
      picks.add(v);
    }
    expect([...picks].sort()).toEqual([0, 1, 3]);
  });
});
