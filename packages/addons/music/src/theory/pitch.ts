import { finite } from "../core/score.js";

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
 * the frequency between semitones.
 */
export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Fractional MIDI note of a frequency in hertz. */
export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440);
}

/** Playback-rate ratio that shifts a sound by `semitones`. */
export function semitoneRatio(semitones: number): number {
  return Math.pow(2, semitones / 12);
}

/** Pitch class, 0 (C) to 11 (B), of a MIDI note. Negative notes wrap. */
export function pitchClass(midi: number): number {
  return ((Math.round(midi) % 12) + 12) % 12;
}

/** Scientific pitch name of a MIDI note with sharps: 60 is `"C4"`, 66 `"F#4"`. */
export function noteName(midi: number): string {
  const m = Math.round(midi);
  return `${SHARP_NAMES[pitchClass(m)]}${Math.floor(m / 12) - 1}`;
}

/**
 * MIDI note of a scientific pitch name: `"C4"` is 60, `"F#3"` 54, `"Bb2"` 46.
 * Accepts one or two sharps (`#`) or flats (`b`) and a signed octave. Throws
 * on any other text.
 */
export function noteToMidi(name: string): number {
  const match = NOTE_PATTERN.exec(name);
  if (!match)
    throw new Error(
      `noteToMidi: expected a note name such as "C4", "F#3" or "Bb2", got "${name}".`,
    );
  const letter = match[1]!.toUpperCase();
  const accidental = match[2] ?? "";
  const shift = accidental.startsWith("#")
    ? accidental.length
    : -accidental.length;
  const octave = Number(match[3]);
  return (octave + 1) * 12 + NATURALS[letter]! + shift;
}

/**
 * Move `midi` by whole octaves into `[low, high]`. When the range is narrower
 * than an octave and holds no note of that pitch class, the result is the
 * first one above `low`.
 */
export function fitToRange(midi: number, low: number, high: number): number {
  finite("fitToRange.midi", midi, -Number.MAX_VALUE);
  finite("fitToRange.low", low, -Number.MAX_VALUE);
  finite("fitToRange.high", high, low);
  let m = midi;
  if (m < low) m += 12 * Math.ceil((low - m) / 12);
  if (m > high) m -= 12 * Math.ceil((m - high) / 12);
  if (m < low) m += 12;
  return m;
}

/** The lowest note at or above `low` with pitch class `pc`. */
export function pitchClassAtOrAbove(pc: number, low: number): number {
  const base = low - pitchClass(low) + pitchClass(pc);
  return base < low ? base + 12 : base;
}

/**
 * The note nearest `midi` whose pitch class is in `pitchClasses`. Ties go
 * down. Pass a chord as MIDI notes or pitch classes to find its nearest
 * chord tone. Throws when `pitchClasses` is empty.
 */
export function nearestPitchClass(
  midi: number,
  pitchClasses: readonly number[],
): number {
  if (pitchClasses.length === 0)
    throw new Error("nearestPitchClass: pitchClasses must not be empty.");
  finite("nearestPitchClass.midi", midi, -Number.MAX_VALUE);
  const classes = pitchClasses.map(pitchClass);
  const m = Math.round(midi);
  for (let d = 0; d < 12; d++) {
    if (classes.includes(pitchClass(m - d))) return m - d;
    if (classes.includes(pitchClass(m + d))) return m + d;
  }
  return m;
}

/**
 * The smallest transposition, from -6 to +5 semitones, that moves music in
 * the key with pitch class `fromKey` into the key with pitch class `toKey`.
 */
export function nearestTransposition(fromKey: number, toKey: number): number {
  const d = pitchClass(toKey - fromKey);
  return d > 5 ? d - 12 : d;
}
