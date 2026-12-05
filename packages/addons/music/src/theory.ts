export {
  midiToHz,
  hzToMidi,
  semitoneRatio,
  pitchClass,
  noteName,
  noteToMidi,
  fitToRange,
  pitchClassAtOrAbove,
  nearestPitchClass,
  nearestTransposition,
} from "./theory/pitch.js";
export {
  SCALES,
  degreeToMidi,
  midiToDegree,
  inScale,
  snapToScale,
  stepInScale,
  chordOnDegree,
  chordPitchClasses,
  voiceLead,
} from "./theory/scales.js";
export type { Scale, ScaleName, Tonality } from "./theory/scales.js";
export {
  PENTATONIC_CHORDS,
  pentatonicScale,
  pentatonicMode,
  pentatonicNote,
  pentatonicChord,
} from "./theory/pentatonic.js";
export type { PentatonicChordName } from "./theory/pentatonic.js";
export {
  HIT_VELOCITIES,
  parseHits,
  parseRhythm,
  parseChordTones,
  chordToneNote,
} from "./theory/patterns.js";
export type {
  PatternOptions,
  PatternHit,
  PatternNote,
  ChordToneCode,
  ChordToneHit,
  ChordToneContext,
} from "./theory/patterns.js";
export { MELODY_BARS, generateMelody } from "./theory/melody.js";
export type {
  MelodyOptions,
  MelodyNote,
  MelodyRandom,
} from "./theory/melody.js";
