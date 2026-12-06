# @yagejs-addons/music

Requires `@yagejs/core` and `@yagejs/audio`. `MusicComponent(song, options?)`
owns a `MusicPlayer`. Add it to an entity after preloading or registering sources.
All tracks accept `SoundRef`: alias strings or preloaded `sound(path)` handles.

```ts yage-context="entity"
import { MusicComponent, type MusicSong } from "@yagejs-addons/music";
const song: MusicSong = {
  id: "workshop",
  bpm: 108,
  meter: [3, 4],
  bars: 2,
  gain: 0.6,
  swing: { subdivision: 0.5, amount: 1 / 3 },
  tracks: {
    keys: { source: "keys", notes: [{ beat: 0, note: 60, duration: 2 }] },
    pulse: {
      source: "kick",
      parameter: "intensity",
      notes: [{ beat: 0 }, { beat: 3 }],
    },
  },
  harmony: [{ beat: 0, chord: [60, 64, 67] }],
};
const music = entity.add(
  new MusicComponent(song, { seed: 42, humanize: 0.003 }),
);
music.player.setParameter("intensity", 0.8);
```

Sources must exist before playback. Unknown aliases, parameters and invalid
numeric inputs throw before replacing playback. `MusicComponent.player` is
available after attachment. A configured song starts on enable, stops on
disable, and restarts from beat zero when enabled again. Destroy disposes the
player, child channels, booked voices and scheduler subscription.

## Song and track data

- `MusicSong`: optional id, bpm (default 120, range 20–400), meter ([4,4]), bars
  (1), gain (1), swing, harmony; required tracks record. Pattern repeats.
- Beat positions and durations count quarter notes, even in 6/8. Bar length is
  numerator × 4 / denominator. Numerator 1–32; denominator 1,2,4,8,16,32.
  Bars is an integer 1–1024. Notes must start inside the pattern.
- Swing `{ subdivision, amount }`: subdivision in quarter beats, amount 0–0.75.
  Delay the second subdivision by amount × subdivision. Eighth swing uses 0.5;
  amount 1/3 gives 2:1. Pattern length must contain whole subdivision pairs.
- Track: source, notes, rootNote (default: the sound's registered root note
  from `getSoundMetadata`, else MIDI 60), gain (1), pan (0), sustain (false),
  release (0.05 seconds), parameter?, parameterRange? ([0,1]). The parameter
  maps linearly from silence to track gain, clamped at its endpoints.
- Note: beat, optional MIDI note (omit for original sample rate), duration (1),
  velocity (1). `sustain` loops the source's registered region until release;
  otherwise a short recording may finish before the authored duration.
- Harmony entries: beat and chord (MIDI pitches); first entry must start at 0.
  Harmony repeats with the pattern. It affects harmony-following cues, not
  track note pitches.

## Player controls

`new MusicPlayer(audio, options?)` can also be owned directly. Options: channel
(default music), seed (uint32, 1), humanize (onset jitter seconds 0–0.02, default
0), parameters (named 0–1 values). Dispose a directly owned player yourself.
No separate audio context, timer or music service is created.

- `play(song, { at?, fade? }?)`: replace playback; omitted at starts after unlock
  with a 30 ms lead. Explicit at is absolute audio time at or after now. When
  it starts at once, it books the first lookahead window immediately. While the
  player or its channel is paused, the new song waits for resume.
- `transition(song, { grid?: number | "bar", fade?: number }?): number`:
  return scheduled time; default next bar beyond audio lookahead, fade 0.25 s.
  Destination starts at beat zero. Both songs retain their own meter and tempo.
  With no song playing it behaves like `play(song)` without a fade and returns
  the current audio time.
- `setParameter(name, value, { at?, duration? }?)`: named layer gain update;
  default duration 0.05 s. It affects voices already booked on that layer.
- `cue(source, { grid?, note?, rootNote?, volume?, followHarmony? }?)` returns
  a SoundHandle. Default grid 0.5 quarter beats, rootNote the source's
  registered root note else 60, volume 1. With
  followHarmony, note is required and snaps to the nearest chord tone at the
  future cue time. Cue belongs to that song and stops with it.
- `pause()` cancels sounding/booked notes and holds the beat. `resume()` resumes
  with the next note; it does not reconstruct notes that were already sounding.
  Cue and transition reject while paused. `stop()` clears playback and pending
  intent and keeps an explicit pause.
- `position(time?)`: beat, zero-based bar, beatInBar, beatsPerBar, phase, bpm,
  or null before start. `harmonyAt(time?)` gives MIDI chord tones. `quantize(grid?, time?)`
  returns an absolute audio time. These read-only queries expect valid times.
- `getDiagnostics()`: state, song, position, parameters, scheduledNotes,
  droppedNotes, transitions. Seeded jitter stays reproducible after missed notes.

Parent channel pause holds the transport and parameter ramps; it composes with
explicit player pause. Scene pause and time scale do not affect music. The audio clock stops while
audio waits for the first gesture or is held for an inactive host (`autoPause`). Slow scheduling skips missed notes and increments droppedNotes;
it does not replay them in a burst. Locked play requests retain only the newest
song. Explicit music pause is separate from context and scene pause.

