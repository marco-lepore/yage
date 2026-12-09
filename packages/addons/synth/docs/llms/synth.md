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
buffer)`. Rendering needs no running `AudioContext`, so it runs before the
first-gesture unlock. `startup: "background"` lets startup continue while
sounds render. The plugin declares `dependencies: ["audio"]` — install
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

`type SynthSound<Name extends string = string, Recipe extends string = string> = SynthPatch | readonly SynthPatch[] | SynthJingle | SynthInstrument<Name> | SynthRecipeSound<Recipe>`.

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
seed each. `detune` without `variants` throws. An entry `{ sound }` with no
`variants` registers the bare alias, so it can carry `priority` or
`sampleRate` alone. Variants of a recipe differ by seed only.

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
- `minInterval` and `stagger` count on `audio.channelTime(channel)`: they
  hold still while the cue's channel (or a parent) is paused, also after the
  spacing voice has ended. The clock never goes backwards, so a removed and
  recreated channel keeps playing its cues. A play during a pause is booked and waits for the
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
- `family` reaches only a `sound` function; a string `sound` ignores it. For
  a recipe entry with `steps`/`families`, return
  `synthAlias(base, { family, step, variant })` from the function (omit the
  parts the entry doesn't render).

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
- `stop(fade)` fades the channel, then removes it (with its inserts, every
  sound on it and the scheduler hook) once every sound on it has ended, or at
  the end of the stop's fade. A one-shot on `loop.channel` always finishes its
  fade. A fade of 0, or a stop while the loop's channel is paused, removes it
  at once. `stop` also works after the voices ended from outside, while
  sounds remain on the channel. A `stop` during a fade-out never restarts or
  extends it: a shorter `fade` moves the end earlier, any other is ignored,
  so calling `stop()` every frame still ends on time. A
  voice the game paused on its own (`loop.voices[i].paused = true`) stops at
  once; the rest fade. Filter ids may be any string, `__proto__` included.
- `set(value)` without `duration` does nothing when `value` equals the
  current value. It does nothing on a stopped loop. When the parent channel
  was removed, or every voice ended from outside (`stopAll`, `stopChannel`),
  `stopped` turns true and `set` does nothing; the channel is removed once
  every sound on it has ended (a removed parent took it already), or sooner
  by `stop(fade)`. A scheduler tick
  notices ended voices too.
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
`@yagejs-addons/synth/instruments` loads all 62 instruments, because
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

The catalogue holds 62 instruments. One with a sustain loop holds its
note while it plays with `loop: true`, until you release it. The others
ring out once and stop.

| Name              | Sound                                                                              | Sustain loop |
| ----------------- | ---------------------------------------------------------------------------------- | ------------ |
| `accordion`       | A musette accordion: two beating reeds on a bellows tremolo                        | yes          |
| `acid`            | Resonant sawtooth line note whose filter snaps open and shut                       | no           |
| `acidAccent`      | The accented acid note: wider, faster filter and more resonance                    | no           |
| `anvil`           | Ringing struck steel; `rootNote` 84                                                | no           |
| `banjo`           | A bright steel string under a pick, short decay                                    | no           |
| `bass`            | A warm plucked bass with a round thump                                             | no           |
| `bell`            | A cast bell: hum, prime, tierce and a bright strike                                | no           |
| `breakSnare`      | Higher, shorter snare for chopped breakbeats                                       | no           |
| `brownNoise`      | Deep, rumbling noise                                                               | yes          |
| `brushSwish`      | A brush swirled across a snare head                                                | no           |
| `brushTap`        | A brush tap on a snare                                                             | no           |
| `clap`            | A hand clap from a few players                                                     | no           |
| `clarinet`        | A clarinet: odd harmonics and breath                                               | yes          |
| `clockTick`       | A clock's bright tick: a metal click over a wooden knock                           | no           |
| `clockTock`       | The lower, rounder half of the tick-tock pair                                      | no           |
| `concertBassDrum` | Concert bass drum: a deep, soft-beater boom with a long skin ring                  | no           |
| `crash`           | Hard, bright crash cymbal with a long wash                                         | no           |
| `cymbal`          | A bright cymbal wash                                                               | no           |
| `downlifter`      | Falling noise sweep and sub drop over 1.5 s                                        | no           |
| `electricPiano`   | A tine electric piano that barks and mellows                                       | no           |
| `fiddle`          | A fiddle: a quick bow bite and a vibrato after 150 ms                              | yes          |
| `flute`           | A flute: soft harmonics and breath                                                 | yes          |
| `glassBell`       | Glass bells with a long shimmering tail                                            | no           |
| `glockenspiel`    | A steel bar under a hard mallet, bright and short                                  | no           |
| `gong`            | Gong around 104 Hz whose upper modes bloom after the strike; rings 4 s             | no           |
| `guzheng`         | A plucked zither with a bend into pitch                                            | no           |
| `hatClosed`       | Closed hi-hat tick                                                                 | no           |
| `hatOpen`         | Open hi-hat ringing about half a second                                            | no           |
| `hatPedal`        | Hi-hat closed with the foot: a short "chick"                                       | no           |
| `heartbeat`       | A soft, low heartbeat thud                                                         | no           |
| `hoover`          | Sustained rave lead that dives into the note from a fifth above; 2.5 s loop        | yes          |
| `kalimba`         | A thumb piano tine in a wooden box                                                 | no           |
| `kick`            | A felt-beater bass drum                                                            | no           |
| `lowString`       | A low bowed string: a dark body and no vibrato                                     | yes          |
| `marimba`         | A wooden bar under a soft mallet                                                   | no           |
| `musicBox`        | A plucked steel comb tooth, pure and thin                                          | no           |
| `mutedTrumpet`    | A trumpet into a Harmon mute: nasal, with a late vibrato                           | yes          |
| `organ`           | An organ from steady harmonic oscillators                                          | yes          |
| `pad`             | A soft synth pad                                                                   | yes          |
| `piano`           | An upright piano note that rings out                                               | no           |
| `pinkNoise`       | Even, rushing noise                                                                | yes          |
| `punchKick`       | Electronic kick: a fast pitch drop into a 52 Hz body, a click and drive            | no           |
| `reese`           | Sustained bass of two sawtooths phasing slowly; the loop holds four phasing cycles | yes          |
| `ride`            | A jazz ride cymbal: a ping over a long wash                                        | no           |
| `rim`             | A cross-stick rim click                                                            | no           |
| `riser`           | Noise sweep that builds for 2 s and peaks at its end                               | no           |
| `sawBass`         | Driven two-sawtooth bass with a sub                                                | no           |
| `sawPad`          | Sustained dark sawtooth pad with a slow swell                                      | yes          |
| `scratch`         | A vinyl scratch: a sung vowel dragged back and forth                               | no           |
| `shaker`          | An egg shaker                                                                      | no           |
| `snare`           | Snare: a tuned head around 190 Hz under a bright noise crack                       | no           |
| `stab`            | Short chord stab through a fast filter                                             | no           |
| `supersaw`        | Sustained lead of seven detuned sawtooths                                          | yes          |
| `synthTom`        | Synth tom that drops into its note within 30 ms; `rootNote` 45                     | no           |
| `theatreOrgan`    | A cinema organ pipe on a deep tremulant                                            | yes          |
| `tom`             | A tuned low tom at MIDI note 43                                                    | no           |
| `toyPiano`        | A struck steel rod, clear and a little sour                                        | no           |
| `uprightBass`     | A gut string plucked with a finger                                                 | no           |
| `vibraphone`      | Aluminium bars that ring for seconds                                               | no           |
| `whistle`         | A tin whistle with breath and a delayed vibrato                                    | yes          |
| `whiteNoise`      | Bright, hissing noise                                                              | yes          |
| `woodblock`       | Hollow, dry woodblock; `rootNote` 81                                               | no           |

`synthInstruments` from `@yagejs-addons/synth/instruments` contains every
definition when the application needs the complete catalogue.

A small acoustic band, registered under the aliases a song or a cue
plays:

```ts yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin } from "@yagejs-addons/synth";
import {
  accordion,
  fiddle,
  lowString,
  musicBox,
  piano,
} from "@yagejs-addons/synth/instruments";

engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    instruments: { accordion, fiddle, lowString, musicBox, piano },
    sounds: {
      piano: piano.sound(),
      squeezebox: accordion.sound({ frequency: 220 }),
      melody: fiddle.sound({ frequency: 440, seed: 3 }),
      cello: lowString.sound({ frequency: 65.406391, volume: 0.25 }),
      chime: musicBox.sound({ frequency: 1046.502261 }),
    },
  }),
);
```

Among the percussion and electronic instruments, the sustained voices and
the bass, acid and stab notes follow `frequency`; the drums and effects
ignore it. A small kit, played through the cue player, so a closed hat
chokes the open one and repeated hits vary:

```ts yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin } from "@yagejs-addons/synth";
import {
  hatClosed,
  hatOpen,
  punchKick,
  snare,
} from "@yagejs-addons/synth/instruments";

engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    instruments: { punchKick, snare, hatClosed, hatOpen },
    sounds: {
      kick: punchKick.sound(),
      snare: { sound: snare.sound(), variants: 3 },
      hat: { sound: hatClosed.sound({ volume: 0.2 }), variants: 4 },
      openHat: hatOpen.sound({ volume: 0.2 }),
    },
    cues: {
      kick: { voices: 2 },
      snare: { variants: 3, gainJitter: 0.1 },
      hat: { variants: 4, voices: 2, gainJitter: 0.2 },
      openHat: { voices: 1 },
    },
  }),
);
```

```ts yage-context="component"
import { SynthCuePlayerKey } from "@yagejs-addons/synth";

