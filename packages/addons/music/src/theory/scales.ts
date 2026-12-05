import { finite } from "../core/score.js";
import { fitToRange, pitchClass, pitchClassAtOrAbove } from "./pitch.js";

/**
 * A scale: ascending semitone offsets from its tonic inside one octave, from
 * 0 to 11. Dorian is `[0, 2, 3, 5, 7, 9, 10]`.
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

/** Throws unless `scale` holds ascending whole numbers from 0 to 11. */
export function checkScale(context: string, scale: Scale): void {
  if (scale.length === 0)
    throw new Error(`${context}: scale must not be empty.`);
  let last = -1;
  for (const step of scale) {
    if (!Number.isInteger(step) || step <= last || step > 11)
      throw new Error(
        `${context}: scale must hold ascending whole semitones from 0 to 11, got [${scale.join(", ")}].`,
      );
    last = step;
  }
}

function checkDegree(context: string, degree: number): void {
  if (!Number.isInteger(degree))
    throw new Error(
      `${context}: degree must be a whole number, got ${degree}.`,
    );
}

/**
 * MIDI note of a scale degree. Degree 0 is `tonic`; higher degrees climb into
 * later octaves and negative degrees go below the tonic.
 */
export function degreeToMidi(
  tonic: number,
  scale: Scale,
  degree: number,
): number {
  checkScale("degreeToMidi", scale);
  checkDegree("degreeToMidi", degree);
  const n = scale.length;
  const octave = Math.floor(degree / n);
  return tonic + 12 * octave + scale[degree - octave * n]!;
}

/** True when `midi`, in any octave, belongs to the scale on `tonic`. */
export function inScale(tonic: number, scale: Scale, midi: number): boolean {
  checkScale("inScale", scale);
  return scale.includes(pitchClass(midi - tonic));
}

/**
 * Scale degree of `midi`, counted from `tonic` the way `degreeToMidi` counts,
 * or `null` when the note is not in the scale.
 */
export function midiToDegree(
  tonic: number,
  scale: Scale,
  midi: number,
): number | null {
  checkScale("midiToDegree", scale);
  const rel = Math.round(midi) - tonic;
  const octave = Math.floor(rel / 12);
  const index = scale.indexOf(rel - octave * 12);
  return index < 0 ? null : octave * scale.length + index;
}

/** The scale note nearest `midi`. Ties go down. */
export function snapToScale(tonic: number, scale: Scale, midi: number): number {
  checkScale("snapToScale", scale);
  finite("snapToScale.midi", midi, -Number.MAX_VALUE);
  const m = Math.round(midi);
  for (let d = 0; d < 12; d++) {
    if (scale.includes(pitchClass(m - d - tonic))) return m - d;
    if (scale.includes(pitchClass(m + d - tonic))) return m + d;
  }
  return m;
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
  checkDegree("stepInScale", steps);
  const degree =
    midiToDegree(tonic, scale, snapToScale(tonic, scale, midi)) ?? 0;
  return degreeToMidi(tonic, scale, degree + steps);
}

/**
 * The chord on a scale degree, stacked in scale thirds: root, third and fifth,
 * plus the seventh when `size` is 4. MIDI notes, ascending, root first.
 */
export function chordOnDegree(
  tonic: number,
  scale: Scale,
  degree: number,
  size = 3,
): number[] {
  if (!Number.isInteger(size) || size < 1)
    throw new Error(
      `chordOnDegree: size must be a whole number of at least 1, got ${size}.`,
    );
  const out: number[] = [];
  for (let i = 0; i < size; i++)
    out.push(degreeToMidi(tonic, scale, degree + 2 * i));
  return out;
}

/** Distinct pitch classes of a chord, in the chord's order. */
export function chordPitchClasses(chord: readonly number[]): number[] {
  const out: number[] = [];
  for (const note of chord) {
    const pc = pitchClass(note);
    if (!out.includes(pc)) out.push(pc);
  }
  return out;
}

function centre(voicing: readonly number[]): number {
  return voicing.reduce((a, b) => a + b, 0) / voicing.length;
}

/**
 * A close-position voicing of `pitchClasses` inside `[low, high]` that moves
 * least from `previous`: common tones hold, the other voices move by the
 * smallest step. With no previous voicing, it picks the inversion whose
 * centre sits nearest the middle of the range. When no close voicing fits,
 * each pitch class is placed in the range on its own.
 */
export function voiceLead(
  previous: readonly number[] | null,
  pitchClasses: readonly number[],
  low: number,
  high: number,
): number[] {
  if (pitchClasses.length === 0)
    throw new Error("voiceLead: pitchClasses must not be empty.");
  finite("voiceLead.low", low, -Number.MAX_VALUE);
  finite("voiceLead.high", high, low);
  const pcs = pitchClasses.map(pitchClass);
  const n = pcs.length;
  const first = Math.ceil(low);
  const candidates: number[][] = [];
  for (let inversion = 0; inversion < n; inversion++) {
    const bass = pitchClassAtOrAbove(pcs[inversion]!, first);
    for (let base = bass; base <= high; base += 12) {
      const voicing = [base];
      let last = base;
      for (let k = 1; k < n; k++) {
        const pc = pcs[(inversion + k) % n]!;
        last = pitchClassAtOrAbove(pc, last + 1);
        voicing.push(last);
      }
      if (last <= high) candidates.push(voicing);
    }
  }
  if (candidates.length === 0)
    return pcs
      .map((pc) => fitToRange(pitchClassAtOrAbove(pc, first), low, high))
      .sort((a, b) => a - b);
  const mid = (low + high) / 2;
  let best = candidates[0]!;
  let bestCost = Infinity;
  for (const candidate of candidates) {
    let cost: number;
    if (previous && previous.length > 0) {
      cost = 0;
      for (const note of candidate) {
        let d = Infinity;
        for (const p of previous) d = Math.min(d, Math.abs(note - p));
        cost += d;
      }
      // A slight pull to the middle keeps voicings from creeping to an edge.
      cost += 0.05 * Math.abs(centre(candidate) - mid);
    } else {
      cost = Math.abs(centre(candidate) - mid);
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = candidate;
    }
  }
  return best;
}
