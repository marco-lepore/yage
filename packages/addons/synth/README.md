# @yagejs-addons/synth

Procedural sound effects for YAGE (`@yagejs-addons` scope, independently
versioned, NOT in the engine `fixed` group). A sound is a plain parameter
object; the addon renders it to samples, wraps them in an `AudioBuffer`, and
registers it with `@yagejs/audio` under an alias — so it plays through the
engine's channels, volumes, mute, and automatic pause exactly like a preloaded
file. No audio assets, no `AudioContext` of its own.

## Install

```bash
npm install @yagejs-addons/synth
npm install @yagejs/core @yagejs/audio # engine peers (single install, reused)
```

Peers: `@yagejs/core` and `@yagejs/audio`, both required. The addon needs the
`registerSound` API from `@yagejs/audio`. No runtime deps, no `/presenters`
subpath — there is nothing to draw.

## 5-minute setup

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
    audio.play("explosion");
    audio.playRandom(synthVariantAliases("shoot", 4)); // a slightly different shot each time
  }
}
```

Every alias is rendered once at install, before the browser's first-gesture
unlock. Playing is the normal `AudioManager` API — nothing new to learn.

## Tuning a sound

A preset returns plain data, so a different gun is a one-number edit:

```ts
import { synthPresets } from "@yagejs-addons/synth";

synthPresets.shoot({ frequency: 900, gain: 0.5 });
```

Overrides are typed by the preset's shape: patch fields for a one-voice or
layered sound (landing on the lead voice), the shared voice plus
`noteDuration`/`noteSpacing` for a note sequence like `victory`. `gain` scales
every voice of any preset at once.

Or write the patch yourself:

```ts
import { renderSynthPatch, synthBuffer } from "@yagejs-addons/synth";
import { registerSound } from "@yagejs/audio";

const zap = {
  wave: "square",
  frequency: 1200,
  glideTo: 200,
  duration: 0.09,
} as const;

registerSound("zap", synthBuffer(zap)); // outside the plugin config
const samples = renderSynthPatch(zap); // plain Float32Array — assert on it in a test
```

`renderSynthPatch` is pure math: no WebAudio, no `Math.random`, no engine import.
The same patch always renders the same samples, which is what makes a sound
unit-testable.

## What's in the box

- `SynthPatch` — one voice: oscillator (`sine`/`square`/`sawtooth`/`triangle`/`noise`),
  exponential pitch glide, noise mix, filter with an optional sweep, attack +
  exponential release, volume, delay, seed.
- Layering — an array of patches plays as one sound, each voice with its own
  `delay`.
- `SynthJingle` — a note sequence baked into one buffer (victory stings,
  two-note pickups).
- `synthPresets` — shoot, hit, explosion, hurt, pickup, coin, jump, land,
  dash, powerup, footstep (stone/wood/grass), uiClick, uiBlip, alarm, victory,
  defeat, roomTone, wind, dialogueBeeps.
- `synthVariants` / a `variants: n` config entry — several detuned takes of
  one sound, for `playRandom`.
- `seamless: true` — renders a loop-clean buffer for ambient beds, played with
  `loop: true`.

Full reference: `docs/llms/synth.md` in this package, and
[yage.dev/addons/synth](https://yage.dev/addons/synth/).

Buffers are rendered once and played back; per-play variation comes from
`variants` and the `speed` play option.

## Cues

`SynthPlugin`'s `cues` option sets a policy per sound: random takes, a voice
limit that fades out the oldest, a minimum interval, a stagger, pitch and gain
jitter, a pitch ladder, and transposition into the music's key. The plugin
registers a `SynthCuePlayer` under `SynthCuePlayerKey`. A cue can play any
registered sound, synthesized or loaded from a file.

```ts yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin, synthPresets } from "@yagejs-addons/synth";

engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    sounds: { coin: synthPresets.coin() },
    cues: {
      coin: { stagger: 0.04, voices: 3, ladder: { semitones: [0, 4, 7, 12] } },
    },
  }),
);
```

```ts yage-context="component"
import { SynthCuePlayerKey } from "@yagejs-addons/synth";

this.use(SynthCuePlayerKey).play("coin", { step: 2 }); // 7 semitones up
```

`stop("coin")` fades out every sound of the cue, stolen and booked ones
included. The interval and stagger count on the channel's own clock
(`audio.channelTime`), so they hold still while the channel is paused.

## Loops

`defineLoop` describes a continuous sound whose gain, filters, voice volumes
and speeds follow one 0–1 value. `LoopSound` plays one for its entity on a
private child channel, and fades it out and removes the channel on disable
and destroy.

```ts
import { Component, Entity } from "@yagejs/core";
import { defineLoop, LoopSound } from "@yagejs-addons/synth";

// "rumble" is a registered noise bed, e.g. synthPresets.roomTone().
const crowd = defineLoop({
  filters: [{ id: "tone", kind: "lowpass", frequency: [400, 3000] }],
  voices: [{ sound: "rumble", volume: [0.2, 1], randomStart: 4 }],
});

class CrowdLevel extends Component {
  level = 0;
  update(): void {
    this.entity.get(LoopSound).set(this.level);
  }
}

class Crowd extends Entity {
  setup(): void {
    this.add(new LoopSound(crowd));
    this.add(new CrowdLevel());
  }
}
```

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

`defineInstrument` from `@yagejs-addons/synth/render` turns a render function
into an instrument that works in `SynthPlugin`, a worker and music tracks.
The same entry exports DSP building blocks
(`renderString`, `renderModal`, `renderAdditive`, `renderMetal`,
`renderNoise`, filters and level tools):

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

Pass it with `instruments: { harp }` and use `harp.sound()` in `sounds`. See
[Writing your own instrument](https://yage.dev/addons/synth/#writing-your-own-instrument) for the full
contract.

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