const cues = this.use(SynthCuePlayerKey);
cues.play("kick");
cues.play("openHat"); // rings for about half a second
// On the next beat, the closed hat chokes the open one:
cues.stop("openHat", 0.02);
cues.play("hat", { pan: 0.2 });
```

Options are `frequency` (default 261.625565 Hz), `seed` (default 1), and
`volume` (default 0.3). Drums and noise ignore pitch, and their definitions
have `pitched: false`. A pitched instrument's sample reports `rootNote`, the
MIDI pitch of its frequency (440 Hz is 69). The tuned percussion sounds at a
fixed pitch and reports it as `rootNote`: tom 43, synthTom 45, woodblock 81
and anvil 84. Rendering accepts sample rates
8000–96000 Hz, frequency 20–min(4000, sampleRate/4) Hz, volume 0–1, and
uint32 seeds.

```ts
import { flute } from "@yagejs-addons/synth/instruments";
const sample = flute.render({ frequency: 440, seed: 17 }, 44100);
console.log(sample.samples.length, sample.loopStart, sample.loopEnd);
console.log(sample.rootNote); // 69
```

`renderSynthSample(sound, sampleRate?, instruments?, recipes?)` renders an
instrument or recipe descriptor, patch, patch array or jingle. Both sets
default to empty; a name absent from its set throws naming it. The same
third argument applies to `renderSynthInstrument`, `renderSynthSound` and
`synthBuffer`, and the fourth to `renderSynthSound` and `synthBuffer`.
Patches and jingles need neither set.

`sampleBuffer(sample)` creates an AudioBuffer. Samples of the instruments
with a sustain loop in the table include sustain regions in seconds. SynthPlugin registers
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
- `renderAdditive({ frequency, seed, harmonics, breath, vibratoCents? = 8.6,
scoopCents? = -3 }, sampleRate)`: `{ samples, loopStart, loopEnd }`, two
  seconds, normalised to 0.9, the loop six whole vibrato cycles (5.1 Hz) from
  0.6 s. `vibratoCents` (swelling in from 0.15 s) and `scoopCents` (gliding
  home with a 25 ms time constant) apply with `breath` only, each -1200..1200.
  A breath voice's pitch also wanders by up to 0.9 cents. A harmonic whose
  highest pitch (vibrato + upward scoop + 0.9 cents) reaches 0.45 × sampleRate
  is left out. Throws outside the instrument ranges (sampleRate 8000–96000,
  frequency 20–min(4000, sampleRate/4)) and when the fundamental's highest
  pitch reaches 0.45 × sampleRate, so an accepted note keeps its fundamental.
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
- `renderPiano({ frequency, seed?, detune? = 6 (cents), brightness? = 0.5,
hardness? = 0.5, body? = 0.6, sustain? = 1, damper? (s), maxDuration? (s)
}, sampleRate)`: an upright piano note from struck, detuned, slightly
  inharmonic strings with a hammer thump; rings longer in the bass. Loudness
  normalised (`normalizeLoudness` to 0.24, ceiling 0.95). The 0–1 options
  throw outside 0–1; frequency must be at least 20 Hz and leave its
  fundamental below the band limit (min(0.45 × sampleRate, 7000–17000 Hz,
  rising with brightness and hardness)), or it throws.
- `renderBowed({ frequency, seed?, attack?, vibratoRate?, vibratoCents?,
vibratoDelay?, scoopCents?, scoopTime?, bowNoise?, formants?: { frequency,
q, gain }[], dry?, dryCutoff?, loopStart?, loopEnd? }, sampleRate)`: a
  bowed string through body resonances; defaults are a violin.
  `vibratoCents` and `scoopCents` are -1200 to 1200, and the highest pitch
  they reach must stay below 0.45 × sampleRate. `loopEnd` is at most 60 s;
  the render allocates about `(loopEnd + 0.06) × sampleRate` samples. Returns
  `{ samples, loopStart, loopEnd }` (sample indices, phase-matched loop),
  peak about 0.85, ready to return from `defineInstrument`.
- `renderSynth({ frequency, duration, oscillators: { wave: "sawtooth" |
"square" | "pulse", semitones?, cents?, hz?, gain?, unison? (1–16),
spread? (cents), width?, widthModulation?: { rate, depth } }[], sub?,
pitchEnvelope?: { semitones, time }, cutoff, envelopeOctaves,
filterEnvelope, q, keyTrack?, amplitudeEnvelope, drive?, seed? },
sampleRate)`: subtractive synthesis. Envelopes are `{ attack, decay,
sustain }`: a linear attack, then an exponential fall (time constant
  `decay`) to `sustain` (0–1). `duration` is at most 60 s.
  `pitchEnvelope.semitones` is -48 to 48; an oscillator or the sub whose
  pitch at the envelope's start reaches 0.45 × sampleRate is left out. The low-pass cutoff is `cutoff ×
