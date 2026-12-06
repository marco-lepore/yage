import { fail, wholeNumber } from "./guard.js";
import { SCALES, degreeAt, type Scale, type Tonality } from "./scales.js";

/**
 * Chords built only from the major pentatonic scale, as semitones above its
 * key. The first note is the chord root. No two notes of a chord sit a
 * semitone apart, and neither do any two notes of the scale, so a melody or a
 * sound effect on the same scale never clashes with these chords.
 */
export const PENTATONIC_CHORDS = {
  /** 1 3 5: the major triad on the key. */
  I: [0, 4, 7],
  /** 1 3 6: the major triad with the sixth in place of the fifth. */
  I6no5: [0, 4, 9],
  /** 6 1 3: the minor triad on the sixth. */
  vi: [9, 12, 16],
  /** 5 6 2: a suspended second on the fifth. */
  Vsus2: [7, 9, 14],
  /** 5 1 2: a suspended fourth on the fifth. */
  Vsus4: [7, 12, 14],
  /** 2 5 6: a suspended fourth on the second. */
  IIsus4: [2, 7, 9],
  /** 3 6 2: stacked fourths on the third. */
  IIIquartal: [4, 9, 14],
} as const satisfies Record<string, readonly number[]>;

/** Name of a chord in `PENTATONIC_CHORDS`. */
export type PentatonicChordName = keyof typeof PENTATONIC_CHORDS;

function checkModeDegree(name: string, degree: number): void {
  if (!Number.isInteger(degree) || degree < 0 || degree > 4)
    throw fail(name, "a whole number from 0 to 4", degree);
}

function rotation(degree: number): Scale {
  const major = SCALES.majorPentatonic;
  const start = major[degree]!;
  return major.map((s) => (s - start + 12) % 12).sort((a, b) => a - b);
}

/**
 * The scale of the pentatonic mode that starts on `degree` (0 to 4) of the
 * major pentatonic scale. Degree 0 is the major pentatonic scale itself and
 * degree 4, the major scale's sixth, gives the minor pentatonic scale. All
 * five modes share the same five notes.
 */
export function pentatonicScale(degree: number): Scale {
  checkModeDegree("pentatonicScale.degree", degree);
  return rotation(degree);
}

/**
 * The tonic and scale of the pentatonic mode on `degree` of the major
 * pentatonic scale on `key`. `key` is a whole-number MIDI note; its octave
 * sets the tonic's octave. `pentatonicMode(62, 4)` is B minor pentatonic, the
 * mode of D major pentatonic that starts on its sixth.
 */
export function pentatonicMode(key: number, degree: number): Tonality {
  wholeNumber("pentatonicMode.key", key);
  checkModeDegree("pentatonicMode.degree", degree);
  return {
    tonic: key + SCALES.majorPentatonic[degree]!,
    scale: rotation(degree),
  };
}

/**
 * Note `degree` (counted from 0) of the major pentatonic scale on `key`, a
 * whole-number MIDI note. Degrees climb into later octaves and negative
 * degrees go below the key.
 */
export function pentatonicNote(key: number, degree: number): number {
  wholeNumber("pentatonicNote.key", key);
  wholeNumber("pentatonicNote.degree", degree);
  return degreeAt(key, SCALES.majorPentatonic, degree);
}

/**
 * A chord from `PENTATONIC_CHORDS` over `key` (a whole-number MIDI note), as
 * ascending MIDI notes with the root first.
 */
export function pentatonicChord(
  key: number,
  name: PentatonicChordName,
): number[] {
  wholeNumber("pentatonicChord.key", key);
  if (!Object.hasOwn(PENTATONIC_CHORDS, name))
    throw fail(
      "pentatonicChord.name",
      `one of ${Object.keys(PENTATONIC_CHORDS).join(", ")}`,
      `"${String(name)}"`,
    );
  return PENTATONIC_CHORDS[name].map((s) => key + s);
}
