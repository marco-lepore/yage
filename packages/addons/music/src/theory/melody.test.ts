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
    ).toThrow(
      /generateMelody\.rhythms: must be a list where at least one rhythm holds a note/,
    );
    expect(() =>
      generateMelody({ ...options, rhythms: ["x".repeat(33)] }, chords, r),
    ).toThrow(
      /generateMelody\.rhythms: must be at most two bars \(32 steps\) long/,
    );
    expect(() => generateMelody({ ...options, high: 70 }, chords, r)).toThrow(
      "generateMelody.high: must be at least an octave above low (74 or more), got 70.",
    );
    expect(() => generateMelody(options, [], r)).toThrow(
      /generateMelody\.chords: must not be empty/,
    );
    expect(() => generateMelody(options, [[]], r)).toThrow(
      /generateMelody\.chords\[0\]: must not be empty/,
    );
    expect(() =>
      generateMelody({ ...options, stepsPerBar: 0 }, chords, r),
    ).toThrow(/stepsPerBar/);
  });

  it("rejects a random source that leaves [0, 1)", () => {
    for (const value of [1, -0.1, NaN])
      expect(() =>
        generateMelody(options, chords, { float: () => value }),
      ).toThrow(
        /generateMelody\.random\.float\(\): must be a number in \[0, 1\)/,
      );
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

describe("generateMelody input checks", () => {
  const options: MelodyOptions = {
    tonic: 62,
    scale: SCALES.dorian,
    low: 62,
    high: 81,
    rhythms: ["x_x_x___x_x_x___x_x_x_x_x_______"],
  };
  const chords = [[62, 65, 69]];

  it("rejects non-finite chord tones and a fractional tonic", () => {
    expect(() => generateMelody(options, [[62, NaN, 69]], random(1))).toThrow(
      "generateMelody.chords[0][1]: must be a whole number, got NaN.",
    );
    expect(() =>
      generateMelody(options, [[62, 65, 69], [Infinity]], random(1)),
    ).toThrow(/generateMelody\.chords\[1\]\[0\]/);
    expect(() =>
      generateMelody({ ...options, tonic: 62.5 }, chords, random(1)),
    ).toThrow("generateMelody.tonic: must be a whole number, got 62.5.");
    expect(() =>
      generateMelody({ ...options, low: NaN }, chords, random(1)),
    ).toThrow(/generateMelody\.low/);
  });
});

describe("generateMelody in 3/4", () => {
  // Three quarter-note beats of four sixteenths: steps 0, 4 and 8 are the
  // beats; step 6 is the off-beat in the middle of the bar.
  const options: MelodyOptions = {
    tonic: 60,
    scale: SCALES.ionian,
    low: 60,
    high: 79,
    stepsPerBar: 12,
    rhythms: ["x_x_x_x_x_x_x_x_x_x_x_x_"],
  };
  const chords = [0, 3, 4, 0].map((d) => chordOnDegree(60, SCALES.ionian, d));

  it("accents each beat and lands on chord tones there, not on step 6", () => {
    for (let seed = 1; seed < 30; seed++) {
      const notes = generateMelody(options, chords, random(seed));
      const peak = Math.max(...notes.map((n) => n.note));
      for (const n of notes) {
        const lift = n.note === peak ? 0.08 : 0;
        if (n.step === 0) expect(n.velocity).toBeCloseTo(0.86 + lift, 9);
        else if (n.step === 4 || n.step === 8) {
          expect(n.velocity).toBeCloseTo(0.78 + lift, 9);
          expect(chordPitchClasses(chords[n.bar % 4]!)).toContain(
            pitchClass(n.note),
          );
        } else expect(n.velocity).toBeCloseTo(0.58 + lift, 9);
      }
    }
  });

  it("lands on chord tones on steps 0, 4 and 8 in every seed", () => {
    let offBeatTones = 0;
    let offBeats = 0;
    for (let seed = 1; seed < 30; seed++) {
      for (const n of generateMelody(options, chords, random(seed))) {
        const tones = chordPitchClasses(chords[n.bar % 4]!);
        if (n.step % 4 === 0) expect(tones).toContain(pitchClass(n.note));
        if (n.step === 6) {
          offBeats++;
          if (tones.includes(pitchClass(n.note))) offBeatTones++;
        }
      }
    }
    // Step 6 is free to pass between chord tones.
    expect(offBeatTones).toBeLessThan(offBeats);
  });
});

describe("generateMelody cadence", () => {
  it("ends on the root of the chord sounding where the last note starts", () => {
    // The motif's last note starts in the first bar of its pair (bar 6), so
    // the cadence follows bar 6's chord, not bar 7's.
    const options: MelodyOptions = {
      tonic: 60,
      scale: SCALES.ionian,
      low: 60,
      high: 79,
      rhythms: ["x_x_x_x_x___x___................"],
    };
    const chords = [0, 3, 4, 0, 5, 3, 3, 4].map((d) =>
      chordOnDegree(60, SCALES.ionian, d),
    );
    for (let seed = 1; seed < 20; seed++) {
      const notes = generateMelody(options, chords, random(seed));
      const last = notes[notes.length - 1]!;
      expect(last.bar).toBe(6);
      expect(pitchClass(last.note)).toBe(pitchClass(chords[6]![0]!));
    }
  });
});

describe("generateMelody cadence stays in the scale", () => {
  const options: MelodyOptions = {
    tonic: 57,
    scale: SCALES.minorPentatonic,
    low: 69,
    high: 86,
    rhythms: ["x_x_x___x_x_x___x_x_x_x_x_______"],
  };
  const am = [57, 60, 64];

  it("ends in A minor pentatonic over a final G# diminished chord", () => {
    const chords = [am, am, am, am, am, am, am, [68, 71, 74]];
    for (let seed = 1; seed < 20; seed++) {
      const notes = generateMelody(options, chords, random(seed));
      const last = notes[notes.length - 1]!;
      expect(inScale(57, SCALES.minorPentatonic, last.note)).toBe(true);
    }
  });

  it("ends in the scale over a final chord that shares no note with it", () => {
    // C# F# A# (1, 6, 10) against A C D E G.
    const chords = [am, am, am, am, am, am, am, [61, 66, 70]];
    for (let seed = 1; seed < 20; seed++) {
      const notes = generateMelody(options, chords, random(seed));
      const last = notes[notes.length - 1]!;
      expect(inScale(57, SCALES.minorPentatonic, last.note)).toBe(true);
    }
  });
});