(frequency/110)^keyTrack × 2^(envelopeOctaves × filter envelope)`. Not
  normalised.
- `timeStretch(input, sampleRate, factor, { frame? = 0.025, search? = 0.01 })`:
  a new buffer `factor` (0.25–4) times as long at the same pitch (WSOLA),
  for slowing a voice line without deepening it. `input` must be a
  `Float32Array`, `frame` 0.005–0.2 s and `search` 0–0.05 s. A factor within
  0.001 of 1 returns a copy; an input shorter than one frame is resampled to
  the new length, which changes its pitch.
- `loudestWindowRms(buffer, sampleRate, window = 0.03)`: the RMS of the
  loudest `window` seconds, a loudness measure for one-shots. Read-only: a
  bad input gives an undefined result. `normalizeLoudness(buffer,
sampleRate, targetRms, ceiling = 0.97)` scales the buffer in place to that
  loudness, then `limit`s it to the ceiling; silence stays silent. It throws
  for a sample that is not finite.
- Effect blocks mix into an existing buffer from `at` seconds and return
  it; a block running past the end is cut off. Those with noise take the
  recipe's `random`:
  - `addTone(out, sampleRate, { at, duration, frequency, glideTo?, wave?:
"sine" | "triangle" | "square" | "sawtooth", gain, attack?, release?,
t60?, vibrato?: { rate, depth (cents, 0–1200) } })`.
  - `addThump(out, sampleRate, { at, frequency, glideTo, sweep?, t60, gain,
attack? })`: a sine with a falling pitch, to the end of the buffer.
  - `addNoise(out, sampleRate, random, { at, duration, gain, attack?, t60?,
release?, filter?: { mode: SynthSvfMode, frequency, sweepTo?, q?, sweep?:
(progress) => Hz }, shape?: (progress) => gain, darken? (Hz) })`.
  - `addClick(out, sampleRate, random, { at, gain, length? = 0.0015 })`.
  - `addPing(out, sampleRate, { at, frequency, partials, gain, duration,
attack?, strike?, strikeFrequency?, seed })`: `renderModal` mixed in.
    `synthMaterials.metal | glass | wood | coin` are frozen partial lists;
    `ringPartials(partials, factor)` scales their decay times.
  - `addGrains(out, sampleRate, random, { at, span, count, length: [min,
max], frequency: [min, max], q?, gain, bunch?, fade? })`: scattered noise
    grains.
  - `addTear(out, sampleRate, random, { at, duration, gain, frequency, rate
})`: noise gated by random micro-rips.
  - `addChirp(out, sampleRate, { at, duration, frequency, glideTo, gain,
trill?: { rate, depth } })`: a sine glide under a bell-shaped envelope.
  - Every block throws, naming the input, before it changes a sample; a
    `shape` or `sweep` function that returns a value that is not finite
    throws too, leaving the buffer as it was. Pitches (`frequency`,
    `glideTo`, and the top of a vibrato or trill) must be below half the
    sample rate; a trill's depth is 0–1.

A recipe built from the blocks:

```ts
import {
  addClick,
  addGrains,
  addThump,
  defineRecipe,
  normalizeLoudness,
} from "@yagejs-addons/synth/render";

