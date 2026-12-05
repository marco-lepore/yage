import { finite } from "../core/score.js";
import { fitToRange, pitchClass } from "./pitch.js";
import { snapToScale, stepInScale, type Tonality } from "./scales.js";

/** Options shared by the pattern parsers. */
export interface PatternOptions {
  /** Quarter-note beats per character. Default 0.25, a sixteenth note. */
  stepBeats?: number;
}

/** Velocities of `parseHits` characters: `-` ghost, `x` normal, `X` accent. */
export const HIT_VELOCITIES = {
  ghost: 0.35,
  normal: 0.65,
  accent: 0.95,
} as const;

/** One onset from `parseHits`. */
export interface PatternHit {
  /** Character index in the pattern. */
  readonly step: number;
  /** Quarter-note beats from the pattern start. */
  readonly beat: number;
  /** Linear gain, 0..1, from `HIT_VELOCITIES`. */
  readonly velocity: number;
}

/** One held note from `parseRhythm`. */
export interface PatternNote {
  readonly step: number;
  readonly beat: number;
  /** Length in characters. */
  readonly steps: number;
  /** Length in quarter-note beats. */
  readonly duration: number;
}

/**
 * Bass tone letters for `parseChordTones`. Upper case is accented, lower case
 * is not.
 *
 * - `R` the chord root
 * - `T` the chord's second tone (the third of a triad)
 * - `F` the chord's third tone (the fifth of a triad)
 * - `O` the root an octave up
 * - `L` the third tone an octave down
 * - `S` the sixth above the root
 * - `N` the scale step below the root
 * - `A` an approach: one scale step before the next chord's root
 */
export type ChordToneCode = "R" | "T" | "F" | "O" | "L" | "S" | "N" | "A";

/** One note from `parseChordTones`. It lasts until the next letter. */
export interface ChordToneHit extends PatternNote {
  readonly tone: ChordToneCode;
  readonly accent: boolean;
}

const TONE_CODES = new Set<string>(["R", "T", "F", "O", "L", "S", "N", "A"]);

function stepBeatsOf(context: string, options: PatternOptions | undefined) {
  const stepBeats = options?.stepBeats ?? 0.25;
  finite(`${context}.stepBeats`, stepBeats, Number.MIN_VALUE);
  return stepBeats;
}

function unexpected(
  context: string,
  pattern: string,
  index: number,
  allowed: string,
): Error {
  return new Error(
    `${context}: unexpected "${pattern[index]}" at ${index} in "${pattern}"; use ${allowed}.`,
  );
}

/**
 * Drum hits from a pattern string, one character per step: `.` rest, `-`
 * ghost, `x` normal, `X` accent. `"X...x...-...x..."` is one 4/4 bar of
 * sixteenths. Throws on any other character.
 */
export function parseHits(
  pattern: string,
  options?: PatternOptions,
): PatternHit[] {
  const stepBeats = stepBeatsOf("parseHits", options);
  const out: PatternHit[] = [];
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    let velocity: number;
    if (c === ".") continue;
    else if (c === "-") velocity = HIT_VELOCITIES.ghost;
    else if (c === "x") velocity = HIT_VELOCITIES.normal;
    else if (c === "X") velocity = HIT_VELOCITIES.accent;
    else throw unexpected("parseHits", pattern, i, `".", "-", "x" or "X"`);
    out.push({ step: i, beat: i * stepBeats, velocity });
  }
  return out;
}

/**
 * Note onsets and lengths from a pattern string: `x` starts a note, `_` holds
 * the note before it, `.` rests. `"x_x.x___"` is three notes of two, one and
 * four steps. Throws on any other character or on a `_` with no note to hold.
 */
export function parseRhythm(
  pattern: string,
  options?: PatternOptions,
): PatternNote[] {
  const stepBeats = stepBeatsOf("parseRhythm", options);
  const out: PatternNote[] = [];
  let start = -1;
  const close = (end: number): void => {
    if (start < 0) return;
    const steps = end - start;
    out.push({
      step: start,
      beat: start * stepBeats,
      steps,
      duration: steps * stepBeats,
    });
    start = -1;
  };
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "x") {
      close(i);
      start = i;
    } else if (c === "_") {
      if (start < 0)
        throw new Error(
          `parseRhythm: "_" at ${i} in "${pattern}" has no note to hold.`,
        );
    } else if (c === ".") {
      close(i);
    } else {
      throw unexpected("parseRhythm", pattern, i, `"x", "_" or "."`);
    }
  }
  close(pattern.length);
  return out;
}

