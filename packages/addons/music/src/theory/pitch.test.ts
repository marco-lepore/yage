import { describe, expect, it } from "vitest";
import {
  fitToRange,
  hzToMidi,
  midiToHz,
  nearestPitchClass,
  nearestTransposition,
  noteName,
  noteToMidi,
  pitchClass,
  pitchClassAtOrAbove,
  semitoneRatio,
} from "./pitch.js";

describe("pitch conversion", () => {
  it("maps MIDI to hertz", () => {
    expect(midiToHz(69)).toBeCloseTo(440, 6);
    expect(midiToHz(60)).toBeCloseTo(261.6256, 3);
    expect(midiToHz(81)).toBeCloseTo(880, 6);
    expect(midiToHz(45)).toBeCloseTo(110, 6);
  });

  it("round-trips hertz to MIDI", () => {
    for (const m of [21, 40.5, 60, 69, 100])
      expect(hzToMidi(midiToHz(m))).toBeCloseTo(m, 9);
  });

  it("computes semitone ratios", () => {
    expect(semitoneRatio(12)).toBeCloseTo(2, 9);
    expect(semitoneRatio(-12)).toBeCloseTo(0.5, 9);
    expect(semitoneRatio(7)).toBeCloseTo(1.4983, 4);
  });

  it("names notes and pitch classes", () => {
    expect(noteName(60)).toBe("C4");
    expect(noteName(66)).toBe("F#4");
    expect(noteName(21)).toBe("A0");
    expect(pitchClass(-1)).toBe(11);
    expect(pitchClass(62)).toBe(2);
  });

  it("reads note names back to MIDI", () => {
    expect(noteToMidi("C4")).toBe(60);
    expect(noteToMidi("F#3")).toBe(54);
    expect(noteToMidi("Bb2")).toBe(46);
    expect(noteToMidi("a4")).toBe(69);
    expect(noteToMidi("Cb4")).toBe(59);
    expect(noteToMidi("E#4")).toBe(65);
    expect(noteToMidi("D##4")).toBe(64);
    expect(noteToMidi("C-1")).toBe(0);
    for (let m = 0; m < 128; m++) expect(noteToMidi(noteName(m))).toBe(m);
  });

  it("rejects text that is not a note name", () => {
    for (const bad of ["", "H4", "C", "C#b4", "C4.5", "C 4", "Cbbb4"])
      expect(() => noteToMidi(bad)).toThrow(
        /noteToMidi\.name: must be a note name such as "C4"/,
      );
  });
});

describe("ranges and nearest notes", () => {
  it("fits notes into ranges by octaves", () => {
    expect(fitToRange(30, 40, 52)).toBe(42);
    expect(fitToRange(70, 40, 52)).toBe(46);
    expect(fitToRange(45, 40, 52)).toBe(45);
    expect(fitToRange(-200, 40, 52)).toBe(40);
    expect(fitToRange(1000, 40, 52)).toBe(52);
  });

  it("places a note above a range narrower than an octave", () => {
    // No F (pc 5) lies in 60..64, so the first one above 60 is used.
    expect(fitToRange(53, 60, 64)).toBe(65);
  });

  it("rejects non-finite input and an inverted range", () => {
    expect(() => fitToRange(Infinity, 40, 52)).toThrow(/fitToRange\.midi/);
    expect(() => fitToRange(60, NaN, 52)).toThrow(/fitToRange\.low/);
    expect(() => fitToRange(60, 52, 40)).toThrow(/fitToRange\.high/);
  });

  it("finds pitch classes at or above a note", () => {
    expect(pitchClassAtOrAbove(7, 60)).toBe(67);
    expect(pitchClassAtOrAbove(0, 60)).toBe(60);
    expect(pitchClassAtOrAbove(11, 61)).toBe(71);
  });

  it("finds the nearest note of a pitch-class set", () => {
    expect(nearestPitchClass(61, [0, 4, 7])).toBe(60);
    expect(nearestPitchClass(66, [0, 4, 7])).toBe(67);
    // MIDI chord tones work the same as pitch classes.
    expect(nearestPitchClass(66, [60, 64, 67])).toBe(67);
    expect(() => nearestPitchClass(60, [])).toThrow(/must not be empty/);
  });

  it("finds the smallest transposition between keys", () => {
    expect(nearestTransposition(2, 2)).toBe(0);
    expect(nearestTransposition(2, 0)).toBe(-2);
    expect(nearestTransposition(2, 5)).toBe(3);
    expect(nearestTransposition(2, 3)).toBe(1);
    expect(nearestTransposition(2, 9)).toBe(-5);
    expect(nearestTransposition(0, 6)).toBe(-6);
  });
});

describe("input checks", () => {
  it("rejects non-finite notes under the called function's name", () => {
    expect(() => noteName(NaN)).toThrow(
      "noteName.midi: must be a finite number, got NaN.",
    );
    expect(() => pitchClass(Infinity)).toThrow(/pitchClass\.midi/);
    expect(() => nearestPitchClass(NaN, [0])).toThrow(
      /nearestPitchClass\.midi/,
    );
    expect(() => nearestPitchClass(60, [NaN])).toThrow(
      "nearestPitchClass.pitchClasses[0]: must be a whole number, got NaN.",
    );
    expect(() => nearestPitchClass(60, [0, 4.5])).toThrow(
      /nearestPitchClass\.pitchClasses\[1\]/,
    );
    expect(() => nearestTransposition(NaN, 2)).toThrow(
      /nearestTransposition\.fromKey/,
    );
    expect(() => pitchClassAtOrAbove(0, NaN)).toThrow(
      /pitchClassAtOrAbove\.low/,
    );
  });

  it("requires a whole-number note for fitToRange", () => {
    expect(() => fitToRange(60.5, 40, 52)).toThrow(
      "fitToRange.midi: must be a whole number, got 60.5.",
    );
  });

  it("rejects frequencies that are not above 0", () => {
    for (const hz of [0, -1, NaN, Infinity])
      expect(() => hzToMidi(hz)).toThrow(
        `hzToMidi.hz: must be finite and greater than 0, got ${hz}.`,
      );
  });

  it("rounds a fractional low up in pitchClassAtOrAbove", () => {
    expect(pitchClassAtOrAbove(0, 60.6)).toBe(72);
    expect(pitchClassAtOrAbove(1, 60.2)).toBe(61);
  });
});

describe("nearest notes compare the unrounded note", () => {
  it("picks the nearer pitch class for a fractional input", () => {
    expect(nearestPitchClass(61.4, [0, 2])).toBe(62);
    expect(nearestPitchClass(60.6, [0, 2])).toBe(60);
    expect(nearestPitchClass(61, [0, 2])).toBe(60);
  });

  it("keeps a fractional low from detuning the result", () => {
    expect(pitchClassAtOrAbove(7, 60.25)).toBe(67);
  });
});