export const rockfall = defineRecipe("rockfall", ({ sampleRate, random }) => {
  const out = new Float32Array(Math.round(0.6 * sampleRate));
  addThump(out, sampleRate, {
    at: 0,
    frequency: 110,
    glideTo: 45,
    t60: 0.3,
    gain: 0.8,
  });
  addClick(out, sampleRate, random, { at: 0, gain: 0.5 });
  addGrains(out, sampleRate, random, {
    at: 0.02,
    span: 0.45,
    count: 24,
    length: [0.003, 0.02],
    frequency: [400, 3500],
    gain: 0.3,
  });
  return normalizeLoudness(out, sampleRate, 0.25, 0.9);
});
```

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

## Recipes

A recipe is a free-form sound effect: a render function that returns samples
at the level the sound plays. Define it in a module that imports only from
`@yagejs-addons/synth/render`, so the browser, a worker and Node can load it:

```ts
import type {
  SynthRecipeContext,
  SynthRecipeDefinition,
  SynthRenderResult,
} from "@yagejs-addons/synth/render";

declare function defineRecipe<Name extends string>(
  name: Name,
  render: (context: SynthRecipeContext) => SynthRenderResult, // Float32Array | { samples, loopStart, loopEnd }
): SynthRecipeDefinition<Name>;

interface Context extends SynthRecipeContext {
  readonly sampleRate: number;
  readonly seed: number; // uint32, default 1
  readonly step: number; // ladder step from 0, default 0
  readonly family: string | undefined; // the family being rendered
  readonly random: () => number; // seeded from `seed`, in [0, 1)
}
```

- `def.sound({ seed?, step?, family? })` is a `SynthRecipeSound<Name>`
  (`{ recipe: Name, ... }`), part of `SynthSound`. `def.render(options?,
sampleRate?)` returns a `SynthSample`.
- The definition throws before calling the function for a sampleRate outside
  8000–96000, a seed that is not uint32, a step that is not an integer ≥ 0
  and an empty family. It throws, naming the recipe, for a result that is
  not a `Float32Array` or loop object, no samples, a bad loop, or any sample
  that is not finite or lies outside [-1, 1]. Samples are used as returned:
  no volume scaling, no root note.
- Take every random choice from `random`, so a descriptor renders the same
  samples on the main thread, in a worker and in Node.
- Recipe sets (`SynthRecipeBank`) resolve by `name` like instrument banks.
  `SynthPlugin({ recipes })`, `serveSynthWorker(instruments, recipes)`,
  `renderSynthRecipe(sound, sampleRate?, recipes?)`, and the fourth argument
  of `renderSynthSample`, `renderSynthSound` and `synthBuffer` take the set;
  `parseSynthSound`'s third argument checks portable recipe data against it.
- A recipe that throws during `SynthPlugin` rendering, on the main thread or
  in the worker, is recorded on the error boundary as
  `{ kind: "Synth recipe renderer", event: <name> }` and stops rendering.

```ts yage-group="recipes" yage-file="sounds.ts"
import { biquad, defineRecipe } from "@yagejs-addons/synth/render";

