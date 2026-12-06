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
  voiceMovement,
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
    expect(() => degreeToMidi(60, [], 0)).toThrow(
      /degreeToMidi\.scale: must not be empty/,
    );
    expect(() => inScale(60, [0, 4, 2], 60)).toThrow(/ascending/);
    expect(() => snapToScale(60, [0, 12], 60)).toThrow(/ascending/);
    expect(() => degreeToMidi(60, SCALES.ionian, 1.5)).toThrow(
      /degreeToMidi\.degree: must be a whole number, got 1\.5/,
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

describe("scale input checks", () => {
  it("rejects a non-finite or fractional tonic", () => {
    expect(() => degreeToMidi(NaN, SCALES.ionian, 0)).toThrow(
      "degreeToMidi.tonic: must be a whole number, got NaN.",
    );
    expect(() => chordOnDegree(NaN, SCALES.ionian, 0)).toThrow(
      /chordOnDegree\.tonic/,
    );
    expect(() => snapToScale(NaN, SCALES.ionian, 60)).toThrow(
      /snapToScale\.tonic/,
    );
    expect(() => inScale(60.5, SCALES.ionian, 60)).toThrow(/inScale\.tonic/);
    expect(() => midiToDegree(60, SCALES.ionian, NaN)).toThrow(
      /midiToDegree\.midi/,
    );
    expect(() => stepInScale(60, SCALES.ionian, 60, 0.5)).toThrow(
      /stepInScale\.steps/,
    );
  });

  it("names the called function for a bad scale", () => {
    expect(() => chordOnDegree(60, [0, 4, 2], 0)).toThrow(
      /^chordOnDegree\.scale: must be ascending whole semitones/,
    );
  });

  it("requires a scale to start at its tonic", () => {
    expect(() => inScale(60, [2, 4, 7], 60)).toThrow(
      "inScale.scale: must be a scale that starts at 0, its tonic, got [2, 4, 7].",
    );
  });

  it("rejects non-whole chord tones", () => {
    expect(() => chordPitchClasses([60, NaN])).toThrow(
      /chordPitchClasses\.chord\[1\]/,
    );
  });

  it("rejects a non-finite previous voice", () => {
    expect(() => voiceLead([60, NaN, 67], [0, 4, 7], 48, 72)).toThrow(
      "voiceLead.previous[1]: must be a whole number, got NaN.",
    );
    expect(() => voiceLead(null, [0, Infinity], 48, 72)).toThrow(
      /voiceLead\.pitchClasses\[1\]/,
    );
  });
});

/** Every close-position voicing of `pcs` in the range, found the slow way. */
function allClose(
  pcs: readonly number[],
  low: number,
  high: number,
): number[][] {
  const out: number[][] = [];
  const target = [...new Set(pcs.map((p) => ((p % 12) + 12) % 12))].sort();
  const n = target.length;
  const pick = (start: number, chosen: number[]): void => {
    if (chosen.length === n) {
      const classes = chosen.map((m) => m % 12).sort();
      if (classes.join() === target.join() && chosen[n - 1]! - chosen[0]! < 12)
        out.push([...chosen]);
      return;
    }
    for (let m = start; m <= high; m++) pick(m + 1, [...chosen, m]);
  };
  pick(low, []);
  return out;
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [items.slice()];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [
      item,
      ...rest,
    ]),
  );
}

function pairedMovement(a: readonly number[], b: readonly number[]): number {
  return Math.min(
    ...permutations(b).map((p) =>
      p.reduce((sum, note, i) => sum + Math.abs(note - a[i]!), 0),
    ),
  );
}

describe("voiceLead finds the least total movement", () => {
  it("matches a brute-force search over triads in 48-72", () => {
    const qualities = [
      [0, 4, 7],
      [0, 3, 7],
      [0, 3, 6],
    ];
    const triads = [];
    for (let root = 0; root < 12; root++)
      for (const q of qualities) triads.push(q.map((s) => (root + s) % 12));
    const starts = [
      [52, 55, 60],
      [60, 64, 67],
      [55, 59, 62],
      [57, 60, 64],
    ];
    for (const previous of starts) {
      for (const triad of triads) {
        const best = Math.min(
          ...allClose(triad, 48, 72).map((c) => pairedMovement(previous, c)),
        );
        const got = voiceLead(previous, triad, 48, 72);
        expect(pairedMovement(previous, got), `${previous} -> ${triad}`).toBe(
          best,
        );
      }
    }
  });

  it("moves C (E G C) to G (D G B) by three semitones", () => {
    expect(voiceLead([52, 55, 60], [7, 11, 2], 48, 72)).toEqual([50, 55, 59]);
  });

  it("handles a previous chord with more or fewer voices", () => {
    expect(voiceLead([48, 52, 55, 58], [0, 4, 7], 48, 72)).toEqual([
      48, 52, 55,
    ]);
    expect(voiceLead([60, 67], [0, 4, 7], 48, 72)).toEqual([60, 64, 67]);
  });

  it("removes repeated pitch classes in the fallback", () => {
    expect(voiceLead(null, [0, 12, 4, 7], 60, 64)).toEqual([60, 64, 67]);
  });
});

describe("voiceLead round 2", () => {
  it("finishes 12-note chords quickly and correctly", () => {
    const chromatic = Array.from({ length: 12 }, (_, i) => i);
    const previous = chromatic.map((p) => 60 + p);
    const start = performance.now();
    expect(voiceLead(previous, chromatic, 48, 72)).toEqual(previous);
    // Fewer previous voices than chord voices, and more.
    // Six voices on 60..65: the cluster on 57..68 leaves three voices over on
    // each side (cost 12), less than 60..71 leaves above (cost 21).
    expect(voiceLead(previous.slice(0, 6), chromatic, 48, 72)).toEqual(
      chromatic.map((p) => 57 + p),
    );
    expect(voiceLead(previous, [0, 4, 7], 48, 72)).toHaveLength(3);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("reads pitch classes in any order", () => {
    expect(voiceLead([60, 64, 67], [9, 4, 0], 55, 76)).toEqual([60, 64, 69]);
  });
});

describe("snapping compares the unrounded note", () => {
  it("picks the nearer scale note for a fractional input", () => {
    expect(snapToScale(60, SCALES.ionian, 61.4)).toBe(62);
    expect(snapToScale(60, SCALES.ionian, 61.6)).toBe(62);
    // An exact tie still goes down.
    expect(snapToScale(60, SCALES.ionian, 61)).toBe(60);
    expect(snapToScale(60, SCALES.ionian, 60.4)).toBe(60);
  });
});

describe("voiceMovement", () => {
  it("matches a brute-force pairing for unequal voice counts", () => {
    const cases: [number[], number[]][] = [
      [
        [60, 64, 67],
        [48, 52, 55, 58],
      ],
      [
        [50, 62, 63, 71],
        [60, 67],
      ],
      [[55], [43, 59, 62, 74]],
      [
        [60, 61, 62, 63, 64],
        [48, 72],
      ],
    ];
    for (const [from, to] of cases) {
      const [small, large] = from.length <= to.length ? [from, to] : [to, from];
      let best = Infinity;
      for (const order of permutations(large)) {
        const paired = order.slice(0, small.length);
        let cost = paired.reduce((s, n, i) => s + Math.abs(n - small[i]!), 0);
        for (const n of order.slice(small.length))
          cost += Math.min(...small.map((s) => Math.abs(n - s)));
        best = Math.min(best, cost);
      }
      expect(voiceMovement(from, to), `${from} / ${to}`).toBe(best);
    }
  });
});
