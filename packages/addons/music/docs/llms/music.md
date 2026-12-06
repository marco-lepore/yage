# @yagejs-addons/music

Requires `@yagejs/core` and `@yagejs/audio`. `MusicComponent(song, options?)`
owns a `MusicPlayer`. Add it to an entity after preloading or registering sources.
Track sources and instrument samples accept `SoundRef`: alias strings or
preloaded `sound(path)` handles. A song is a repeating pattern of `tracks` or
is written bar by bar by `arrange`.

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

## Pattern songs (`MusicPatternSong`)

- Optional id, bpm (default 120, range 20–400), meter ([4,4]), bars (1), gain
  (1), swing, harmony; required tracks record. The pattern repeats.
- Beat positions and durations count quarter notes, even in 6/8. Bar length is
  numerator × 4 / denominator. Numerator 1–32; denominator 1,2,4,8,16,32.
  Bars is an integer 1–1024. Notes must start inside the pattern.
- Swing `{ subdivision, amount }`: subdivision in quarter beats, amount 0–0.75.
  Delay the second subdivision by amount × subdivision. Eighth swing uses 0.5;
  amount 1/3 gives 2:1. Pattern length must contain whole subdivision pairs.
- Track: source, notes, rootNote (default: the sound's registered root note
  from `getSoundMetadata`, else MIDI 60), gain (1), parameter?,
  parameterRange? ([0,1]), plus the voicing fields below. The parameter maps
  linearly from silence to track gain, clamped at its endpoints. Each track is
  one layer: a child channel of the song.
- Note (`MusicNote`): beat, optional MIDI note (omit for original sample rate),
  duration (1), velocity (0–1, default 1), bend (semitones -48–48, default 0),
  bendTime (quarter beats, default the duration). A bend ramps the playback
  rate from the note start. `sustain` loops the source's registered region
  until release; otherwise a short recording may finish before the authored
  duration.
- Harmony entries: beat and chord (MIDI pitches); first entry must start at 0.
  Harmony repeats with the pattern. It affects harmony-following cues, not
  track note pitches.

Voicing fields (`MusicVoicing`, on tracks and instruments): pan (-1–1, 0),
sustain (false), release (seconds 0.001–30, 0.05), maxHold (seconds; caps the
held time whatever the duration), velocityCurve (0.25–4, 1: volume =
velocity^curve), humanize (0–1, 1: share of the player's `humanize`; give drums
a small value to keep them tight).

## Arranged songs (`MusicArrangedSong`)

A song with `arrange(bar, parameters, random) => MusicBar` instead of tracks.
The player calls it once per bar, in order, when the bar comes within the
audio lookahead (the booked window). Queries never call it: past the last
arranged bar, `position`, `quantize`, `harmonyAt`, `cue` and `transition`
estimate at that bar's tempo, with its last chord holding, so a time past the
booked window is an estimate. The player keeps the booked bars and the four
before the playing bar; times further back are estimated from the oldest kept
bar.

```ts
import {
  planMusic,
  type MusicArrangedSong,
  type MusicBarNote,
} from "@yagejs-addons/music";
const chords = [
  [48, 55, 64],
  [45, 52, 60],
];
const song: MusicArrangedSong = {
  id: "caves",
  bpm: 96,
  meter: [4, 4],
  instruments: {
    piano: {
      samples: [
        { source: "piano-c3", rootNote: 48 },
        { source: "piano-c4", rootNote: 60 },
        { source: "piano-c4-soft", rootNote: 60 },
      ],
      sustain: true,
      release: 0.4,
      velocityCurve: 1.5,
    },
    kit: {
      samples: [
        { source: "kick", rootNote: 36 },
        { source: "snare", rootNote: 38 },
      ],
      pitched: false,
      humanize: 0.2,
    },
  },
  layers: { drums: { parameter: "danger", parameterRange: [0.3, 1] } },
  arrange: (bar, parameters, random) => {
    const chord = chords[bar % chords.length]!;
    const notes: MusicBarNote[] = chord.map((note) => ({
      beat: 0,
      instrument: "piano",
      note,
      duration: 4,
      velocity: random.range(0.5, 0.8),
    }));
    for (let beat = 0; beat < 4; beat++)
      notes.push({
        beat,
        instrument: "kit",
        note: beat % 2 ? 38 : 36,
        layer: "drums",
      });
    return {
      bpm: 96 + 8 * (parameters["danger"] ?? 0),
      harmony: [{ beat: 0, chord }],
      notes,
    };
  },
};
const plan = planMusic(song, {
  bars: 8,
  seed: 42,
  parameters: { danger: 0.5 },
});
console.log(plan.notes.length, plan.duration);
```

- Song fields: id?, bpm (default for bars, 120), meter, gain, swing (default
  for bars; each bar must hold whole pairs), instruments (required), layers?,
  arrange.
