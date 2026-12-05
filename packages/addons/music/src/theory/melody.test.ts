import { createRandomService } from "@yagejs/core";
import { describe, expect, it } from "vitest";
import { generateMelody, MELODY_BARS, type MelodyOptions } from "./melody.js";
import { pentatonicChord, pentatonicMode } from "./pentatonic.js";
import { pitchClass } from "./pitch.js";
import { SCALES, chordOnDegree, chordPitchClasses, inScale } from "./scales.js";

const random = (seed: number) => createRandomService(seed);

describe("generateMelody", () => {
  const tonic = 62; // D dorian
  const options: MelodyOptions = {
    tonic,
    scale: SCALES.dorian,
    low: 62,
    high: 81,
    rhythms: [
      "x_x_x___x_x_x___x_x_x_x_x_______",
      "x__x__x_x_______x__x__x_x_x_x___",
      "..x_x_x_x___x___..x_x_x_x_______",
    ],
  };
  const chords = [0, 3, 0, 6, 0, 3, 4, 6].map((d) =>
    chordOnDegree(tonic, SCALES.dorian, d),
  );

  it("stays in key and in range", () => {
    for (let seed = 1; seed < 40; seed++) {
      const notes = generateMelody(options, chords, random(seed));
      expect(notes.length).toBeGreaterThan(12);
      for (const n of notes) {
        expect(inScale(tonic, SCALES.dorian, n.note)).toBe(true);
        expect(n.note).toBeGreaterThanOrEqual(options.low);
        expect(n.note).toBeLessThanOrEqual(options.high);
        expect(n.bar).toBeGreaterThanOrEqual(0);
        expect(n.bar).toBeLessThan(MELODY_BARS);
        expect(n.velocity).toBeGreaterThan(0);
        expect(n.velocity).toBeLessThanOrEqual(1);
        expect(n.steps).toBeGreaterThanOrEqual(1);
        expect(n.beat).toBe(n.step * 0.25);
        expect(n.duration).toBe(n.steps * 0.25);
      }
    }
  });

  it("lands on chord tones on strong beats", () => {
    for (let seed = 1; seed < 40; seed++) {
      for (const n of generateMelody(options, chords, random(seed))) {
        if (n.step % 8 !== 0) continue;
        expect(chordPitchClasses(chords[n.bar]!)).toContain(pitchClass(n.note));
      }
    }
  });

  it("moves mostly by step", () => {
    let small = 0;
    let total = 0;
    for (let seed = 1; seed < 40; seed++) {
      const notes = generateMelody(options, chords, random(seed));
      for (let i = 1; i < notes.length; i++) {
        total++;
        if (Math.abs(notes[i]!.note - notes[i - 1]!.note) <= 5) small++;
      }
    }
    expect(small / total).toBeGreaterThan(0.75);
  });

  it("ends on the last chord's root, held to the end of the phrase", () => {
    for (let seed = 1; seed < 20; seed++) {
      const notes = generateMelody(options, chords, random(seed));
      const last = notes[notes.length - 1]!;
      expect(pitchClass(last.note)).toBe(pitchClass(chords[7]![0]!));
      expect(last.bar * 16 + last.step + last.steps).toBe(MELODY_BARS * 16);
    }
  });

  it("repeats its motif rhythm in bars 3 and 4", () => {
    const notes = generateMelody(options, chords, random(11));
    const rhythmOf = (bar: number): string =>
      notes
        .filter((n) => n.bar === bar || n.bar === bar + 1)
        .map((n) => (n.bar - bar) * 16 + n.step)
        .join(",");
    expect(rhythmOf(2)).toBe(rhythmOf(0));
    expect(rhythmOf(6).split(",").slice(0, -1)).toEqual(
      rhythmOf(0).split(",").slice(0, -1),
    );
  });

  it("is reproducible per seed and varies across seeds", () => {
    const a = generateMelody(options, chords, random(3));
    expect(generateMelody(options, chords, random(3))).toEqual(a);
    expect(generateMelody(options, chords, random(4))).not.toEqual(a);
  });

  it("draws only from the random source it is given", () => {
    const original = Math.random;
    Math.random = () => {
      throw new Error("Math.random must not be called");
    };
    try {
      expect(() => generateMelody(options, chords, random(5))).not.toThrow();
    } finally {
      Math.random = original;
    }
  });

  it("accepts chords as pitch classes", () => {
    const pcs = chords.map(chordPitchClasses);
    expect(generateMelody(options, pcs, random(9))).toEqual(
      generateMelody(options, chords, random(9)),
    );
  });

  it("repeats a shorter progression", () => {
    const four = chords.slice(0, 4);
    for (const n of generateMelody(options, four, random(12))) {
      if (n.step % 8 !== 0) continue;
      expect(chordPitchClasses(four[n.bar % 4]!)).toContain(pitchClass(n.note));
    }
  });

  it("works with a pentatonic melody over aeolian chords", () => {
    const pentatonic: MelodyOptions = {
      ...options,
      tonic: 57,
      scale: SCALES.minorPentatonic,
      low: 57,
      high: 74,
    };
    const am = [0, 0, 2, 6, 3, 0, 4, 4].map((d) =>
      chordOnDegree(57, SCALES.aeolian, d),
    );
    for (let seed = 1; seed < 20; seed++) {
      for (const n of generateMelody(pentatonic, am, random(seed)))
        expect(inScale(57, SCALES.minorPentatonic, n.note)).toBe(true);
    }
  });

  it("follows a 3/4 bar of twelve steps", () => {
    const waltz: MelodyOptions = {
      ...options,
      stepsPerBar: 12,
      rhythms: ["x___x_x_x___x_______x___", "x_x_x_x___x_x_x_x_______"],
    };
    for (let seed = 1; seed < 10; seed++) {
      const notes = generateMelody(waltz, chords, random(seed));
      for (const n of notes) expect(n.step).toBeLessThan(12);
      const last = notes[notes.length - 1]!;
      expect(last.bar * 12 + last.step + last.steps).toBe(MELODY_BARS * 12);
    }
  });

  it("rejects bad options before drawing", () => {
    const r = random(1);
    expect(() =>
      generateMelody({ ...options, rhythms: [] }, chords, r),
    ).toThrow(/rhythms: must not be empty/);
    expect(() =>
      generateMelody({ ...options, rhythms: ["........"] }, chords, r),
    ).toThrow(/at least one rhythm must hold a note/);
    expect(() =>
      generateMelody({ ...options, rhythms: ["x".repeat(33)] }, chords, r),
    ).toThrow(/longer than two bars/);
    expect(() => generateMelody({ ...options, high: 70 }, chords, r)).toThrow(
      /generateMelody\.high/,
    );
    expect(() => generateMelody(options, [], r)).toThrow(/at least one chord/);
    expect(() => generateMelody(options, [[]], r)).toThrow(/at least one note/);
    expect(() =>
      generateMelody({ ...options, stepsPerBar: 0 }, chords, r),
    ).toThrow(/stepsPerBar/);
  });

  it("rejects a random source that leaves [0, 1)", () => {
    for (const value of [1, -0.1, NaN])
      expect(() =>
        generateMelody(options, chords, { float: () => value }),
      ).toThrow(/random\.float\(\) must return a number in \[0, 1\)/);
  });
});

