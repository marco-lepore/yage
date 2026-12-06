import {
  fail,
  finiteNumber,
  notEmpty,
  range,
  wholeNumber,
  wholeNumbers,
} from "./guard.js";
import { atOrAbove, fit, pc } from "./pitch.js";

/**
 * A scale: ascending semitone offsets from its tonic inside one octave,
 * starting at 0 and ending at 11 or below. Dorian is `[0, 2, 3, 5, 7, 9, 10]`.
 */
export type Scale = readonly number[];

/** A tonic MIDI note (any octave) and the scale built on it. */
export interface Tonality {
  readonly tonic: number;
  readonly scale: Scale;
}

/** The seven church modes, harmonic minor and the two common pentatonic scales. */
export const SCALES = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  majorPentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
} as const satisfies Record<string, Scale>;

/** Name of a scale in `SCALES`. */
export type ScaleName = keyof typeof SCALES;

/** Throws unless `scale` starts at 0 and holds ascending whole numbers up to 11. */
export function checkScale(name: string, scale: Scale): void {
  notEmpty(name, scale);
  let last = -1;
  for (const step of scale) {
    if (!Number.isInteger(step) || step <= last || step > 11)
      throw fail(
        name,
        "ascending whole semitones from 0 to 11",
        `[${scale.join(", ")}]`,
      );
    last = step;
  }
  if (scale[0] !== 0)
    throw fail(
      name,
      "a scale that starts at 0, its tonic",
      `[${scale.join(", ")}]`,
    );
}

/** Checks a tonic and scale under `fn`'s name. */
export function checkTonality(fn: string, tonic: number, scale: Scale): void {
  wholeNumber(`${fn}.tonic`, tonic);
  checkScale(`${fn}.scale`, scale);
}

/** Unchecked `degreeToMidi`. */
export function degreeAt(tonic: number, scale: Scale, degree: number): number {
  const n = scale.length;
  const octave = Math.floor(degree / n);
  return tonic + 12 * octave + scale[degree - octave * n]!;
}

/** Unchecked `midiToDegree`. */
export function degreeOfNote(
  tonic: number,
  scale: Scale,
  midi: number,
): number | null {
  const rel = Math.round(midi) - tonic;
  const octave = Math.floor(rel / 12);
  const index = scale.indexOf(rel - octave * 12);
  return index < 0 ? null : octave * scale.length + index;
}

/** Unchecked `snapToScale`. */
export function snap(tonic: number, scale: Scale, midi: number): number {
  const m = Math.round(midi);
  for (let d = 0; d < 12; d++) {
    if (scale.includes(pc(m - d - tonic))) return m - d;
    if (scale.includes(pc(m + d - tonic))) return m + d;
  }
  return m;
}

/** Unchecked `stepInScale`. */
export function step(
  tonic: number,
  scale: Scale,
  midi: number,
  steps: number,
): number {
  const degree = degreeOfNote(tonic, scale, snap(tonic, scale, midi)) ?? 0;
  return degreeAt(tonic, scale, degree + steps);
}

/**
 * MIDI note of a scale degree. Degrees count from 0, the tonic; higher
 * degrees climb into later octaves and negative degrees go below the tonic.
 */
export function degreeToMidi(
  tonic: number,
  scale: Scale,
  degree: number,
): number {
  checkTonality("degreeToMidi", tonic, scale);
  wholeNumber("degreeToMidi.degree", degree);
  return degreeAt(tonic, scale, degree);
}

/** True when `midi` (rounded), in any octave, belongs to the scale on `tonic`. */
export function inScale(tonic: number, scale: Scale, midi: number): boolean {
  checkTonality("inScale", tonic, scale);
  finiteNumber("inScale.midi", midi);
  return scale.includes(pc(midi - tonic));
}

/**
 * Scale degree of `midi` (rounded), counted from `tonic` the way
 * `degreeToMidi` counts, or `null` when the note is not in the scale.
 */
export function midiToDegree(
  tonic: number,
  scale: Scale,
  midi: number,
): number | null {
  checkTonality("midiToDegree", tonic, scale);
  finiteNumber("midiToDegree.midi", midi);
  return degreeOfNote(tonic, scale, midi);
}

/** The scale note nearest `midi` (rounded). Ties go down. */
export function snapToScale(tonic: number, scale: Scale, midi: number): number {
  checkTonality("snapToScale", tonic, scale);
  finiteNumber("snapToScale.midi", midi);
  return snap(tonic, scale, midi);
}

/**
 * Move `midi` by `steps` scale steps, up when positive. The note snaps into
 * the scale first.
 */