/** A coin chime that climbs a whole tone per ladder step. */
export const coin = defineRecipe("coin", ({ sampleRate, step }) => {
  const out = new Float32Array(Math.round(sampleRate * 0.15));
  const frequency = 988 * 2 ** ((2 * step) / 12);
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    out[i] = 0.4 * Math.exp(-t * 25) * Math.sin(2 * Math.PI * frequency * t);
  }
  return out;
});

/** A breaking rock: seeded noise, brighter for crystal. */
export const crack = defineRecipe("crack", ({ sampleRate, family, random }) => {
  const out = new Float32Array(Math.round(sampleRate * 0.2));
  for (let i = 0; i < out.length; i++)
    out[i] = 0.5 * (random() * 2 - 1) * Math.exp((-i / sampleRate) * 25);
  biquad(out, "lowpass", family === "crystal" ? 6000 : 1200, 0.7, sampleRate);
  return out;
});
```

Plugin entries with `steps` and `families` render a recipe once per step and
family; `variants` adds seeds on top:

```ts yage-group="recipes" yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin } from "@yagejs-addons/synth";
import { coin, crack } from "./sounds.js";

engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    recipes: { coin, crack },
    sounds: {
      coin: { sound: coin.sound(), steps: 8 }, // coin.0 … coin.7
      crack: {
        sound: crack.sound({ seed: 40 }),
        families: ["soil", "crystal"],
        variants: 3, // crack.soil.1 … crack.crystal.3, seeds 40-42
      },
    },
  }),
);
```

`steps` (1–256) and `families` (distinct non-empty strings without `.`)
need a recipe sound and throw at construction otherwise, as does `steps` when
the descriptor already sets a `step`, or `families` when it sets a `family`. A take's alias is
`alias[.family][.step][.variant]`; `synthAlias(alias, { family?, step?,
root?, variant? })` builds one. It is a read-only lookup: it doesn't check the
parts against an entry.

```ts yage-context="component"
import { AudioManagerKey } from "@yagejs/audio";
import { synthAlias } from "@yagejs-addons/synth";

const audio = this.use(AudioManagerKey);
const combo = 3;
audio.play(synthAlias("coin", { step: Math.min(combo, 7) }));
audio.play(synthAlias("crack", { family: "crystal", variant: 2 }));
```

## Worker rendering and readiness

For many sounds, provide a dedicated module worker. Import the same
instrument and recipe definitions in the worker and the plugin so main-thread
fallback can render every sound. Empty sets support patches and jingles only:

```ts yage-group="recipes" yage-file="synth-worker.ts"
import { serveSynthWorker } from "@yagejs-addons/synth/worker";
import { flute } from "@yagejs-addons/synth/instruments";
import { coin } from "./sounds.js";
serveSynthWorker({ flute }, { coin }); // (instruments, recipes)
```

`./sounds.js` is the game's recipe module, as in [Recipes](#recipes).

Pass `worker: new Worker(new URL("./synth-worker.ts", import.meta.url),
{ type: "module" })` to SynthPlugin in a bundler that supports module workers.
The plugin owns and terminates that worker. With the default `startup:
"await"`, engine startup awaits every sound; play sources only after startup
(see [Render order and background startup](#render-order-and-background-startup)).
With no worker, it renders on the main thread using the same seeded
functions. If the worker fails or stalls, the samples it already returned are
kept and the rest render on the main thread.

`plugin.getDiagnostics()` reports state, mode, completed/total, fallbackReason
and failure. Worker transport errors or inactivity (default `workerTimeout:
5000` ms) fall back to main-thread rendering with an explicit reason. Invalid
sound data throws at construction. Destruction cancels pending work and
removes registered aliases. A plugin installs once: `getDiagnostics().state`
moves `idle` → `rendering` → `ready`, or to `failed`, and `failed` and
`disposed` are final. A second `install()` throws
`SynthPlugin.install: the plugin is <state>; a plugin installs once.` A
renderer that destroys the plugin stops rendering; nothing it returned is
registered.

## Render order and background startup

```ts
import type {
  SynthPluginConfig,
  SynthVariantEntry,
} from "@yagejs-addons/synth";

