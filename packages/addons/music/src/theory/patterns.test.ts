import { describe, expect, it } from "vitest";
import {
  chordToneNote,
  parseChordTones,
  parseHits,
  parseRhythm,
} from "./patterns.js";
import { SCALES } from "./scales.js";

describe("parseHits", () => {
  it("reads hits with velocities and beats", () => {
    expect(parseHits("X.-.x")).toEqual([
      { step: 0, beat: 0, velocity: 0.95 },
      { step: 2, beat: 0.5, velocity: 0.35 },
      { step: 4, beat: 1, velocity: 0.65 },
    ]);
  });

  it("uses the step length it is given", () => {
    expect(parseHits("x.x", { stepBeats: 0.5 }).map((h) => h.beat)).toEqual([
      0, 1,
    ]);
  });

  it("rejects unknown characters and a bad step length", () => {
    expect(() => parseHits("x.o.")).toThrow(
      /parseHits: unexpected "o" at 2 in "x\.o\."/,
    );
    expect(() => parseHits("x", { stepBeats: 0 })).toThrow(
      /parseHits\.stepBeats/,
    );
  });
});

describe("parseRhythm", () => {
  it("reads onsets and held lengths", () => {
    expect(parseRhythm("x_x.x___")).toEqual([
      { step: 0, beat: 0, steps: 2, duration: 0.5 },
      { step: 2, beat: 0.5, steps: 1, duration: 0.25 },
      { step: 4, beat: 1, steps: 4, duration: 1 },
    ]);
  });

  it("rejects a hold with no note and unknown characters", () => {
    expect(() => parseRhythm("._x")).toThrow(/"_" at 1 .* no note to hold/);
    expect(() => parseRhythm("x-x")).toThrow(/unexpected "-" at 1/);
  });
});

describe("parseChordTones", () => {
  it("reads tones, accents and lengths", () => {
    expect(parseChordTones("R.......f.....A.")).toEqual([
      { step: 0, beat: 0, tone: "R", accent: true, steps: 8, duration: 2 },
      { step: 8, beat: 2, tone: "F", accent: false, steps: 6, duration: 1.5 },
      { step: 14, beat: 3.5, tone: "A", accent: true, steps: 2, duration: 0.5 },
    ]);
  });

  it("rejects letters that are not tones", () => {
    expect(() => parseChordTones("R..x")).toThrow(/unexpected "x" at 3/);
  });
});

describe("chordToneNote", () => {
  const c = [48, 52, 55];
  const range = { low: 36, high: 52 };

  it("places chord tones in the bass range", () => {
    const at = (tone: Parameters<typeof chordToneNote>[0]) =>
      chordToneNote(tone, { chord: c, ...range });
    expect(at("R")).toBe(48);
    expect(at("T")).toBe(52);
    expect(at("F")).toBe(43); // G3 is above the range, so G2
    expect(at("O")).toBe(48); // C4 is above the range, so the root
    expect(at("L")).toBe(43);
    expect(at("S")).toBe(45);
    expect(at("N")).toBe(46);
  });

  it("accepts pitch classes for the chord", () => {
    expect(chordToneNote("T", { chord: [9, 0, 4], ...range })).toBe(48);
  });

  it("uses the scale for steps when given a tonality", () => {
    const tonality = { tonic: 60, scale: SCALES.ionian };
    expect(chordToneNote("N", { chord: c, ...range, tonality })).toBe(47);
    expect(chordToneNote("S", { chord: c, ...range, tonality })).toBe(45);
  });

  it("approaches the next root from the side it comes from", () => {
    const tonality = { tonic: 60, scale: SCALES.ionian };
    // C to F: F sits above, so the approach is the step below F.
    expect(
      chordToneNote("A", { chord: c, ...range, tonality, next: [53, 57, 60] }),
    ).toBe(52);
    // C to G: G2 sits below, so the approach is the step above it.
    expect(
      chordToneNote("A", { chord: c, ...range, tonality, next: [43, 47, 50] }),
    ).toBe(45);
    expect(chordToneNote("A", { chord: c, ...range })).toBe(48);
  });

  it("rejects an empty chord", () => {
    expect(() => chordToneNote("R", { chord: [], ...range })).toThrow(
      /chord must not be empty/,
    );
  });
});
