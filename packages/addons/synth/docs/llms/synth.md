# @yagejs-addons/synth

Procedural sound effects for YAGE: a sound is a plain parameter object,
rendered to samples and registered with `@yagejs/audio` under an alias, so it
plays through the engine's channels, mute, and automatic pause like a
preloaded file. No audio assets, no `AudioContext`. Entries: the root
(rendering, presets, `SynthPlugin`), `/instruments` (instrument definitions),
`/render` (rendering with no engine import, for Node and workers) and
`/worker`. There is no `/presenters` subpath.

## Install

```bash
npm install @yagejs-addons/synth @yagejs/core @yagejs/audio
```

Peers: `@yagejs/core` and `@yagejs/audio`, both required.

## Zero-config

```ts yage-context="engine"
import { AudioPlugin, AudioManagerKey } from "@yagejs/audio";
import { Component } from "@yagejs/core";
import {
  SynthPlugin,
  synthPresets,
  synthVariantAliases,
} from "@yagejs-addons/synth";

engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    sounds: {
      explosion: synthPresets.explosion(),
      coin: synthPresets.coin(),
      shoot: { sound: synthPresets.shoot(), variants: 4 },
    },
  }),
);

// From a Component, Entity, or Scene:
class Cannon extends Component {
  fire(): void {
    const audio = this.use(AudioManagerKey);
    audio.play("explosion", { channel: "sfx", volume: 0.8 });
    audio.playRandom(synthVariantAliases("shoot", 4));
  }
}
```

`SynthPlugin` renders every entry at install and calls `registerSound(alias,
buffer)`. Rendering needs no `AudioContext`, so it runs before the
first-gesture unlock. The plugin declares `dependencies: ["audio"]` — install
`AudioPlugin` too, or the engine throws naming it.

## `SynthPatch` (L1, one voice)

```ts
import type {
  SynthFilter as BaseSynthFilter,
  SynthPatch as BaseSynthPatch,
} from "@yagejs-addons/synth";

interface SynthPatch extends BaseSynthPatch {
  wave?: "sine" | "square" | "sawtooth" | "triangle" | "noise"; // default "sine"
  frequency?: number; // Hz, default 440; ignored by "noise"
  glideTo?: number; // Hz at the end; exponential glide. Default: no glide
  duration?: number; // seconds, default 0.2, excludes `delay`
  attack?: number; // fade-in seconds, default 0.005
  curve?: number; // release steepness, default 3; 0 = linear fade
  noise?: number; // white noise mixed into the tone, 0-1, default 0
  filter?: SynthFilter;
  volume?: number; // peak before filtering, 0-1, default 0.3
  delay?: number; // silence before the voice starts, for layering
  seed?: number; // noise seed, default 1
  seamless?: boolean; // loop-clean render, default false
}
interface SynthFilter extends BaseSynthFilter {
  type: "lowpass" | "highpass" | "bandpass";
  frequency: number; // cutoff (centre, for bandpass) in Hz at the start
  sweepTo?: number; // cutoff at the end; exponential sweep
  q?: number; // resonance, default 1
}
```

The envelope is an attack ramp then an exponential release filling the rest of
`duration`. A filter sweeps its cutoff across the whole sound. Output is mono,
clamped to [-1, 1].

## Layering and jingles

An array of patches is one sound; each voice carries its own `delay`:

```ts
import type { SynthPatch } from "@yagejs-addons/synth";

const shotgun: SynthPatch[] = [
  {
    wave: "sawtooth",
    frequency: 300,
    glideTo: 40,
    duration: 0.25,
    volume: 0.3,
  },
  {
    wave: "noise",
    duration: 0.3,
    volume: 0.3,
    filter: { type: "lowpass", frequency: 2000, sweepTo: 300 },
  },
  { wave: "square", frequency: 90, duration: 0.1, delay: 0.28, volume: 0.1 }, // the pump
];
```

A jingle bakes a note sequence into one buffer:

```ts
import type {
  SynthJingle as BaseSynthJingle,
  SynthVoice,
} from "@yagejs-addons/synth";

interface SynthJingle extends BaseSynthJingle {
  notes: readonly (
    | number
    | { frequency: number; duration?: number; volume?: number }
  )[];
  noteDuration?: number; // seconds each note sounds, default 0.16
  noteSpacing?: number; // seconds between note starts, default = noteDuration
  voice?: SynthVoice; // a SynthPatch without frequency/glideTo/duration/delay/seamless
}

const levelUp: SynthJingle = {
  notes: [523, 659, 784, 1046],
  noteDuration: 0.18,
  noteSpacing: 0.12, // < noteDuration, so notes ring into each other
  voice: { wave: "triangle", volume: 0.26 },
};
```

A note with `frequency: 0` is a rest.

`type SynthSound<Name extends string = string> = SynthPatch | readonly SynthPatch[] | SynthJingle | SynthInstrument<Name>`.

## Rendering (headless)

```ts
import type {
  SynthBankNames,
  SynthJingle,
  SynthPatch,
  SynthSound,
  SynthInstrumentBank,
} from "@yagejs-addons/synth";

declare function renderSynthPatch(
  patch: SynthPatch,
  sampleRate?: number,
): Float32Array;
declare function renderSynthJingle(
  jingle: SynthJingle,
  sampleRate?: number,
): Float32Array;
declare function renderSynthSound<
  Bank extends SynthInstrumentBank = SynthInstrumentBank,
>(
  sound: SynthSound<SynthBankNames<Bank>>,
  sampleRate?: number,
  instruments?: Bank,
): Float32Array;
declare function synthBuffer<
  Bank extends SynthInstrumentBank = SynthInstrumentBank,
>(
  sound: SynthSound<SynthBankNames<Bank>>,
  sampleRate?: number,
  instruments?: Bank,
): AudioBuffer;
declare const SYNTH_SAMPLE_RATE = 44100;
```

Rendering is pure math — no WebAudio, no `Math.random`. The same sound and
sample rate always produce the same samples, so a test can assert on the array
(envelope shape, length, pitch direction). `seed` is what varies the noise.

`synthBuffer` is the escape hatch for sounds a game builds at runtime:

```ts
import { registerSound, unregisterSound } from "@yagejs/audio";
import { synthBuffer, synthPresets } from "@yagejs-addons/synth";

registerSound("boss-hit", synthBuffer(synthPresets.hit({ frequency: 180 })));
```

## Presets

`synthPresets.<name>(overrides?)` returns patch data. The override type
follows the preset's shape, so a field a preset cannot honour is a compile
error instead of a silent no-op:

```ts
import { synthPresets } from "@yagejs-addons/synth";

// One-voice and layered presets — SynthPatchOverrides (Partial<SynthPatch> & { gain? }).
// Patch fields land on the lead voice, keeping a stack's layers in relation.
synthPresets.shoot({ frequency: 900 }); // higher-pitched gun
synthPresets.explosion({ duration: 0.6, frequency: 200 }); // bigger boom
synthPresets.footstep({ surface: "wood" }); // "stone" | "wood" | "grass"

// Note-sequence presets (pickup, coin, victory, defeat) — SynthJingleOverrides
// (Partial<SynthVoice> & { gain?, noteDuration?, noteSpacing? }).
// Pitch comes from the notes, so frequency/glideTo/delay/seamless/duration don't compile.
synthPresets.victory({ noteDuration: 0.24, wave: "square" });

// dialogueBeeps is the exception: it GENERATES its notes, so it adds
// frequency (the base pitch), count, spread, and phraseSeed on top.
synthPresets.dialogueBeeps({ frequency: 220, count: 12, phraseSeed: 4 });

// `gain` is on every preset: it multiplies EVERY voice's volume, where
// `volume` sets one voice's peak. Use gain to quieten a whole layered sound.
synthPresets.shoot({ gain: 0.5 });
```

shoot, hit, explosion, hurt, pickup, coin, jump, land, dash, powerup,
footstep, uiClick, uiBlip, alarm, victory, defeat, roomTone, wind,
dialogueBeeps. Levels are tuned to sit together; scale with `gain` per game.