interface Config extends SynthPluginConfig {
  sampleRate?: number; // 8000–96000, default 44100; impulses ignore it
  startup?: "await" | "background"; // default "await"
}
interface Entry extends SynthVariantEntry {
  sampleRate?: number; // this entry's rate, 8000–96000. Default: the plugin's
  priority?: number; // lower renders first; ties keep config order. Default 0
}
```

- `"await"`: `install` resolves after every sound renders, and registers them
  all at once in config order. A failure rejects the install with nothing
  registered.
- `"background"`: `install` resolves after checking the config, without
  rendering. Sounds then render in priority order, the main-thread path
  yielding to the event loop before each one, and each alias registers as it
  finishes. A failure stops rendering and the plugin moves to `failed`;
  aliases already registered stay until destroy and their `whenReady` still
  resolves. It is
  reported through the error boundary (`kind: "SynthPlugin background
render"`, unless an instrument or recipe threw and is already recorded) and
  in `getDiagnostics().failure`.
- `plugin.whenReady(aliases?)`: `Promise<void>` that resolves once every named
  alias (default: all of the plugin's aliases) is registered. It rejects when
  `install` or rendering fails first or the plugin is destroyed, and throws at once for an
  alias the config doesn't produce. Calls resolve in the order their aliases
  register, so they follow priority.
- `plugin.aliases` lists what is registered so far. `getDiagnostics().total`
  counts rendered samples, not impulses.
- Construction checks every alias, entry option, the startup mode, the
  instrument and recipe names, and each take's descriptor with
  `parseSynthSound`'s limits (instrument frequencies against the entry's
  sample rate too), so bad data never reaches a background render. Options
  that don't apply to an entry throw instead of being ignored.

```ts yage-context="engine"
import { AudioManagerKey, AudioPlugin } from "@yagejs/audio";
import { SynthPlugin, synthPresets } from "@yagejs-addons/synth";
import { pad } from "@yagejs-addons/synth/instruments";

const synth = new SynthPlugin({
  startup: "background",
  instruments: { pad },
  sounds: {
    click: { sound: synthPresets.uiClick(), priority: -1 },
    drone: { sound: pad.sound({ frequency: 110 }), priority: 5 },
  },
});
engine.use(new AudioPlugin());
engine.use(synth);
await engine.start(); // doesn't wait for the drone

await synth.whenReady(["drone"]);
engine.context
  .resolve(AudioManagerKey)
  .play("drone", { loop: true, channel: "music" });
```

## Keymaps for music instruments

A keymap entry renders a pitched instrument at several MIDI roots, so a
music instrument transposes each note from the nearest sample:

```ts
import type { SynthKeymapEntry, SynthKeymapSample } from "@yagejs-addons/synth";

interface Keymap extends SynthKeymapEntry {
  roots: readonly number[]; // distinct integer MIDI notes 0–127
  variants?: number; // takes per root: same pitch, seeds +0, +1, …
  sampleRate?: number;
  priority?: number;
}
declare function synthKeymap(
  alias: string,
  roots: readonly number[],
  variants?: number,
): SynthKeymapSample[]; // { source, rootNote }[]
```

Aliases are `alias.<root>` (no `variants`) or `alias.<root>.<variant>`. Each
registers the root as its `rootNote`. `synthKeymap` returns them in roots
order, variants together, which is the `samples` shape of a
`@yagejs-addons/music` instrument: a note picks the nearest root and rotates
its variants. The entry throws at construction for a sound that is not an
instrument descriptor, an unpitched instrument, a bad root, a root outside
the instrument's frequency range (20–min(4000, sampleRate/4) Hz at the
entry's rate), or `steps`, `families` or `detune`.