## Offline playback and save ownership

```ts
import { renderAudio } from "@yagejs/audio";
import { MusicPlayer, type MusicSong } from "@yagejs-addons/music";
const song: MusicSong = {
  tracks: { beat: { source: "kick", notes: [{ beat: 0 }] } },
};
const buffer = await renderAudio({ duration: 4 }, (audio) => {
  const music = new MusicPlayer(audio, { seed: 42 });
  music.play(song, { at: 0 });
  audio.updateSchedule(0, 4);
});
```

Sources must already be registered. Book parameter writes/transitions before
`updateSchedule` over the render horizon. Include releases in the duration if
you want their full tails. Use `measureAudio` for sample metrics; see the audio
reference for measurement limits.

A fixed loop for a game without adaptive music: after `await engine.start()`
(SynthPlugin has registered its sounds), render one pass of the song with
`renderAudio({ duration: seconds, mix: { channels: { music: { volume: 1 } } } },
...)`, where `seconds = bars * musicBeatsPerBar(meter) * 60 / bpm`
(`musicBeatsPerBar(meter = [4, 4])` is exported). The full-level music channel
keeps the live `music` channel volume from applying twice. Then
`registerSound("theme", buffer)` and play it from a scene through an owner,
`new SoundComponent({ alias: "theme", channel: "music", loop: true, playOnAdd:
true })`. A main-thread stall cannot skip its notes. Notes ringing at the end of
the pass are cut where the loop restarts, and the loop has no parameters,
transitions or cues. Render time grows with the song's length.

Playback is transient. Keep the desired song id and parameter values in the
game's explicit save root, then recreate playback from that data. Do not save a
player, component, channel, SoundHandle or AudioBuffer.

## Theory helpers (`@yagejs-addons/music/theory`)

Pure functions for writing songs in code: no audio, no engine state, no
`Math.random`. Pitches are MIDI note numbers (60 = C4). A pitch class is 0–11
(C–B). A scale is ascending whole semitones from its tonic, starting at 0 and
ending at 11 or below. Degrees count from 0 (the tonic). Chords are arrays
with the root first; functions that read chords accept MIDI notes or pitch
classes.

Every whole-number argument (a tonic, a key, a degree, a chord tone, a `previous` voice, the note `fitToRange` moves) must be an integer, every other note and range bound must be finite, and `hzToMidi` needs a finite frequency above 0. Bad input, including an empty scale or chord and an unknown pattern character, throws before any work with an error that starts `<function>.<argument>:` and states the constraint. `midiToHz` and `semitoneRatio` are unchecked conversions: non-finite input gives a non-finite result.

```ts
import type { MusicNote } from "@yagejs-addons/music";
import {
  SCALES,
  chordOnDegree,
  chordPitchClasses,
  voiceLead,
} from "@yagejs-addons/music/theory";
// i, VI, iv, v in A aeolian: one chord per bar, root first.
const chords = [0, 5, 3, 4].map((d) => chordOnDegree(57, SCALES.aeolian, d));
const pad: MusicNote[] = [];
let voicing: number[] | null = null;
chords.forEach((chord, bar) => {
  voicing = voiceLead(voicing, chordPitchClasses(chord), 55, 72);
  for (const note of voicing) pad.push({ beat: bar * 4, note, duration: 4 });
});
```

- Pitch: `midiToHz(midi)`, `hzToMidi(hz)`, `semitoneRatio(semitones)` (a
  playback-rate ratio), `pitchClass(midi)`, `noteName(midi)` ("F#4", sharps),
  `noteToMidi(name)` ("C4", "F#3", "Bb2", "C-1"; throws on other text).
  Functions that read a single note round it, except `fitToRange`.
- `fitToRange(midi, low, high)`: move by octaves into the range; a range under
  an octave without that pitch class gives the first one above `low`.
  `pitchClassAtOrAbove(pc, low)` (rounds `low` up first),
  `nearestPitchClass(midi, pitchClasses)` (nearest chord tone, ties down),
  `nearestTransposition(fromKey, toKey)` (-6..+5 semitones between two key
  pitch classes).
- Scales: `SCALES` (ionian, dorian, phrygian, lydian, mixolydian, aeolian,
  locrian, harmonicMinor, majorPentatonic, minorPentatonic), `Scale`,
  `ScaleName`, `Tonality { tonic, scale }`. Degree functions wrap octaves:
  `degreeToMidi(tonic, scale, degree)`, `midiToDegree(tonic, scale, midi)`
  (null outside the scale), `inScale(tonic, scale, midi)`,
  `snapToScale(tonic, scale, midi)` (ties down),
  `stepInScale(tonic, scale, midi, steps)`.
- Chords: `chordOnDegree(tonic, scale, degree, size = 3)` stacks scale thirds
  (size 4 adds the seventh). `chordPitchClasses(chord)` removes repeats.
  `voiceLead(previous | null, pitchClasses, low, high)`: the close-position
  voicing in the range with the least total movement from `previous`, over a
  one-to-one pairing of voices. With unequal voice counts, each voice left
  over costs its distance to the nearest voice of the other chord. Ties, and
  a null `previous`, go to the voicing centred in the range. When no close
  voicing fits, each distinct pitch class goes to the first note at or above
  `low`, moved into the range.
