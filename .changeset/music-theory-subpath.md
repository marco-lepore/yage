---
"@yagejs-addons/music": minor
---

Add `@yagejs-addons/music/theory`, pure music theory helpers for songs written in code. They take and return MIDI notes and pitch classes, use no audio, and draw randomness only from the source passed in.

- Pitches: `midiToHz`, `hzToMidi`, `semitoneRatio`, `pitchClass`, `noteName`, `noteToMidi`, `fitToRange`, `pitchClassAtOrAbove`, `nearestPitchClass`, `nearestTransposition`.
- Scales and chords: `SCALES` (church modes, harmonic minor, major and minor pentatonic), `degreeToMidi`, `midiToDegree`, `inScale`, `snapToScale`, `stepInScale`, `chordOnDegree`, `chordPitchClasses`, and `voiceLead` for the voicing nearest the previous chord.
- Pentatonic scales named by their `key`: `pentatonicNote`, `pentatonicScale`, `pentatonicMode`, `PENTATONIC_CHORDS` and `pentatonicChord`.
- Pattern strings: `parseHits`, `parseRhythm`, `parseChordTones` and `chordToneNote`, with beat positions in quarter notes.
- `generateMelody(options, chords, random)`: an eight-bar phrase over one chord per bar, reproducible from a `Pick<RandomService, "float">` source such as `createRandomService(seed)`.

Invalid input (an empty scale or chord, a fractional degree, an inverted range, a non-finite note, an unknown pattern character, a random value outside [0, 1)) throws an error naming it.
