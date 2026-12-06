import { fail, notEmpty, range, wholeNumbers } from "./guard.js";
import { fit, pc } from "./pitch.js";
import {
  checkTonality,
  distinctClasses,
  snap,
  step,
  type Tonality,
} from "./scales.js";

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
 * Bass tone letters for `parseBassTones`. Upper case is accented, lower case
 * is not.
 *
 * - `R` the chord root
 * - `T` the chord's third
 * - `F` the chord's fifth
 * - `O` the root an octave up
 * - `L` the fifth an octave down
 * - `S` the sixth above the root
 * - `N` the scale step below the root
 * - `A` an approach: one scale step before the next chord's root
 */
export type BassToneCode = "R" | "T" | "F" | "O" | "L" | "S" | "N" | "A";

/** One note from `parseBassTones`. It lasts until the next letter. */
export interface BassToneHit extends PatternNote {
  readonly tone: BassToneCode;
  readonly accent: boolean;
}

/** Semitones above the root that count as the chord's third, preferred first. */
const THIRDS = [4, 3] as const;
/** Semitones above the root that count as the chord's fifth, preferred first. */
const FIFTHS = [7, 6, 8] as const;

const TONE_CODES = new Set<string>(["R", "T", "F", "O", "L", "S", "N", "A"]);

function stepBeatsOf(fn: string, options: PatternOptions | undefined): number {
  const stepBeats = options?.stepBeats ?? 0.25;
  if (!Number.isFinite(stepBeats) || stepBeats <= 0)
    throw fail(`${fn}.stepBeats`, "finite and greater than 0", stepBeats);
  return stepBeats;
}

function unexpected(
  fn: string,
  pattern: string,
  index: number,
  allowed: string,
): Error {
  return new Error(
    `${fn}.pattern: unexpected "${pattern[index]}" at ${index} in "${pattern}"; use ${allowed}.`,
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
          `parseRhythm.pattern: "_" at ${i} in "${pattern}" must follow a note to hold.`,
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
 * Bass notes from a pattern string of `BassToneCode` letters and `.` rests.
 * Each note lasts until the next letter or the pattern end.
 * `"R.......f.....A."` is an accented root, an unaccented fifth and an
 * accented approach. Turn each tone into a MIDI note with `bassToneNote`.
 */
export function parseBassTones(
  pattern: string,
  options?: PatternOptions,
): BassToneHit[] {
  const stepBeats = stepBeatsOf("parseBassTones", options);
  const raw: { step: number; tone: BassToneCode; accent: boolean }[] = [];
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === ".") continue;
    const upper = c.toUpperCase();
    if (!TONE_CODES.has(upper))
      throw unexpected(
        "parseBassTones",
        pattern,
        i,
        `"." or one of R T F O L S N A`,
      );
    raw.push({ step: i, tone: upper as BassToneCode, accent: c === upper });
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

/** What `bassToneNote` needs to turn a tone letter into a MIDI note. */
export interface BassToneContext {
  /** The sounding chord as whole-number MIDI notes or pitch classes, root first. */
  readonly chord: readonly number[];
  /** Lowest MIDI note of the bass range. */
  readonly low: number;
  /** Highest MIDI note of the bass range. */
  readonly high: number;
  /** The next chord, root first. `A` approaches its root; without it `A` is the root. */
  readonly next?: readonly number[] | undefined;
  /**
   * The key's tonic and scale. `S`, `N` and `A` move by its steps, and a
   * chord without a third or a fifth takes it from the scale: two or four
   * scale steps above the root. Without a tonality, `S` is nine semitones
   * above the root, `N` and `A` move by a whole step, and a missing third or
   * fifth is a major third (4 semitones) or a perfect fifth (7) above the
   * root.
   */
  readonly tonality?: Tonality | undefined;
}

function stepFrom(
  midi: number,
  steps: number,
  tonality: Tonality | undefined,
): number {
  return tonality
    ? step(tonality.tonic, tonality.scale, midi, steps)
    : midi + 2 * steps;
}

/**
 * The MIDI note for a bass tone letter over a chord, inside `[low, high]`.
 * The root is the chord's first note moved into the range. `T` is the chord
 * tone a major or minor third above the root, and `F` the tone a perfect,
 * diminished or augmented fifth above it. A chord without one (a power
 * chord, a suspended chord, a single note) takes it from `tonality`, two or
 * four scale steps above the root, or else uses a major third or a perfect
 * fifth. Every tone is then moved by octaves into the range.
 */
export function bassToneNote(
  tone: BassToneCode,
  context: BassToneContext,
): number {
  const { chord, low, high, next, tonality } = context;
  notEmpty("bassToneNote.chord", chord);
  wholeNumbers("bassToneNote.chord", chord);
  range("bassToneNote", low, high);
  if (next) wholeNumbers("bassToneNote.next", next);
  if (tonality)
    checkTonality("bassToneNote.tonality", tonality.tonic, tonality.scale);
  const root = fit(chord[0]!, low, high);
  const intervals = distinctClasses(chord).map((p) => pc(p - root));
  const above = (
    accepted: readonly number[],
    scaleSteps: number,
    semitones: number,
  ): number => {
    for (const interval of accepted)
      if (intervals.includes(interval)) return root + interval;
    return tonality
      ? step(tonality.tonic, tonality.scale, root, scaleSteps)
      : root + semitones;
  };
  const third = (): number => above(THIRDS, 2, 4);
  const fifth = (): number => above(FIFTHS, 4, 7);
  let note: number;
  switch (tone) {
    case "R":
      note = root;
      break;
    case "T":
      note = third();
      break;
    case "F":
      note = fifth();
      break;
    case "O":
      note = root + 12;
      break;
    case "L":
      note = fifth() - 12;
      break;
    case "S":
      note = tonality
        ? snap(tonality.tonic, tonality.scale, root + 9)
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
      const target = fit(next[0]!, root - 6, root + 6);
      note = stepFrom(target, target > root ? -1 : 1, tonality);
      break;
    }
    default:
      throw fail(
        "bassToneNote.tone",
        "one of R T F O L S N A",
        `"${String(tone)}"`,
      );
  }
  return fit(note, low, high);
}