export function stepInScale(
  tonic: number,
  scale: Scale,
  midi: number,
  steps: number,
): number {
  checkTonality("stepInScale", tonic, scale);
  finiteNumber("stepInScale.midi", midi);
  wholeNumber("stepInScale.steps", steps);
  return step(tonic, scale, midi, steps);
}

/**
 * The chord on a scale degree (counted from 0), stacked in scale thirds:
 * root, third and fifth, plus the seventh when `size` is 4. MIDI notes,
 * ascending, root first.
 */
export function chordOnDegree(
  tonic: number,
  scale: Scale,
  degree: number,
  size = 3,
): number[] {
  checkTonality("chordOnDegree", tonic, scale);
  wholeNumber("chordOnDegree.degree", degree);
  if (!Number.isInteger(size) || size < 1)
    throw fail("chordOnDegree.size", "a whole number of at least 1", size);
  const out: number[] = [];
  for (let i = 0; i < size; i++)
    out.push(degreeAt(tonic, scale, degree + 2 * i));
  return out;
}

/** Unchecked `chordPitchClasses`. */
export function distinctClasses(chord: readonly number[]): number[] {
  const out: number[] = [];
  for (const note of chord) {
    const p = pc(note);
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

/** Distinct pitch classes of a chord of whole-number notes, in the chord's order. */
export function chordPitchClasses(chord: readonly number[]): number[] {
  wholeNumbers("chordPitchClasses.chord", chord);
  return distinctClasses(chord);
}

/**
 * Total movement of the cheapest one-to-one pairing between two sets of
 * voices. When one set has more voices, each voice left over costs its
 * distance to the nearest voice of the other set, as if it doubled one.
 */
export function voiceMovement(
  from: readonly number[],
  to: readonly number[],
): number {
  if (from.length === 0 || to.length === 0) return 0;
  const [small, large] = from.length <= to.length ? [from, to] : [to, from];
  const used = new Array<boolean>(large.length).fill(false);
  let best = Infinity;
  const search = (i: number, cost: number): void => {
    if (cost >= best) return;
    if (i === small.length) {
      let total = cost;
      for (let j = 0; j < large.length; j++) {
        if (used[j]) continue;
        let d = Infinity;
        for (const s of small) d = Math.min(d, Math.abs(large[j]! - s));
        total += d;
      }
      best = Math.min(best, total);
      return;
    }
    for (let j = 0; j < large.length; j++) {
      if (used[j]) continue;
      used[j] = true;
      search(i + 1, cost + Math.abs(small[i]! - large[j]!));
      used[j] = false;
    }
  };
  search(0, 0);
  return best;
}

function centre(voicing: readonly number[]): number {
  return voicing.reduce((a, b) => a + b, 0) / voicing.length;
}

/**
 * The close-position voicing of `pitchClasses` inside `[low, high]` that
 * moves least from `previous`: the smallest total distance over a one-to-one
 * pairing of the voices. With unequal voice counts, a voice left over costs
 * its distance to the nearest voice of the other chord. Ties, and the case
 * with no previous voicing, go to the voicing centred nearest the middle of
 * the range. When no close voicing fits, each distinct pitch class is placed
 * on its own: the first one at or above `low`, moved into the range like
 * `fitToRange`.
 */
export function voiceLead(
  previous: readonly number[] | null,
  pitchClasses: readonly number[],
  low: number,
  high: number,
): number[] {
  if (previous) wholeNumbers("voiceLead.previous", previous);
  notEmpty("voiceLead.pitchClasses", pitchClasses);
  wholeNumbers("voiceLead.pitchClasses", pitchClasses);
  range("voiceLead", low, high);
  const pcs = distinctClasses(pitchClasses);
  const n = pcs.length;
  const candidates: number[][] = [];
  for (let inversion = 0; inversion < n; inversion++) {
    for (let base = atOrAbove(pcs[inversion]!, low); base <= high; base += 12) {
      const voicing = [base];
      let last = base;
      for (let k = 1; k < n; k++) {
        last = atOrAbove(pcs[(inversion + k) % n]!, last + 1);
        voicing.push(last);
      }
      if (last <= high) candidates.push(voicing);
    }
  }
  if (candidates.length === 0)
    return pcs
      .map((p) => fit(atOrAbove(p, low), low, high))
      .sort((a, b) => a - b);
  const mid = (low + high) / 2;
  let best = candidates[0]!;
  let bestCost = Infinity;
  let bestPull = Infinity;
  for (const candidate of candidates) {
    const cost =
      previous && previous.length > 0 ? voiceMovement(previous, candidate) : 0;
    const pull = Math.abs(centre(candidate) - mid);
    if (cost < bestCost || (cost === bestCost && pull < bestPull)) {
      best = candidate;
      bestCost = cost;
      bestPull = pull;
    }
  }
  return best;
}