- Pentatonic, named by `key` (the major pentatonic root, a MIDI note):
  `pentatonicNote(key, degree)`, `pentatonicScale(degree)` and
  `pentatonicMode(key, degree)` for the mode on degree 0–4 of the major
  pentatonic scale (0 major pentatonic; 4, the major scale's sixth, minor
  pentatonic), `PENTATONIC_CHORDS` (`I`, `I6no5`, `vi`, `Vsus2`, `Vsus4`,
  `IIsus4`, `IIIquartal`) and `pentatonicChord(key, name)`. Their notes never
  sit a semitone apart, so anything on the same key fits.
- Pattern strings, one character per step (`stepBeats` option, default 0.25):
  `parseHits` (`.` rest, `-` ghost 0.35, `x` 0.65, `X` accent 0.95; values in
  `HIT_VELOCITIES`) → `{ step, beat, velocity }`. `parseRhythm` (`x` onset,
  `_` hold, `.` rest) → `{ step, beat, steps, duration }`. `parseBassTones`
  (`BassToneCode` letters: R root, T third, F fifth, O octave, L fifth an
  octave down, S sixth, N step below the root, A approach to the next root;
  lower case unaccented; `.` rest; a note lasts to the next letter) →
  `{ step, beat, steps, duration, tone, accent }`.
- `bassToneNote(tone, { chord, low, high, next?, tonality? })` gives the MIDI
  note in the range. T is the chord tone a major or minor third above the
  root; F a perfect, diminished or augmented fifth. A chord without one takes
  it from `tonality` (two or four scale steps above the root), else a major
  third or perfect fifth. Without `tonality`, S is root + 9 and N and A move a
  whole step.
- `generateMelody(options, chords, random)`: one 8-bar phrase
  (`MELODY_BARS`): a two-bar motif, the motif from a new note, a contrasting
  pair, the motif again; the last note lands on the root of the chord
  sounding where it starts and is held to the phrase end. Options: `tonic`,
  `scale` (the notes it walks), `low`, `high` (at least an octave apart),
  `rhythms` (two-bar `parseRhythm` strings), `stepsPerBar` (16), `beatSteps`
  (steps per beat, 4), `stepBeats` (0.25). Strong steps land on chord tones
  and are louder: the bar's first step, plus the middle when the bar splits
  into two equal halves of whole beats (4/4); otherwise every beat (3/4 with
  `stepsPerBar: 12`: steps 0, 4, 8). Chord tones outside the scale are
  skipped; a chord sharing no tone with the scale uses its own tones.
  `chords`: one per bar, MIDI or pitch classes, a shorter list repeats.
  `random` is `MelodyRandom = Pick<RandomService, "float">`, so pass
  `createRandomService(seed)` or the scene's `RandomKey` service; the same
  state gives the same notes. Returns `{ bar, step, beat, steps, duration,
note, velocity }`, with `beat` from the bar start.

Build a song from them, then play it like any other:

```ts yage-context="entity"
import { createRandomService } from "@yagejs/core";
import {
  MusicComponent,
  type MusicNote,
  type MusicSong,
} from "@yagejs-addons/music";
import {
  SCALES,
  bassToneNote,
  chordOnDegree,
  generateMelody,
  parseBassTones,
} from "@yagejs-addons/music/theory";
const tonality = { tonic: 57, scale: SCALES.aeolian };
const chords = [0, 5, 2, 6, 0, 5, 3, 4].map((d) =>
  chordOnDegree(tonality.tonic, tonality.scale, d),
);
const bass: MusicNote[] = chords.flatMap((chord, bar) =>
  parseBassTones("R.....F.R...A...").map((hit) => ({
    beat: bar * 4 + hit.beat,
    duration: hit.duration,
    velocity: hit.accent ? 0.9 : 0.7,
    note: bassToneNote(hit.tone, {
      chord,
      next: chords[(bar + 1) % chords.length],
      low: 33,
      high: 52,
      tonality,
    }),
  })),
);
const lead: MusicNote[] = generateMelody(
  {
    tonic: 57,
    scale: SCALES.minorPentatonic,
    low: 69,
    high: 86,
    rhythms: ["x_x_x___x_x_x___x_x_x_x_x_______"],
  },
  chords,
  createRandomService(7),
).map((n) => ({
  beat: n.bar * 4 + n.beat,
  note: n.note,
  duration: n.duration,
  velocity: n.velocity,
}));
const song: MusicSong = {
  bpm: 92,
  bars: 8,
  tracks: {
    bass: { source: "bass", notes: bass },
    lead: { source: "lead", notes: lead },
  },
  harmony: chords.map((chord, bar) => ({ beat: bar * 4, chord })),
};
entity.add(new MusicComponent(song));
```

The eight chords match the melody's eight bars and the song's `bars: 8`.