describe("generateMelody in the pentatonic modes", () => {
  const key = 62;
  const progression = [
    "I",
    "vi",
    "Vsus2",
    "I",
    "I",
    "vi",
    "IIsus4",
    "Vsus2",
  ] as const;
  const chords = progression.map((name) => pentatonicChord(key, name));
  const rhythms = [
    "x___x_x_x___x___x_x_x___x_______",
    "..x_x_x_x_______..x_x___x_______",
    "x_____x_x_x_x___x_______x___x___",
  ];
  const options = (degree: number): MelodyOptions => ({
    ...pentatonicMode(key, degree),
    low: 74,
    high: 91,
    rhythms,
  });
  const degrees = [0, 1, 2, 3, 4];

  it("stays on the key's five notes and in range in every mode", () => {
    for (const degree of degrees) {
      for (let seed = 1; seed < 25; seed++) {
        const notes = generateMelody(options(degree), chords, random(seed));
        expect(notes.length).toBeGreaterThan(12);
        for (const n of notes) {
          expect(
            inScale(key, SCALES.majorPentatonic, n.note),
            `${degree} ${n.note}`,
          ).toBe(true);
          expect(n.note).toBeGreaterThanOrEqual(74);
          expect(n.note).toBeLessThanOrEqual(91);
        }
      }
    }
  });

  it("lands on chord tones on strong beats", () => {
    for (const degree of degrees) {
      for (let seed = 1; seed < 25; seed++) {
        for (const n of generateMelody(options(degree), chords, random(seed))) {
          if (n.step % 8 !== 0) continue;
          expect(chordPitchClasses(chords[n.bar]!)).toContain(
            pitchClass(n.note),
          );
        }
      }
    }
  });

  it("ends on the last chord's root", () => {
    const notes = generateMelody(options(4), chords, random(7));
    const last = notes[notes.length - 1]!;
    expect(pitchClass(last.note)).toBe(pitchClass(chords[7]![0]!));
    expect(last.bar * 16 + last.step + last.steps).toBe(MELODY_BARS * 16);
  });
});
