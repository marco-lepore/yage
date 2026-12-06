import {
  fail,
  finiteNumber,
  notEmpty,
  range,
  wholeNumber,
  wholeNumbers,
} from "./guard.js";

const SHARP_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

const NATURALS: Readonly<Record<string, number>> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const NOTE_PATTERN = /^([A-Ga-g])(#{1,2}|b{1,2})?(-?\d+)$/;

/**
 * Frequency in hertz of a MIDI note. A4 (69) is 440 Hz. Fractional notes give
 * the frequency between semitones. This conversion is not checked: a
 * non-finite note gives a non-finite frequency.
 */
export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Fractional MIDI note of a frequency in hertz. Throws unless `hz` is finite and above 0. */
export function hzToMidi(hz: number): number {
  if (!Number.isFinite(hz) || hz <= 0)
    throw fail("hzToMidi.hz", "finite and greater than 0", hz);
  return 69 + 12 * Math.log2(hz / 440);
}

/**
 * Playback-rate ratio that shifts a sound by `semitones`. This conversion is
 * not checked: non-finite input gives a non-finite ratio.
 */
export function semitoneRatio(semitones: number): number {
  return Math.pow(2, semitones / 12);
}

/** Pitch class, 0 (C) to 11 (B). Rounds `midi` to the nearest note; negative notes wrap. */
export function pitchClass(midi: number): number {
  finiteNumber("pitchClass.midi", midi);
  return pc(midi);
}

/** Unchecked pitch class for callers that validated their input. */
export function pc(midi: number): number {
  return ((Math.round(midi) % 12) + 12) % 12;
}

/** Scientific pitch name with sharps, of `midi` rounded: 60 is `"C4"`, 66 `"F#4"`. */
export function noteName(midi: number): string {
  finiteNumber("noteName.midi", midi);
  const m = Math.round(midi);
  return `${SHARP_NAMES[pc(m)]}${Math.floor(m / 12) - 1}`;
}

/**
 * MIDI note of a scientific pitch name: `"C4"` is 60, `"F#3"` 54, `"Bb2"` 46.
 * Accepts one or two sharps (`#`) or flats (`b`) and a signed octave. Throws
 * on any other text.
 */
export function noteToMidi(name: string): number {
  const match = NOTE_PATTERN.exec(name);
  if (!match)
    throw fail(
      "noteToMidi.name",
      'a note name such as "C4", "F#3" or "Bb2"',
      `"${name}"`,
    );
  const letter = match[1]!.toUpperCase();
  const accidental = match[2] ?? "";
  const shift = accidental.startsWith("#")
    ? accidental.length
    : -accidental.length;
  return (Number(match[3]) + 1) * 12 + NATURALS[letter]! + shift;
}

/** Unchecked `fitToRange`. */
export function fit(midi: number, low: number, high: number): number {
  let m = midi;
  if (m < low) m += 12 * Math.ceil((low - m) / 12);
  if (m > high) m -= 12 * Math.ceil((m - high) / 12);
  if (m < low) m += 12;
  return m;
}

/**
 * Move the whole-number note `midi` by octaves into `[low, high]`. When the
 * range is narrower than an octave and holds no note of that pitch class,
 * the result is the first one above `low`.
 */
export function fitToRange(midi: number, low: number, high: number): number {
  wholeNumber("fitToRange.midi", midi);
  range("fitToRange", low, high);
  return fit(midi, low, high);
}

/** Unchecked `pitchClassAtOrAbove`. */
export function atOrAbove(pitch: number, low: number): number {
  const floor = Math.ceil(low);
  const base = floor - pc(floor) + pc(pitch);
  return base < floor ? base + 12 : base;
}

/** The lowest note at or above `low` with the pitch class of `pc`. */
export function pitchClassAtOrAbove(pc: number, low: number): number {
  wholeNumber("pitchClassAtOrAbove.pc", pc);
  finiteNumber("pitchClassAtOrAbove.low", low);
  return atOrAbove(pc, low);
}

/** Unchecked `nearestPitchClass`. */
export function nearest(midi: number, pitchClasses: readonly number[]): number {
  const classes = pitchClasses.map(pc);
  const base = Math.floor(midi);
  let best = base;
  let bestDistance = Infinity;
  // Ascending, so an exact tie keeps the lower note.
  for (let n = base - 12; n <= base + 13; n++) {
    if (!classes.includes(pc(n))) continue;
    const distance = Math.abs(n - midi);
    if (distance < bestDistance) {
      best = n;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * The note nearest `midi` whose pitch class is in `pitchClasses`, measured
 * from `midi` itself, so 61.4 is nearer 62 than 60. Exact ties go down.
 * Pass a chord as MIDI notes or pitch classes to find its nearest chord
 * tone.
 */
export function nearestPitchClass(
  midi: number,
  pitchClasses: readonly number[],
): number {
  finiteNumber("nearestPitchClass.midi", midi);
  notEmpty("nearestPitchClass.pitchClasses", pitchClasses);
  wholeNumbers("nearestPitchClass.pitchClasses", pitchClasses);
  return nearest(midi, pitchClasses);
}

/**
 * The smallest transposition, from -6 to +5 semitones, that moves music in
 * the key with pitch class `fromKey` into the key with pitch class `toKey`.
 */
export function nearestTransposition(fromKey: number, toKey: number): number {
  wholeNumber("nearestTransposition.fromKey", fromKey);
  wholeNumber("nearestTransposition.toKey", toKey);
  const d = pc(toKey - fromKey);
  return d > 5 ? d - 12 : d;
}
