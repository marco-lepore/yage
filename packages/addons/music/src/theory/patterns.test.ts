import { describe, expect, it } from "vitest";
import {
  bassToneNote,
  parseBassTones,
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
      /parseHits\.pattern: unexpected "o" at 2 in "x\.o\."/,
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
    expect(() => parseRhythm("._x")).toThrow(
      /parseRhythm\.pattern: "_" at 1 .* must follow a note to hold/,
    );
    expect(() => parseRhythm("x-x")).toThrow(/unexpected "-" at 1/);
  });
});

describe("parseBassTones", () => {
  it("reads tones, accents and lengths", () => {
    expect(parseBassTones("R.......f.....A.")).toEqual([
      { step: 0, beat: 0, tone: "R", accent: true, steps: 8, duration: 2 },
      { step: 8, beat: 2, tone: "F", accent: false, steps: 6, duration: 1.5 },
      { step: 14, beat: 3.5, tone: "A", accent: true, steps: 2, duration: 0.5 },
    ]);
  });

  it("rejects letters that are not tones", () => {
    expect(() => parseBassTones("R..x")).toThrow(/unexpected "x" at 3/);
  });
});

describe("bassToneNote", () => {
  const c = [48, 52, 55];
  const range = { low: 36, high: 52 };

  it("places chord tones in the bass range", () => {
    const at = (tone: Parameters<typeof bassToneNote>[0]) =>
      bassToneNote(tone, { chord: c, ...range });
    expect(at("R")).toBe(48);
    expect(at("T")).toBe(52);
    expect(at("F")).toBe(43); // G3 is above the range, so G2
    expect(at("O")).toBe(48); // C4 is above the range, so the root
    expect(at("L")).toBe(43);
    expect(at("S")).toBe(45);
    expect(at("N")).toBe(46);
  });

  it("accepts pitch classes for the chord", () => {
    expect(bassToneNote("T", { chord: [9, 0, 4], ...range })).toBe(48);
  });

  it("uses the scale for steps when given a tonality", () => {
    const tonality = { tonic: 60, scale: SCALES.ionian };
    expect(bassToneNote("N", { chord: c, ...range, tonality })).toBe(47);
    expect(bassToneNote("S", { chord: c, ...range, tonality })).toBe(45);
  });

  it("approaches the next root from the side it comes from", () => {
    const tonality = { tonic: 60, scale: SCALES.ionian };
    // C to F: F sits above, so the approach is the step below F.
    expect(
      bassToneNote("A", { chord: c, ...range, tonality, next: [53, 57, 60] }),
    ).toBe(52);
    // C to G: G2 sits below, so the approach is the step above it.
    expect(
      bassToneNote("A", { chord: c, ...range, tonality, next: [43, 47, 50] }),
    ).toBe(45);
    expect(bassToneNote("A", { chord: c, ...range })).toBe(48);
  });

  it("rejects an empty chord", () => {
    expect(() => bassToneNote("R", { chord: [], ...range })).toThrow(
      /bassToneNote\.chord: must not be empty/,
    );
  });
});

describe("bassToneNote without a full triad", () => {
  const range = { low: 36, high: 60 };
  const tonality = { tonic: 60, scale: SCALES.ionian };

  it("takes a missing third and fifth from the scale", () => {
    // A lone D in C major: the scale's third and fifth above D are F and A.
    expect(bassToneNote("T", { chord: [50], ...range, tonality })).toBe(53);
    expect(bassToneNote("F", { chord: [50], ...range, tonality })).toBe(57);
    // A power chord on E has a fifth but no third: G from the scale.
    expect(bassToneNote("T", { chord: [52, 59], ...range, tonality })).toBe(55);
    expect(bassToneNote("F", { chord: [52, 59], ...range, tonality })).toBe(59);
  });

  it("uses a major third and a perfect fifth without a tonality", () => {
    expect(bassToneNote("T", { chord: [50], ...range })).toBe(54);
    expect(bassToneNote("F", { chord: [50], ...range })).toBe(57);
    expect(bassToneNote("L", { chord: [50], ...range })).toBe(45);
  });

  it("finds the third and fifth by interval, not by position", () => {
    // Root, fifth, third, in that order.
    expect(bassToneNote("T", { chord: [48, 55, 51], ...range })).toBe(51);
    expect(bassToneNote("F", { chord: [48, 55, 51], ...range })).toBe(55);
    // A diminished fifth counts as the fifth.
    expect(bassToneNote("F", { chord: [47, 50, 53], ...range })).toBe(53);
  });

  it("rejects non-whole chord tones and a bad tonality", () => {
    expect(() => bassToneNote("R", { chord: [NaN], ...range })).toThrow(
      "bassToneNote.chord[0]: must be a whole number, got NaN.",
    );
    expect(() =>
      bassToneNote("A", { chord: [48], next: [Infinity], ...range }),
    ).toThrow(/bassToneNote\.next\[0\]/);
    expect(() =>
      bassToneNote("N", {
        chord: [48],
        ...range,
        tonality: { tonic: NaN, scale: [0] },
      }),
    ).toThrow(/bassToneNote\.tonality\.tonic/);
  });
});
