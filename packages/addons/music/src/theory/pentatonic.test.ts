import { describe, expect, it } from "vitest";
import { noteName, pitchClass } from "./pitch.js";
import {
  PENTATONIC_CHORDS,
  pentatonicChord,
  pentatonicMode,
  pentatonicNote,
  pentatonicScale,
  type PentatonicChordName,
} from "./pentatonic.js";
import { SCALES, chordPitchClasses, inScale, voiceLead } from "./scales.js";

describe("the five pentatonic modes", () => {
  const degrees = [0, 1, 2, 3, 4];

  it("are the five rotations of one set of notes", () => {
    for (const degree of degrees) {
      const mode = pentatonicMode(62, degree);
      const pcs = mode.scale
        .map((s) => pitchClass(mode.tonic + s))
        .sort((a, b) => a - b);
      expect(pcs, `degree ${degree}`).toEqual([2, 4, 6, 9, 11]);
      expect(pitchClass(mode.tonic)).toBe(
        pitchClass(62 + SCALES.majorPentatonic[degree]!),
      );
    }
    expect(pentatonicScale(0)).toEqual(SCALES.majorPentatonic);
    expect(pentatonicScale(4)).toEqual(SCALES.minorPentatonic);
    expect(pentatonicScale(1)).toEqual([0, 2, 5, 7, 10]);
    expect(noteName(pentatonicMode(62, 4).tonic)).toBe("B4");
  });

  it("rejects a degree outside 0 to 4", () => {
    expect(() => pentatonicScale(5)).toThrow(/from 0 to 4, got 5/);
    expect(() => pentatonicMode(62, -1)).toThrow(/from 0 to 4/);
    expect(() => pentatonicMode(62, 1.5)).toThrow(/from 0 to 4/);
  });
});

describe("pentatonic chords", () => {
  it("use only notes of the scale, never a semitone apart", () => {
    for (const name of Object.keys(
      PENTATONIC_CHORDS,
    ) as PentatonicChordName[]) {
      const chord = pentatonicChord(62, name);
      for (const m of chord)
        expect(
          inScale(62, SCALES.majorPentatonic, m),
          `${name} ${noteName(m)}`,
        ).toBe(true);
      for (const a of chord)
        for (const b of chord)
          if (a !== b) expect(Math.abs(pitchClass(a - b))).not.toBe(1);
    }
    expect(pentatonicChord(62, "I").map(noteName)).toEqual(["D4", "F#4", "A4"]);
    expect(pentatonicChord(62, "vi").map(noteName)).toEqual([
      "B4",
      "D5",
      "F#5",
    ]);
    expect(pentatonicChord(62, "Vsus2").map(noteName)).toEqual([
      "A4",
      "B4",
      "E5",
    ]);
  });

  it("rejects an unknown chord name", () => {
    expect(() =>
      pentatonicChord(62, "toString" as PentatonicChordName),
    ).toThrow(
      /pentatonicChord\.name: must be one of I, I6no5, .*, got "toString"/,
    );
  });

  it("walks the scale with pentatonicNote", () => {
    expect([0, 1, 2, 3, 4, 5, 10].map((d) => pentatonicNote(62, d))).toEqual([
      62, 64, 66, 69, 71, 74, 86,
    ]);
  });

  it("voice-leads like any other chord", () => {
    const d = voiceLead(
      null,
      chordPitchClasses(pentatonicChord(62, "I")),
      55,
      71,
    );
    expect(d.length).toBe(3);
    const bm = voiceLead(
      d,
      chordPitchClasses(pentatonicChord(62, "vi")),
      55,
      71,
    );
    const moved = bm.reduce(
      (sum, n) => sum + Math.min(...d.map((p) => Math.abs(p - n))),
      0,
    );
    expect(moved).toBeLessThanOrEqual(3);
    for (const n of bm) {
      expect(n).toBeGreaterThanOrEqual(55);
      expect(n).toBeLessThanOrEqual(71);
    }
    expect(bm[bm.length - 1]! - bm[0]!).toBeLessThan(12);
  });
});

describe("pentatonic input checks", () => {
  it("rejects a non-finite or fractional key", () => {
    expect(() => pentatonicChord(NaN, "I")).toThrow(
      "pentatonicChord.key: must be a whole number, got NaN.",
    );
    expect(() => pentatonicMode(62.5, 0)).toThrow(/pentatonicMode\.key/);
    expect(() => pentatonicNote(Infinity, 0)).toThrow(/pentatonicNote\.key/);
    expect(() => pentatonicNote(62, 0.5)).toThrow(/pentatonicNote\.degree/);
  });

  it("names the sixth-less major chord I6no5", () => {
    expect(pentatonicChord(60, "I6no5")).toEqual([60, 64, 69]);
  });
});