`dialogueBeeps` is loopable speech chatter — short blips around a base pitch
with syllable-like rests. Start it with `loop: true` when a line begins to
reveal, stop it when the line completes. Same `phraseSeed` = same phrase (the
voice's own `seed` still means its noise seed); give each character its own
`frequency`/`phraseSeed`:

```ts yage-context="engine"
import { SynthPlugin, synthPresets } from "@yagejs-addons/synth";

engine.use(
  new SynthPlugin({
    sounds: {
      "voice/guard": synthPresets.dialogueBeeps({
        frequency: 220,
        phraseSeed: 4,
      }),
    },
  }),
);
```

After initialization, play the configured sound from a component method:

```ts yage-context="component"
import { AudioManagerKey } from "@yagejs/audio";

const audio = this.use(AudioManagerKey);

const talking = audio.play("voice/guard", { loop: true, channel: "voice" });
audio.stop(talking); // when the line finishes revealing
```

## Per-play variation

A baked buffer sounds identical every play. Two ways to break that up:

```ts yage-context="engine"
import {
  SynthPlugin,
  synthBuffer,
  synthPresets,
  synthVariantAliases,
  synthVariants,
} from "@yagejs-addons/synth";

// 1. Several takes, spread in pitch, picked at random per play.
engine.use(
  new SynthPlugin({
    sounds: {
      shoot: { sound: synthPresets.shoot(), variants: 4, detune: 0.08 },
    },
  }),
);
```

After initialization, play the configured sound from a component method:

```ts yage-context="component"
import { AudioManagerKey } from "@yagejs/audio";
import { synthVariantAliases } from "@yagejs-addons/synth";
import { RandomKey } from "@yagejs/core";

const audio = this.use(AudioManagerKey);
const random = this.use(RandomKey);

audio.playRandom(synthVariantAliases("shoot", 4));

// 2. Jitter the playback rate at the call site with the scene's generator
//    (RandomKey, not Math.random). Variants register only the suffixed
//    aliases, so play one of those.
audio.play("shoot.1", { speed: random.range(0.95, 1.05) });
```

```ts
import { registerSound } from "@yagejs/audio";
import { synthBuffer, synthPresets, synthVariants } from "@yagejs-addons/synth";

// Building the takes yourself — register each one:
const takes = synthVariants("shoot", synthPresets.shoot(), 4, 0.08);
for (const { alias, sound } of takes) registerSound(alias, synthBuffer(sound));
```

`variants: n` registers `alias.1` … `alias.n` (nothing under the bare alias),
spread evenly across ±`detune` (default 0.06 = ±6%) with a different noise
seed each.

## Cue player

`SynthPlugin` registers a `SynthCuePlayer` under `SynthCuePlayerKey`. It plays
any registered sound, synthesized or loaded from a file, by cue id with a
policy per cue: random takes, a voice limit, a minimum interval, a stagger,
pitch and gain jitter, a pitch ladder and transposition into the music's key.

```ts yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin, synthPresets } from "@yagejs-addons/synth";

engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    sounds: {
      step: { sound: synthPresets.footstep(), variants: 3 },
      coin: synthPresets.coin(),
    },
    cues: {
      // Picks step.1 … step.3, never the same one twice in a row.
      step: { variants: 3, voices: 2, minInterval: 0.08, pitchJitter: 0.5 },
      coin: {
        stagger: 0.04,
        gain: 0.8,
        ladder: { semitones: [0, 2, 4, 7, 9, 12], wrap: 2 },
        musical: true,
      },
      // A cue may play a sound loaded with sound() or registerSound().
      door: { sound: "sfx/door.ogg", gainJitter: 0.1 },
    },
  }),
);
```

```ts yage-context="component"
import { SynthCuePlayerKey } from "@yagejs-addons/synth";

const cues = this.use(SynthCuePlayerKey);
cues.play("step", { pan: -0.3 });
cues.play("coin", { step: 3 }); // fourth rung: +7 semitones
```

```ts
import type { AudioManager, SoundHandle } from "@yagejs/audio";
import type { ErrorBoundary, RandomService } from "@yagejs/core";

interface SynthCue {
  sound?: string | ((pick: SynthCueSoundPick) => string); // default: the cue id
  variants?: number; // integer >= 1, default 1; string sound → `${sound}.1` … `${sound}.n`
  voices?: number; // integer >= 1, default 4; a play over it stops the oldest (15 ms fade)
  minInterval?: number; // s, 0–60, default 0; a sooner play is dropped
  stagger?: number; // s, 0–0.25, default 0; plays arriving together start this far apart
  pitchJitter?: number; // ± semitones, 0–12, default 0
  gainJitter?: number; // ± fraction, 0–1, default 0
  gain?: number; // 0–1, default 1
  channel?: string; // default "sfx"; must exist when the player is built
  ladder?: SynthCueLadder;
  musical?: boolean; // add keyShift() semitones
}
interface SynthCueLadder {
  semitones?: readonly number[]; // per rung, each within ±24
  base?: number; // integer: the step that means the first rung, default 0
  wrap?: number; // past the top rung cycle the last `wrap` rungs; default 0 = stay on top
  gains?: readonly number[]; // per rung, 0–2; past the end the last holds
}
interface SynthCueSoundPick {
  id: string;
  variant: number; // 1-based
  step?: number;
  family?: string;
}
declare class SynthCuePlayer {
  constructor(
    audio: AudioManager,
    options: {
      cues: Readonly<Record<string, SynthCue>>;
      keyShift?: () => number;
      random?: RandomService; // default audio.random
      errorBoundary?: ErrorBoundary;
    },
  );
  keyShift: () => number; // semitones for musical cues; must return a finite number
  readonly ids: readonly string[];
  play(
    id: string,
    options?: {
      step?: number; // integer
      pitch?: number; // −24–24
      gain?: number; // 0–1, multiplied with the cue's
      pan?: number; // −1–1
      family?: string; // only passed to a sound function
    },
  ): SoundHandle | undefined; // undefined: dropped by minInterval or stagger
  stop(id: string, fade?: number): void; // default 0.05 s; 0 stops now; reaches stolen and booked voices; a paused voice stops at once
  getVoices(id: string): readonly SoundHandle[]; // voices counted toward the limit, oldest first; stolen or stopped voices still fading are left out
}
```

- Pitch = ladder rung + `pitch` + `keyShift()` (musical cues) + jitter,
  clamped to ±24 semitones, played as `speed`. Volume = cue `gain` × play
  `gain` × rung gain × gain jitter, capped at 1.
- A staggered play is booked with `at`; one that would start more than 0.25 s
  after it was asked for is dropped.
- `minInterval` and `stagger` count on `audio.channelTime(channel)`: they hold
  still while the cue's channel (or a parent) is paused, also after the
  spacing voice has ended. A play during a pause is booked and waits for the
  resume like any sound. The next play is spaced from the latest start of a
  voice that is alive or has sounded (`SoundHandle.started`); a booked voice
  stopped before its start spaces nothing. A voice the game paused itself
  keeps its booked start for spacing; it does not hold later plays still.
- Over the voice limit, the oldest voice fades out over 15 ms starting at the
  new voice's start, so every voice of a staggered burst sounds. A paused
  voice, or one booked to start no earlier than the new one, stops at once.
- Random draws come from `audio.random`: a seeded offline render
  (`renderAudio({ random })`) repeats them. Build one by hand there:
  `new SynthCuePlayer(audio, { cues, keyShift?, random?, errorBoundary? })`.
- A rejected or dropped play changes nothing: no voice is stolen and the
  spacing and variant history stay as they were.
- The constructor (and `SynthPlugin.install`, before registering any sound)
  throws for a cue whose channel does not exist.
- Throws before any voice changes for: an unknown cue, an option out of range,
  an alias with no registered sound, a non-finite `keyShift()`. A throwing
  `keyShift` or `sound` function is recorded on the `ErrorBoundary` as
  `Synth cue keyShift` / `Synth cue sound`, then rethrown.
- `family` reaches only a `sound` function; a string `sound` ignores it.

Follow the music's key with one line, for cues written in C. Add this
component after the entity's `MusicComponent`:

```ts
import { Component } from "@yagejs/core";
import { MusicComponent } from "@yagejs-addons/music";
import { SynthCuePlayerKey } from "@yagejs-addons/synth";

class SoundtrackKey extends Component {
  override onAdd(): void {
    const music = this.entity.get(MusicComponent).player;
    this.use(SynthCuePlayerKey).keyShift = () => {
      const key = music.keyAt() ?? 0;
      return key > 6 ? key - 12 : key; // nearest transposition
    };
  }
  override onDestroy(): void {
    // The player outlives this entity: stop reading its music.
    this.use(SynthCuePlayerKey).keyShift = () => 0;
  }
}
```

## Ambient loops

`seamless: true` drops the envelope and crossfades the tail into the head, so
the buffer loops without a click. The result is up to 50 ms shorter than
`duration`.

```ts yage-context="engine"
import { SynthPlugin, synthPresets } from "@yagejs-addons/synth";

engine.use(
  new SynthPlugin({
    sounds: { ambience: synthPresets.roomTone({ duration: 6 }) },
  }),
);
```

After initialization, play the configured sound from a component method:

```ts yage-context="component"
import { AudioManagerKey } from "@yagejs/audio";

const audio = this.use(AudioManagerKey);

audio.play("ambience", { loop: true, channel: "music" });
```

`roomTone` is a low rumble bed; `wind` is a mid-band hiss with two gust
swells baked inside the loop (shortening its `duration` below ~5.6 s puts the
gusts past the loop point and the seam stops being clean).

## Loops that follow a value

`defineLoop(spec)` describes a continuous sound whose character follows one
0–1 value (a drill's momentum, how busy a room is). A `LoopSound` component
plays it for its entity: the loop gets a private child channel with filter
inserts, its voices loop in it, and `set(value)` moves gain, filters,
volumes and speeds together.

```ts yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin, synthPresets } from "@yagejs-addons/synth";

engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    sounds: {
      rumble: synthPresets.roomTone({ duration: 6 }), // noise bed
      motor: { wave: "sawtooth", frequency: 55, duration: 2, seamless: true },
      grit: synthPresets.hit(),
    },
  }),
);
```

```ts
import { Component, Entity } from "@yagejs/core";
import { defineLoop, LoopSound } from "@yagejs-addons/synth";

const drillLoop = defineLoop({
  gain: [0.4, 1.2],
  filters: [{ id: "tone", kind: "lowpass", frequency: [300, 4000], q: 1.5 }],
  voices: [
    { sound: "rumble", volume: [0.3, 1], randomStart: 5 },
    { sound: "motor", volume: [0, 0.6], speed: [0.8, 2] },
  ],
  tick: ({ loop, audio }) => {
    // Random grit, more often at high momentum, on the loop's own channel.
    if (audio.random.float() < loop.value * 0.05)
      audio.play("grit", { channel: loop.channel, volume: 0.3 });
  },
});

class DrillControl extends Component {
  momentum = 0;
  dig(): void {
    this.momentum = Math.min(1, this.momentum + 0.2);
  }
  update(dt: number): void {
    this.momentum = Math.max(0, this.momentum - dt * 0.5);
    this.entity.get(LoopSound).set(this.momentum);
  }
}

class Drill extends Entity {
  setup(): void {
    this.add(new LoopSound(drillLoop, { value: 0 }));
    this.add(new DrillControl());
  }
}
```

```ts
import type { AudioManager, FilterKind, SoundHandle } from "@yagejs/audio";
import type { Component, ErrorBoundary } from "@yagejs/core";

type SynthLoopRange = number | readonly [number, number]; // [at value 0, at value 1]
interface SynthLoopFilter {
  id: string; // unique in the loop
  kind: FilterKind;
  frequency: SynthLoopRange; // Hz, > 0, log scale; <= audio.sampleRate / 2 at start
  q?: SynthLoopRange; // 0.0001–1000, linear
  gainDb?: SynthLoopRange; // −40–40, linear
}
interface SynthLoopVoice {
  sound: string; // registered alias: noise bed or seamless tone
  volume?: SynthLoopRange; // 0–1, linear; default 1
  speed?: SynthLoopRange; // > 0 at Web Audio (32-bit float) precision, <= 16, log scale; default 1
  pan?: number; // −1–1
  randomStart?: number; // s: random start offset up to this (audio.random); < the sound's length
}
interface SynthLoopTick {
  loop: SynthLoop;
  audio: AudioManager;
  now: number;
}
interface SynthLoopSpec {
  channel?: string; // parent channel, must exist at start; default "sfx"
  gain?: SynthLoopRange; // loop channel gain, 0–16, linear; default 1
  filters?: readonly SynthLoopFilter[];
  voices: readonly SynthLoopVoice[]; // at least one
  smoothing?: number; // s each set() ramps over, 0–10, default 0.06
  fadeIn?: number; // s, 0–60, default 0.05
  fadeOut?: number; // s, stop() default, 0–60, default 0.1
  tick?: (tick: SynthLoopTick) => void;
}
interface SynthLoopDefinition extends SynthLoopSpec {
  readonly smoothing: number;
  readonly fadeIn: number;
  readonly fadeOut: number;
}
interface SynthLoopSettings {
  gain: number;
  filters: Record<string, { frequency: number; q?: number; gainDb?: number }>;
  voices: { volume: number; speed: number }[];
}
declare function defineLoop(spec: SynthLoopSpec): SynthLoopDefinition;
declare function mapSynthLoop(
  definition: SynthLoopDefinition,
  value: number,
): SynthLoopSettings;
declare class SynthLoop {
  constructor(
    audio: AudioManager,
    definition: SynthLoopDefinition,
    options?: { value?: number; errorBoundary?: ErrorBoundary },
  );
  readonly channel: string; // private channel, e.g. "synth-loop-3"
  readonly value: number;
  readonly stopped: boolean;
  readonly voices: readonly SoundHandle[];
  set(value: number, duration?: number): void;
  stop(fade?: number): void;
  settingsAt(value: number): SynthLoopSettings;
}
declare class LoopSound extends Component {
  constructor(definition: SynthLoopDefinition, options?: { value?: number });
  readonly loop: SynthLoop | undefined; // undefined while disabled
  readonly value: number;
  set(value: number, duration?: number): void; // kept while disabled
}
```

- `LoopSound` starts the loop on enable and fades it out on disable and
  destroy; enabling again starts a new loop from the kept value.
- `stop(fade)` fades the channel and stops everything in it at the end of
  the fade, then removes the channel, its inserts and the scheduler hook on
  the next audio tick. One-shots played on `loop.channel` go with it. A fade
  of 0, or a stop while the loop's channel is paused, removes it at once.
- `set(value)` without `duration` does nothing when `value` equals the
  current value. It does nothing on a stopped loop. When the parent channel
  was removed, or every voice ended from outside (`stopAll`, `stopChannel`),
  the loop removes what is left, `stopped` turns true, and `set` does nothing;
  a scheduler tick notices ended voices too.
- Pausing the parent channel pauses the voices and skips `tick`. `tick` runs
  on the audio scheduler (every ~25 ms while audio is unlocked), through
  `ErrorBoundary.wrapCallback` (kind `Synth loop tick`); a throw is recorded
  and rethrown, and the next tick calls it again.
- Authored errors, each before anything is created or changed: `defineLoop`
  for a field out of range; `new SynthLoop` for a value outside 0–1, an
  unknown parent channel, an alias with no registered sound, a `randomStart`
  not shorter than its sound (`audio.getSoundDuration`), or a filter
  frequency above `audio.sampleRate / 2`; `set` and `LoopSound.set` for a
  value outside 0–1 or a negative or non-finite duration; `stop` for a
  negative or non-finite fade.
- `mapSynthLoop(definition, value)` returns the settings at a value without
  audio. Every mapped setting stays between its two ends and is exact at 0
  and 1, so any value from 0 to 1 that `set` accepts maps inside the checked
  ranges.

## Save

Nothing to persist: the plugin re-registers every sound from its config on
boot, so a snapshot only ever holds the alias string. `onDestroy` unregisters
what it registered — `plugin.aliases` lists them.

## Instruments and sustain regions

Import instruments by name from `@yagejs-addons/synth/instruments`. An
ESM bundle keeps only the instruments it imports. A `require()` of
`@yagejs-addons/synth/instruments` loads all 25 instruments, because
CommonJS cannot drop unused exports.
Each definition provides `sound(options?)` for a portable descriptor and
`render(options?, sampleRate?)` for samples with optional sustain points.
Pass the definitions used by your sounds to `SynthPlugin.instruments`:

```ts yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin } from "@yagejs-addons/synth";
import { bass, electricPiano, flute } from "@yagejs-addons/synth/instruments";

engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    instruments: { electricPiano, bass, flute },
    sounds: {
      keys: electricPiano.sound(),
      bass: bass.sound({ frequency: 130.812783 }),
      lead: flute.sound({ seed: 42, volume: 0.15 }),
    },
  }),
);
```

Available names: banjo, bass, uprightBass, guzheng, marimba, kalimba,
glassBell, vibraphone, bell, electricPiano, pad, flute, clarinet, organ,
kick, brushTap, brushSwish, shaker, rim, clap, ride, cymbal, tom,
pinkNoise and brownNoise. `synthInstruments` from
`@yagejs-addons/synth/instruments` contains every definition when the
application needs the complete catalogue.

Options are `frequency` (default 261.625565 Hz), `seed` (default 1), and
`volume` (default 0.3). Drums and noise ignore pitch, and their definitions
have `pitched: false`. A pitched instrument's sample reports `rootNote`, the
MIDI pitch of its frequency (440 Hz is 69). The tom sounds at a fixed pitch and
reports `rootNote` 43. Rendering accepts sample rates
8000–96000 Hz, frequency 20–min(4000, sampleRate/4) Hz, volume 0–1, and
uint32 seeds.

```ts
import { flute } from "@yagejs-addons/synth/instruments";
const sample = flute.render({ frequency: 440, seed: 17 }, 44100);
console.log(sample.samples.length, sample.loopStart, sample.loopEnd);
console.log(sample.rootNote); // 69
```

`renderSynthSample(sound, sampleRate?, instruments?)` renders a descriptor,
patch, patch array or jingle. The instrument set defaults to empty; an
instrument absent from that set throws naming the instrument. The same
third argument applies to `renderSynthInstrument`, `renderSynthSound` and
`synthBuffer`. Patches and jingles need no instrument set.

`sampleBuffer(sample)` creates an AudioBuffer. Pad, flute, clarinet, organ
and noise samples include sustain regions in seconds. SynthPlugin registers
each sample's sustain region and root note with its alias, so the music addon
transposes notes without a `rootNote` in the song. With manual registration,
pass them to `registerSound(alias, buffer, { loopStart, loopEnd, rootNote })`.
`renderSynthSound` and `synthBuffer` omit loop metadata; use
`renderSynthSample` when you need it. Play sustained instruments with
`loop: true` and stop them with `handle.release({ at, duration })`.

## Custom instruments

Import the authoring API from `@yagejs-addons/synth/render`; an instrument
module that imports only from there loads in the browser, a module worker and
Node.

```ts
import type {
  SynthInstrumentDefinition,
  SynthRenderResult,
} from "@yagejs-addons/synth/render";

declare function defineInstrument<Name extends string>(
  name: Name,
  render: (
    frequency: number,
    sampleRate: number,
    seed: number,
  ) => SynthRenderResult, // Float32Array | { samples, loopStart, loopEnd } (sample indices)
  // pitched defaults to true; false for drums and noise. rootNote (MIDI 0-127)
  // is for a pitched: false instrument that sounds at a fixed pitch.
  options?: { pitched?: boolean; rootNote?: number },
): SynthInstrumentDefinition<Name>;
```

- The definition validates sampleRate 8000–96000, frequency 20–min(4000,
  sampleRate/4), uint32 seed and volume 0–1, and checks a returned loop is
  `0 <= loopStart < loopEnd <= samples.length`. It multiplies the samples by
  volume (default 0.3), converts the loop to seconds and sets `rootNote =
69 + 12·log2(Hz/440)` when pitched, else the `rootNote` option. End a render
  function with `limit(normalize(out, 0.9))` like the built-ins, a peak of
  about 0.87.
- `def.sound(options)` is `SynthInstrument<Name>`. A bank
  (`SynthInstrumentBank = Readonly<Record<string, SynthInstrumentDefinition>>`)
  resolves a descriptor by the definition's `name`, not the key; two
  definitions with one name throw. `SynthBankNames<Bank>` is the bank's names.
- `SynthPlugin`, `parseSynthSound`, `renderSynthSample`, `renderSynthSound`,
  `renderSynthInstrument` and `synthBuffer` are generic over the bank: an
  inline bank makes a descriptor naming another instrument a type error. A
  bank typed as `SynthInstrumentBank` accepts any name and fails at install or
  render. `serveSynthWorker(instruments)` takes the same definitions.

Building blocks on `/render` throw, naming the input, before they change any
sample: on a number that is not finite, including a value an `svf` frequency
function returns; on a sample rate, duration or top-level frequency, t60 or
frequencyScale option of zero or less; on a negative `attack`, `normalize`
target or fade length; and on a `limit` ceiling of zero or less. The
`render…` functions allocate; filters and level functions work in place and
return the buffer; lengths in samples:

- `renderString({ frequency, duration, t60, brightness, pickPosition, seed,
twangCents?, twangTime?, vibrato?, thump? }, sampleRate)`: Karplus–Strong
  pluck, not normalised.
- `renderModal({ frequency, duration, partials: { ratio, amp, t60, cents? }[],
attack, strike, strikeFrequency, strikeTime?, seed }, sampleRate)`: decaying
  partials plus a strike click, not normalised.
- `renderAdditive({ frequency, seed, harmonics, breath }, sampleRate)`:
  `{ samples, loopStart, loopEnd }`, two seconds, normalised to 0.9; throws outside
  the instrument ranges (sampleRate 8000–96000, frequency 20–min(4000, sampleRate/4)).
- `renderMetal({ duration, t60, frequencyScale, seed, noise?, squares?,
attack? }, sampleRate)`: six detuned squares plus noise, not normalised.
- `renderNoise({ color: "white" | "pink" | "brown", duration, seed, loop? },
sampleRate)`. With `loop`, the whole buffer loops; return
  `{ samples, loopStart: 0, loopEnd: samples.length }`.
- `biquad(buffer, type: SynthBiquadType, frequency, q, sampleRate, gainDb?)`;
  `svf(buffer, mode: SynthSvfMode, frequency | (seconds) => frequency, q,
sampleRate)`.
- `normalize(buffer, target = 0.9)`, `limit(buffer, ceiling = 0.97)`,
  `saturate(buffer, drive)`, `dcBlock(buffer, sampleRate)`,
  `fadeIn(buffer, samples)`, `fadeOut(buffer, samples)`.
- `prepareTonalLoop(buffer, sampleRate, loopStart, approxEnd, frequency,
crossfade): loopEnd` (all sample indices).
- `seededRandom(seed): () => number`, in [0, 1).

```ts
import {
  defineInstrument,
  limit,
  normalize,
  renderString,
} from "@yagejs-addons/synth/render";

export const harp = defineInstrument("harp", (frequency, sampleRate, seed) =>
  limit(
    normalize(
      renderString(
        {
          frequency,
          duration: 1.2,
          t60: 1,
          brightness: 0.7,
          pickPosition: 0.4,
          seed,
        },
        sampleRate,
      ),
    ),
  ),
);
```

## Worker rendering and readiness

For many sounds, provide a dedicated module worker. Import the same
instrument definitions in the worker and the plugin so main-thread fallback
can render every sound. An empty set supports patches and jingles only:

```ts
import { serveSynthWorker } from "@yagejs-addons/synth/worker";
import { flute } from "@yagejs-addons/synth/instruments";
serveSynthWorker({ flute });
```

Pass `worker: new Worker(new URL("./synth-worker.ts", import.meta.url),
{ type: "module" })` to SynthPlugin in a bundler that supports module workers.
The plugin owns and terminates that worker. Engine startup awaits every sound;
play sources only after startup. With no worker, it renders on the main
thread using the same seeded functions.

`plugin.getDiagnostics()` reports state, mode, completed/total, fallbackReason
and failure. Worker transport errors or inactivity (default `workerTimeout:
5000` ms) fall back to main-thread rendering with an explicit reason. Invalid
sound data rejects installation. Destruction cancels pending work and removes
registered aliases. A disposed plugin cannot be installed again.

## Portable sound data

The `/render` entry works in Node and browser previews without an AudioContext:

```ts
import {
  parseSynthSound,
  renderSynthSample,
} from "@yagejs-addons/synth/render";
import { flute } from "@yagejs-addons/synth/instruments";
const instruments = { flute };
const descriptor = parseSynthSound(
  { instrument: "flute", seed: 17 },
  instruments,
);
const sample = renderSynthSample(descriptor, 44100, instruments);
console.log(sample.samples.length, sample.loopStart, sample.loopEnd);
```

`parseSynthSound(unknown, instruments?)` validates and copies portable instrument, patch,
layer and jingle data. Instrument names must be present in the supplied set.
Unknown fields throw. Portable data limits duration
and delay to 30 seconds each, layers to 32 patches, and jingles to 256 notes
within 60 seconds. Volumes are 0–1 and seeds are uint32.

Flute and clarinet combine authored harmonic spectra with breath noise and
pitch motion. Organ combines harmonic oscillators. All three include a
sustain region and use the package's MIT license.
