---
"@yagejs-addons/music": minor
---

Add `@yagejs-addons/music/theory`, pure music theory helpers for songs written in code. They take and return MIDI notes and pitch classes, use no audio, and draw randomness only from the source passed in. Scale degrees count from 0.

- Pitches: `midiToHz`, `hzToMidi`, `semitoneRatio`, `pitchClass`, `noteName`, `noteToMidi`, `fitToRange`, `pitchClassAtOrAbove`, `nearestPitchClass`, `nearestTransposition`.
- Scales and chords: `SCALES` (church modes, harmonic minor, major and minor pentatonic), `degreeToMidi`, `midiToDegree`, `inScale`, `snapToScale`, `stepInScale`, `chordOnDegree`, `chordPitchClasses`, and `voiceLead`, which picks the close voicing with the least total movement from the previous chord over a one-to-one pairing of voices.
- Pentatonic scales named by their `key`: `pentatonicNote`, `pentatonicScale`, `pentatonicMode` (degree 4, the major scale's sixth, gives the minor pentatonic scale), `PENTATONIC_CHORDS` and `pentatonicChord`.
- Pattern strings: `parseHits`, `parseRhythm`, `parseBassTones` and `bassToneNote`, with beat positions in quarter notes. `bassToneNote` takes a chord's missing third or fifth from the tonality when one is given.
- `generateMelody(options, chords, random)`: an eight-bar phrase over one chord per bar, with strong steps derived from the meter (`stepsPerBar`, `beatSteps`), reproducible from a `Pick<RandomService, "float">` source such as `createRandomService(seed)`.

Every whole-number argument (a tonic, a key, a degree, a chord tone, a `previous` voice, the note `fitToRange` moves) must be an integer, every other note and range bound must be finite, and `hzToMidi` needs a finite frequency above 0. Bad input, including an empty scale or chord and an unknown pattern character, throws before any work with an error that starts `<function>.<argument>:` and states the constraint. `midiToHz` and `semitoneRatio` are unchecked conversions: non-finite input gives a non-finite result.