- `MusicInstrument`: samples `{ source, rootNote? }[]` (at least one; rootNote
  defaults to the registered one, else 60), gain (0–1, 1, scales every note),
  pitched (true; false plays samples at their own rate and uses the pitch only
  to choose one, as a drum kit), plus voicing fields. A note plays the sample
  whose root is nearest its pitch (the first on a tie; without a pitch, the
  first sample's root). Samples sharing that root take turns in order.
- `MusicLayer`: gain (0–1), parameter?, parameterRange?, as a track's layer.
  Every instrument has a layer of its own name; a `layers` entry with that name
  configures it. Each layer is a child channel of the song.
- `MusicBar`: bpm? (20–400, default the song's), swing?, harmony? (chords that
  start in this bar; beats from the bar start; without one the previous chord
  holds), notes (`MusicBarNote`: a `MusicNote` with beat 0 ≤ beat < beats per
  bar, `instrument`, optional `layer`), sends? (target channel → level 0–4 for
  the song's channel from the bar start; the target channel must exist and
  must not be one of the song's own channels; a level holds until a later bar
  changes it).
- `parameters` holds every parameter named by `MusicOptions.parameters` or a
  layer, at the bar's start (0 when never set). `random` is a core
  `RandomService` seeded from the player's seed and the bar index.
- Tempo can change per bar; the meter cannot. Bars, beats, `quantize`,
  transitions and cues all follow the per-bar tempo.

A throwing `arrange`, or a bar that fails validation (unknown instrument or
layer, a number out of range, a send to an unknown or the song's own channel),
is recorded through the player's `ErrorBoundary` (kind `"Music arrange"`) and
rethrown from the call that reached it: the audio scheduler tick, or `play`,
which books the first window. That tick stops there, as for any throwing
scheduler callback. The song keeps playing what is booked, and the next tick
calls `arrange` for the same bar again, so a deterministic error repeats on
every tick (recorded each time) until the game stops the song or fixes the
cause.

### `planMusic(song, options): MusicPlan`

Headless; no audio. Options: bars (integer 1–100000), parameters (constant
0–1 values), seed (1), humanize (0), humanizeVelocity (0), rootNoteOf?
(`(source) => audio.getSoundMetadata(source)?.rootNote` to match a player;
without it unset roots count as 60). Returns `{ bars, notes, duration }`:

- `MusicPlannedBar`: bar, start (seconds), bpm, beat (quarter beats before the
  bar), beatsPerBar, harmony, sends?.
- `MusicPlannedNote`: bar, index, time, instrument, layer, source, volume,
  pan, speed, bend? `{ speed, at, duration }`, releaseAt, release, loop.
  Times count seconds from the song start. A player started at `at` with the
  same seed, humanize, humanizeVelocity and constant parameters books these
  notes at `at + time`, with the same volume, rate, release and bend.

## Player controls

`new MusicPlayer(audio, options?)` can also be owned directly. Options: channel
(default music), seed (uint32, 1), humanize (onset jitter seconds 0–0.02, default
0), humanizeVelocity (largest share a velocity varies by, 0–1, default 0),
parameters (named 0–1 values), errorBoundary (records a throwing `arrange`;
`MusicComponent` passes the engine's; default a boundary of the player's own
that logs to the console). Dispose a directly owned player yourself.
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
- `position(time?)`: beat, zero-based bar, beatInBar, beatsPerBar, phase, bpm
  (of the current bar), or null before start. `harmonyAt(time?)` gives MIDI chord tones. `quantize(grid?, time?)`
  returns an absolute audio time. These queries never call `arrange`; past the booked
  window they are estimates at the last arranged tempo. `time` must be finite and
  at least 0, and `grid` finite and from 1/128 to 1024; otherwise they throw.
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
  `pitchClass`, `noteName`, `inScale` and `midiToDegree` round a fractional
  note; `snapToScale` and `nearestPitchClass` measure from it unrounded
  (61.4 is nearer 62 than 60), with exact ties going down.
- `fitToRange(midi, low, high)`: move by octaves into the range; a range under
  an octave without that pitch class gives the first one above `low`.
  `pitchClassAtOrAbove(pc, low)` (rounds `low` up first),
  `nearestPitchClass(midi, pitchClasses)` (nearest chord tone),
  `nearestTransposition(fromKey, toKey)` (-6..+5 semitones between two key
  pitch classes).
- Scales: `SCALES` (ionian, dorian, phrygian, lydian, mixolydian, aeolian,
  locrian, harmonicMinor, majorPentatonic, minorPentatonic), `Scale`,
  `ScaleName`, `Tonality { tonic, scale }`. Degree functions wrap octaves:
  `degreeToMidi(tonic, scale, degree)`, `midiToDegree(tonic, scale, midi)`
  (null outside the scale), `inScale(tonic, scale, midi)`,
  `snapToScale(tonic, scale, midi)`,
  `stepInScale(tonic, scale, midi, steps)`.
- Chords: `chordOnDegree(tonic, scale, degree, size = 3)` stacks scale thirds
  (size 4 adds the seventh). `chordPitchClasses(chord)` removes repeats.
  `voiceLead(previous | null, pitchClasses, low, high)`: the close-position
  voicing in the range with the least total movement from `previous`, over a
  one-to-one pairing of voices. `pitchClasses` may come in any order. With unequal voice counts, each voice left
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
  sounding where it starts (else that chord's first tone in the scale, else
  the scale note nearest the root) and is held to the phrase end. Options: `tonic`,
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

An arranged song that writes its harmony, bass and melody as it plays, with
the setup that registers its sounds and mounts the player:

```ts yage-context="async"
import { Engine, Scene } from "@yagejs/core";
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin } from "@yagejs-addons/synth";
import { bass, electricPiano, flute } from "@yagejs-addons/synth/instruments";
import {
  MusicComponent,
  type MusicArrangedSong,
  type MusicBarNote,
} from "@yagejs-addons/music";
import {
  MELODY_BARS,
  SCALES,
  bassToneNote,
  chordOnDegree,
  chordPitchClasses,
  generateMelody,
  parseBassTones,
  voiceLead,
  type MelodyNote,
} from "@yagejs-addons/music/theory";

const tonality = { tonic: 57, scale: SCALES.aeolian }; // A minor
// One scale degree per bar: i, VI, III, VII, i, VI, iv, v.
const chords = [0, 5, 2, 6, 0, 5, 3, 4].map((degree) =>
  chordOnDegree(tonality.tonic, tonality.scale, degree),
);

// Each call returns a song with its own voicing and phrase, so give every
// player its own song.
function nightSong(): MusicArrangedSong {
  let voicing: number[] | null = null;
  let phrase: MelodyNote[] = [];
  return {
    id: "night",
    bpm: 92,
    instruments: {
      keys: { samples: [{ source: "keys" }], sustain: true, release: 0.3 },
      bass: { samples: [{ source: "bass" }] },
      lead: { samples: [{ source: "lead" }], release: 0.2 },
    },
    arrange: (bar, _parameters, random) => {
      const chord = chords[bar % chords.length]!;
      const next = chords[(bar + 1) % chords.length]!;
      if (bar === 0) voicing = null; // a restart begins a fresh voicing
      voicing = voiceLead(voicing, chordPitchClasses(chord), 55, 72);
      // A new eight-bar phrase every eight bars, from this bar's generator.
      if (bar % MELODY_BARS === 0) {
        phrase = generateMelody(
          {
            tonic: 57,
            scale: SCALES.minorPentatonic,
            low: 69,
            high: 86,
            rhythms: [
              "x_x_x___x_x_x___x_x_x_x_x_______",
              "..x_x_x_x___x___..x_x_x_x_______",
            ],
          },
          chords,
          random,
        );
      }
      const notes: MusicBarNote[] = [
        ...voicing.map((note) => ({
          beat: 0,
          instrument: "keys",
          note,
          duration: 4,
          velocity: 0.45,
        })),
        ...parseBassTones("R.....F.R...A...").map((hit) => ({
          beat: hit.beat,
          instrument: "bass",
          duration: hit.duration,
          velocity: hit.accent ? 0.9 : 0.7,
          note: bassToneNote(hit.tone, {
            chord,
            next,
            low: 33,
            high: 52,
            tonality,
          }),
        })),
        ...phrase
          .filter((n) => n.bar === bar % MELODY_BARS)
          .map((n) => ({
            beat: n.beat,
            instrument: "lead",
            note: n.note,
            duration: n.duration,
            velocity: n.velocity,
          })),
      ];
      return { harmony: [{ beat: 0, chord: voicing }], notes };
    },
  };
}

class NightScene extends Scene {
  readonly name = "night";
  onEnter(): void {
    this.spawn("music").add(new MusicComponent(nightSong(), { seed: 7 }));
  }
}

const engine = new Engine();
engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    instruments: { electricPiano, bass, flute },
    sounds: {
      keys: electricPiano.sound(),
      bass: bass.sound({ frequency: 65.406391 }),
      lead: flute.sound({ volume: 0.15 }),
    },
  }),
);
await engine.start();
await engine.scenes.push(new NightScene());
```

`arrange` runs once per bar in order, so the voicing and phrase live in the
closure; build one song per player (`nightSong()`). Each phrase comes from the
`random` of its first bar, so the same seed gives the same music, in the
player and in `planMusic(nightSong(), { bars, seed })`.