```ts yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin, synthKeymap } from "@yagejs-addons/synth";
import { electricPiano } from "@yagejs-addons/synth/instruments";
import type { MusicArrangedSong } from "@yagejs-addons/music";

engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    instruments: { electricPiano },
    sounds: {
      keys: { sound: electricPiano.sound(), roots: [48, 60, 72], variants: 2 },
    },
  }),
);

// Play it with a MusicComponent once the engine has started.
export const song: MusicArrangedSong = {
  id: "night",
  bpm: 92,
  instruments: { keys: { samples: synthKeymap("keys", [48, 60, 72], 2) } },
  arrange: () => ({
    notes: [{ beat: 0, instrument: "keys", note: 64, duration: 2 }],
  }),
};
```

## Reverb impulses

```ts
import type { SynthImpulse, SynthReverbSpec } from "@yagejs-addons/synth";

declare function renderReverbImpulse(
  spec: SynthReverbSpec,
  sampleRate: number, // 8000–192000; the playing context's rate
  seed?: number, // uint32, default 1
): SynthImpulse; // { channels: [left, right], sampleRate }, each channel scaled to unit energy
declare function impulseBuffer(impulse: SynthImpulse): AudioBuffer; // stereo

interface Spec extends SynthReverbSpec {
  seconds?: number; // 0.05–10, default 1.6
  preDelay?: number; // seconds of silence first, < seconds, default 0.012
  attack?: number; // swell after the pre-delay, default 0.012
  t60Low?: number; // low-band decay to -60 dB, (0, 60], default 1.3
  t60High?: number; // high-band decay, default 0.7
  crossover?: number; // Hz between the bands, default 1800
  lowpass?: number; // Hz, default 6500, or 0.45 × the sample rate when that is lower
  highpass?: number; // Hz, default 160
  // A band you set must be below sampleRate/2; a default band is lowered to
  // 0.45 × sampleRate when it would not fit, so `{}` renders at every rate.
  early?: { count?: number; window?: number; level?: number }; // 8, 0.05 s, 0.5
}
```

`renderReverbImpulse` is on `/render` and the root. A `ConvolverNode` needs an
impulse at its context's sample rate, so the `SynthPlugin` entry
`{ impulse: spec, seed? }` renders at `AudioManager.sampleRate`, ignoring the
plugin's `sampleRate`, and registers a stereo buffer. Impulses render
synchronously during `install` in either startup mode, before the other
sounds: roughly 15–150 ms each, longer for a longer room. They take no
`variants`, `priority` or `sampleRate`. A bad seed or spec field throws at
construction; a band frequency you set at or above half the context's rate
throws at install, before anything registers. A spec that renders silence (a
pre-delay that fills the impulse with no early reflections) throws.

The `@yagejs/audio` convolver insert normalises any impulse to an even level
itself, so the room's loudness comes from the insert and the send levels;
the unit energy of each channel matters where the samples are used directly.

A convolver insert names a registered impulse when its channel is created, so
add the impulse once the alias exists:

```ts yage-context="engine"
import { AudioManagerKey, AudioPlugin } from "@yagejs/audio";
import { SynthPlugin } from "@yagejs-addons/synth";

engine.use(
  new AudioPlugin({
    channels: {
      sfx: { sends: { reverb: 0.3 } },
      reverb: { inserts: [{ id: "room", type: "convolver" }] },
    },
  }),
);
engine.use(
  new SynthPlugin({
    sounds: {
      hall: { impulse: { seconds: 2.4, t60Low: 2, t60High: 1 }, seed: 41 },
    },
  }),
);
await engine.start();

engine.context.resolve(AudioManagerKey).setInsert("reverb", "room", {
  impulse: "hall",
});
```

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

`parseSynthSound(unknown, instruments?, recipes?)` validates and copies portable instrument,
recipe, patch, layer and jingle data. Instrument and recipe names must be
present in the supplied sets; a recipe's step is an integer 0–255 and its
family 1–64 characters.
Unknown fields throw. Portable data limits duration
and delay to 30 seconds each, layers to 32 patches, and jingles to 256 notes
within 60 seconds. Volumes are 0–1 and seeds are uint32.

Flute, clarinet and whistle combine authored harmonic spectra with breath
noise and pitch motion; the whistle sets a deeper vibrato and a wider scoop
with `renderAdditive`'s `vibratoCents` and `scoopCents`. Organ combines
harmonic oscillators. All four include a sustain region and use the
package's MIT license.
