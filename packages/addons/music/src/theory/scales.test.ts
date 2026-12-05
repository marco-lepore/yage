import { describe, expect, it } from "vitest";
import { noteName } from "./pitch.js";
import {
  SCALES,
  chordOnDegree,
  chordPitchClasses,
  degreeToMidi,
  inScale,
  midiToDegree,
  snapToScale,
  stepInScale,
  voiceLead,
} from "./scales.js";

describe("scales and degrees", () => {
  const D = 62;

  it("walks D dorian", () => {
    const names = [0, 1, 2, 3, 4, 5, 6, 7].map((d) =>
      noteName(degreeToMidi(D, SCALES.dorian, d)),
    );
    expect(names).toEqual(["D4", "E4", "F4", "G4", "A4", "B4", "C5", "D5"]);
  });

  it("walks D major pentatonic", () => {
    const names = [0, 1, 2, 3, 4, 5].map((d) =>
      noteName(degreeToMidi(D, SCALES.majorPentatonic, d)),
    );
    expect(names).toEqual(["D4", "E4", "F#4", "A4", "B4", "D5"]);
  });

  it("wraps negative degrees down an octave", () => {
    expect(degreeToMidi(D, SCALES.dorian, -1)).toBe(60);
    expect(degreeToMidi(D, SCALES.dorian, -7)).toBe(50);
    expect(degreeToMidi(D, SCALES.majorPentatonic, -1)).toBe(59);
    expect(degreeToMidi(D, SCALES.majorPentatonic, -5)).toBe(50);
  });

  it("has the characteristic notes of each mode", () => {
    expect(inScale(64, SCALES.lydian, 70)).toBe(true); // E lydian has A#
    expect(inScale(64, SCALES.lydian, 69)).toBe(false);
    expect(inScale(60, SCALES.phrygian, 61)).toBe(true); // C phrygian has Db
    expect(inScale(66, SCALES.harmonicMinor, 65)).toBe(true); // F# harmonic minor has E#
    expect(inScale(66, SCALES.harmonicMinor, 64)).toBe(false);
    expect(inScale(59, SCALES.locrian, 65)).toBe(true); // B locrian has F
    expect(SCALES.minorPentatonic.map((s) => noteName(57 + s))).toEqual([
      "A3",
      "C4",
      "D4",
      "E4",
      "G4",
    ]);
  });

  it("inverts degreeToMidi", () => {
    for (const scale of [SCALES.aeolian, SCALES.minorPentatonic]) {
      for (let d = -10; d < 20; d++) {
        const m = degreeToMidi(57, scale, d);
        expect(midiToDegree(57, scale, m)).toBe(d);
      }
      expect(midiToDegree(57, scale, 58)).toBeNull();
    }
  });

  it("snaps and steps inside a scale", () => {
    expect(snapToScale(60, SCALES.ionian, 61)).toBe(60);
    expect(snapToScale(60, SCALES.ionian, 66)).toBe(65);
    expect(snapToScale(60, SCALES.ionian, 64.4)).toBe(64);
    expect(stepInScale(60, SCALES.ionian, 64, 2)).toBe(67);
    expect(stepInScale(60, SCALES.ionian, 60, -1)).toBe(59);
    expect(stepInScale(62, SCALES.majorPentatonic, 66, 1)).toBe(69);
  });

  it("rejects malformed scales and fractional degrees", () => {
    expect(() => degreeToMidi(60, [], 0)).toThrow(/scale must not be empty/);
    expect(() => inScale(60, [0, 4, 2], 60)).toThrow(/ascending/);
    expect(() => snapToScale(60, [0, 12], 60)).toThrow(/ascending/);
    expect(() => degreeToMidi(60, SCALES.ionian, 1.5)).toThrow(
      /degree must be a whole number/,
    );
    expect(() => snapToScale(60, SCALES.ionian, Infinity)).toThrow(
      /snapToScale\.midi/,
    );
  });
});

describe("chords and voicing", () => {
  it("stacks thirds into the mode's triads", () => {
    expect(chordOnDegree(62, SCALES.dorian, 3).map(noteName)).toEqual([
      "G4",
      "B4",
      "D5",
    ]); // IV major
    expect(chordOnDegree(66, SCALES.harmonicMinor, 4).map(noteName)).toEqual([
      "C#5",
      "F5",
      "G#5",
    ]); // V major (E# sounds as F)
    expect(chordOnDegree(60, SCALES.phrygian, 1).map(noteName)).toEqual([
      "C#4",
      "F4",
      "G#4",
    ]); // bII major
    expect(chordOnDegree(64, SCALES.lydian, 1).map(noteName)).toEqual([
      "F#4",
      "A#4",
      "C#5",
    ]); // II major
    expect(chordOnDegree(60, SCALES.ionian, 0).map(noteName)).toEqual([
      "C4",
      "E4",
      "G4",
    ]);
    expect(chordOnDegree(57, SCALES.aeolian, 0).map(noteName)).toEqual([
      "A3",
      "C4",
      "E4",
    ]);
    expect(chordOnDegree(67, SCALES.ionian, 4, 4).map(noteName)).toEqual([
      "D5",
      "F#5",
      "A5",
      "C6",
    ]); // V7 of G
  });

  it("removes repeated pitch classes", () => {
    expect(chordPitchClasses([55, 59, 62, 67])).toEqual([7, 11, 2]);
  });

  it("voice-leads with common tones and small steps", () => {
    const c = voiceLead(null, chordPitchClasses([60, 64, 67]), 58, 74);
    expect(c.length).toBe(3);
    const f = voiceLead(c, chordPitchClasses([65, 69, 72]), 58, 74);
    const moved = f.reduce(
      (sum, n) => sum + Math.min(...c.map((p) => Math.abs(p - n))),
      0,
    );
    expect(moved).toBeLessThanOrEqual(4);
    for (const n of f) {
      expect(n).toBeGreaterThanOrEqual(58);
      expect(n).toBeLessThanOrEqual(74);
    }
    // Close position: spans less than an octave.
    expect(f[f.length - 1]! - f[0]!).toBeLessThan(12);
  });

  it("holds the common tone between C and A minor", () => {
    const c = [60, 64, 67];
    expect(voiceLead(c, [9, 0, 4], 55, 76)).toEqual([60, 64, 69]);
  });

  it("places each tone on its own when no close voicing fits", () => {
    expect(voiceLead(null, [0, 4, 7], 60, 64)).toEqual([60, 64, 67]);
  });

  it("rejects an empty chord and an inverted range", () => {
    expect(() => voiceLead(null, [], 48, 72)).toThrow(/must not be empty/);
    expect(() => voiceLead(null, [0, 4, 7], 72, 48)).toThrow(/voiceLead\.high/);
  });
});