/**
 * Bass notes from a pattern string of `ChordToneCode` letters and `.` rests.
 * Each note lasts until the next letter or the pattern end.
 * `"R.......f.....A."` is an accented root, an unaccented fifth and an
 * accented approach. Resolve each tone to a MIDI note with `chordToneNote`.
 */
export function parseChordTones(
  pattern: string,
  options?: PatternOptions,
): ChordToneHit[] {
  const stepBeats = stepBeatsOf("parseChordTones", options);
  const raw: { step: number; tone: ChordToneCode; accent: boolean }[] = [];
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === ".") continue;
    const upper = c.toUpperCase();
    if (!TONE_CODES.has(upper))
      throw unexpected(
        "parseChordTones",
        pattern,
        i,
        `"." or one of R T F O L S N A`,
      );
    raw.push({ step: i, tone: upper as ChordToneCode, accent: c === upper });
  }
  return raw.map((hit, k) => {
    const steps = (raw[k + 1]?.step ?? pattern.length) - hit.step;
    return {
      ...hit,
      beat: hit.step * stepBeats,
      steps,
      duration: steps * stepBeats,
    };
  });
}

/** What `chordToneNote` needs to turn a tone letter into a MIDI note. */
export interface ChordToneContext {
  /** The sounding chord as MIDI notes or pitch classes, root first. */
  readonly chord: readonly number[];
  /** Lowest MIDI note of the bass range. */
  readonly low: number;
  /** Highest MIDI note of the bass range. */
  readonly high: number;
  /** The next chord, root first. `A` approaches its root; without it `A` is the root. */
  readonly next?: readonly number[] | undefined;
  /**
   * The key's tonic and scale, for `S`, `N` and `A`. Without it `S` is nine
   * semitones above the root and `N` and `A` move by a whole step.
   */
  readonly tonality?: Tonality | undefined;
}

function stepFrom(
  midi: number,
  steps: number,
  tonality: Tonality | undefined,
): number {
  return tonality
    ? stepInScale(tonality.tonic, tonality.scale, midi, steps)
    : midi + 2 * steps;
}

/**
 * The MIDI note for a bass tone letter over a chord, inside `[low, high]`.
 * The root is the chord's first note moved into the range; every other tone
 * is placed from it and then moved by octaves into the range.
 */
export function chordToneNote(
  tone: ChordToneCode,
  context: ChordToneContext,
): number {
  const { chord, low, high, next, tonality } = context;
  if (chord.length === 0)
    throw new Error("chordToneNote: chord must not be empty.");
  const rootNote = chord[0]!;
  const root = fitToRange(rootNote, low, high);
  const third = root + pitchClass((chord[1] ?? rootNote + 4) - rootNote);
  const fifth = root + (pitchClass((chord[2] ?? rootNote + 7) - rootNote) || 7);
  let note: number;
  switch (tone) {
    case "R":
      note = root;
      break;
    case "T":
      note = third;
      break;
    case "F":
      note = fifth;
      break;
    case "O":
      note = root + 12;
      break;
    case "L":
      note = fifth - 12;
      break;
    case "S":
      note = tonality
        ? snapToScale(tonality.tonic, tonality.scale, root + 9)
        : root + 9;
      break;
    case "N":
      note = stepFrom(root, -1, tonality);
      break;
    case "A": {
      if (!next || next.length === 0) {
        note = root;
        break;
      }
      const target = fitToRange(next[0]!, root - 6, root + 6);
      note = stepFrom(target, target > root ? -1 : 1, tonality);
      break;
    }
    default:
      throw new Error(`chordToneNote: unknown tone "${String(tone)}".`);
  }
  return fitToRange(note, low, high);
}
