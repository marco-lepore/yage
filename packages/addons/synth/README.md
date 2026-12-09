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
- `defineRecipe` — free-form sound effects, rendered per ladder step and
  family.
- Background rendering in priority order, with `whenReady`.
- Keymaps for music instruments and generated reverb impulses.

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

`defineInstrument` from `@yagejs-addons/synth/render` turns a render function
into an instrument that works in `SynthPlugin`, a worker and music tracks.
The same entry exports DSP building blocks
(`renderString`, `renderModal`, `renderAdditive`, `renderMetal`,
`renderNoise`, `renderPiano`, `renderBowed`, `renderSynth`, filters, level
tools, `normalizeLoudness` and `timeStretch`):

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

## Recipes, ladders and families

`defineRecipe` from `@yagejs-addons/synth/render` turns any render function
into a sound effect. It receives `{ sampleRate, seed, step, family, random }`
and returns samples at the level the sound plays:

```ts yage-group="readme-recipes" yage-file="sounds.ts"
import { defineRecipe } from "@yagejs-addons/synth/render";

/** A coin chime that climbs a whole tone per combo step. */
export const coin = defineRecipe("coin", ({ sampleRate, step }) => {
  const out = new Float32Array(Math.round(sampleRate * 0.15));
  const frequency = 988 * 2 ** ((2 * step) / 12);
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    out[i] = 0.4 * Math.exp(-t * 25) * Math.sin(2 * Math.PI * frequency * t);
  }
  return out;
});
```

A plugin entry with `steps` renders one take per step, and `families` one
per family; `synthAlias` names the take to play:

```ts yage-group="readme-recipes" yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin } from "@yagejs-addons/synth";
import { coin } from "./sounds.js";

engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    recipes: { coin },
    sounds: { coin: { sound: coin.sound(), steps: 8 } }, // coin.0 … coin.7
  }),
);
// Later, from a component: audio.play(synthAlias("coin", { step: combo }))
```

The `add…` effect blocks (`addTone`, `addThump`, `addNoise`, `addClick`,
`addPing` with `synthMaterials`, `addGrains`, `addTear`, `addChirp`) mix
layers into a recipe's buffer from a start time. Take every random choice
from `random`, so a recipe renders the same samples on the main thread and
in a worker. A recipe that throws is recorded on the
engine's error boundary and stops rendering.

## Background rendering

Large sound sets lengthen boot. `startup: "background"` lets the engine start
while sounds render, lowest `priority` first, and `whenReady(aliases?)`
resolves when they are playable. A `sampleRate` on an entry overrides the
plugin's for that entry:

```ts yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin, synthPresets } from "@yagejs-addons/synth";

const synth = new SynthPlugin({
  startup: "background",
  sounds: {
    click: { sound: synthPresets.uiClick(), priority: -1 },
    ambience: { sound: synthPresets.wind({ duration: 8 }), sampleRate: 22050 },
  },
});
engine.use(new AudioPlugin());
engine.use(synth);
await engine.start();
await synth.whenReady(["click"]);
```

## Keymaps and reverb impulses

A keymap entry `{ sound, roots, variants }` renders a pitched instrument at
several MIDI roots. `synthKeymap(alias, roots, variants)` lists those aliases
with their root notes, in the `samples` shape a `@yagejs-addons/music`
instrument takes. An entry `{ impulse: spec, seed }` renders a stereo reverb
impulse at the audio context's sample rate for a `convolver` insert;
`renderReverbImpulse(spec, sampleRate, seed)` renders one yourself:

```ts yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";
import { SynthPlugin, synthKeymap } from "@yagejs-addons/synth";
import { electricPiano } from "@yagejs-addons/synth/instruments";

engine.use(new AudioPlugin());
engine.use(
  new SynthPlugin({
    instruments: { electricPiano },
    sounds: {
      keys: { sound: electricPiano.sound(), roots: [48, 60, 72] },
      hall: { impulse: { seconds: 2.4 }, seed: 41 },
    },
  }),
);
// Music instrument samples: keys.48, keys.60 and keys.72 with their root notes.
export const keys = { samples: synthKeymap("keys", [48, 60, 72]) };
```

## Worker rendering and readiness

For many sounds, provide a dedicated module worker. Import the same
instrument and recipe definitions in the worker and the plugin so
main-thread fallback can render every sound. Empty sets support patches and
jingles only:

```ts
import { serveSynthWorker } from "@yagejs-addons/synth/worker";
import { flute } from "@yagejs-addons/synth/instruments";
serveSynthWorker({ flute }); // recipes go in a second set: serveSynthWorker({ flute }, { coin })
```

Pass `worker: new Worker(new URL("./synth-worker.ts", import.meta.url),
{ type: "module" })` to SynthPlugin in a bundler that supports module workers.
The plugin owns and terminates that worker. With the default
`startup: "await"`, engine startup awaits every sound; play sources only
after startup, or use `startup: "background"` and `whenReady`. With no worker, it renders on the main
thread using the same seeded functions.

`plugin.getDiagnostics()` reports state, mode, completed/total, fallbackReason
and failure. Worker transport errors or inactivity (default `workerTimeout:
5000` ms) fall back to main-thread rendering with an explicit reason. Invalid
sound data throws when the plugin is created. Destruction cancels pending work and removes
registered aliases. A plugin installs once: after a failed install it stays failed, and a failed or destroyed plugin cannot be installed again.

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
present in the supplied sets.
Unknown fields throw. Portable data limits duration
and delay to 30 seconds each, layers to 32 patches, and jingles to 256 notes
within 60 seconds. Volumes are 0–1 and seeds are uint32.

Flute, clarinet and whistle combine authored harmonic spectra with breath
noise and pitch motion; the whistle sets a deeper vibrato and a wider scoop
with `renderAdditive`'s `vibratoCents` and `scoopCents`. Organ combines
harmonic oscillators. All four include a sustain region and use the
package's MIT license.
