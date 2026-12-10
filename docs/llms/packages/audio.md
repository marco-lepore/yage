# @yagejs/audio

Depends on `@yagejs/core`. Native Web Audio playback with audio-clock scheduling.
The module imports in Node; installing `AudioPlugin` requires browser Web Audio.
Assets contain `AudioBuffer`. Recorded and generated sources share one graph.

## Setup

```ts yage-context="engine"
import { AudioPlugin } from "@yagejs/audio";

engine.use(
  new AudioPlugin({
    masterVolume: 1, // default: 1, finite 0–1
    channels: {
      sfx: { volume: 1 },
      music: { volume: 0.7 },
    },
    autoPause: true, // default: true — pause all audio while the host is inactive
  }),
);
```

## Unlock & Automatic Pause

AudioPlugin requests resume on pointer, touch and keyboard gestures. Resume may be asynchronous. Booked sources wait on the frozen context clock. Use `onUnlock` to wait for a running context:

```ts yage-context="scene-enter"
import { AudioManagerKey } from "@yagejs/audio";

const audio = this.use(AudioManagerKey);
const startMusic = () => {
  audio.play("music/title", { channel: "music", loop: true });
};

audio.isUnlocked(); // boolean — AudioContext.state === "running"
audio.onUnlock(startMusic);
audio.offUnlock(startMusic); // remove a pending listener (disposer from onUnlock also works)

audio.autoPause = true; // default true — pause all audio while the host is inactive
```

- `onUnlock(cb)` fires synchronously if already unlocked; otherwise once, when the context next starts running: after the first gesture, or when audio held for an inactive host resumes. Returns a disposer.
- `isUnlocked()` is `false` before the first gesture, while audio is held for an inactive host, and until the context has resumed after the host becomes active again.
- `autoPause` holds all audio while `Host.active` is `false`: the app is in the background, the page is hidden, or the window is unfocused. Playback continues from where it stopped, and channel and handle volume, mute and pause are left as the player set them. A gesture while the host is inactive does not end the hold; a context no gesture has unlocked stays suspended after it.
- Pausing scenes is a scene-lifecycle concern, not an audio one: use `SceneManager.autoPause` (see `core.md`).

## Asset Factory

```ts
import { sound } from "@yagejs/audio";

const CoinSfx = sound("assets/coin.wav");
// Add to scene preload: readonly preload = [CoinSfx];
```

## AudioManager

```ts yage-context="scene-enter"
import { AudioManagerKey, sound } from "@yagejs/audio";
import type { AudioPlayOptions } from "@yagejs/audio";

const CoinSfx = sound("assets/coin.wav");
const opts: AudioPlayOptions = { channel: "sfx" };
const audio = this.use(AudioManagerKey);

// Play — takes a `sound()` handle or the alias string it registers
const handle = audio.play(CoinSfx, {
  channel: "sfx",
  volume: 1, // 0–1
  gain: 1, // 0–16 linear, fixed for the sound's life
  loop: false,
  speed: 1,
});
const next = audio.crossfade(handle, "music/next", {
  duration: 1.2,
  channel: "music",
  loop: true,
});
audio.playOnce(CoinSfx, opts); // skips playback if already playing
const request = audio.requestOnce(CoinSfx, opts); // one releasable request for shared playback
audio.playRandom([CoinSfx, "assets/step.wav"], opts); // random pick

request.active; // boolean
request.release({ fadeOut: 0.02 }); // fade only if this is the final owner

// SoundHandle
handle.playing; // boolean
handle.channel; // readonly mixer channel
handle.volume; // get/set, per-sound volume before the channel multiplier
handle.gain; // readonly, the `gain` the sound was played with
handle.speed; // get/set
handle.paused; // get/set
handle.muted; // get/set
handle.fadeTo(0, { duration: 0.6, stopOnComplete: true }); // returns void
handle.stop();

// Stop
audio.stop(handle);
audio.stopChannel("sfx");
audio.stopAll();

// Master and channel volume
audio.masterVolume = 0.5;
audio.masterVolume; // get/set, default: 1
audio.getChannelNames(); // readonly string[], fresh snapshot in creation order
audio.setChannelVolume("music", 0.5);
audio.getChannelVolume("music");

// Mute
audio.muteChannel("sfx");
audio.unmuteChannel("sfx");
audio.muteAll();
audio.unmuteAll();

// Pause
audio.pauseChannel("music");
audio.resumeChannel("music");
```

Automation options: `{ at?: number; duration?: number; curve?: "linear" | "exponential" }`.
`at` is absolute audio-context seconds; omitted or past automation times mean
now. Duration defaults to 0. An explicit past `crossfade` start throws.
Exponential ramps require positive endpoints. `fadeTo` requires duration and
optionally `stopOnComplete` (only with target 0); it returns void. A later
volume write (`volume`, `setVolume`, `fadeTo`) that starts before that fade
ends replaces it and cancels its stop. `stop(at)` replaces only the fade's
stop; the ramp continues.

`AudioConfig.masterVolume?: number` sets the initial master volume (default 1).
`AudioManager.masterVolume` accepts finite values from 0 to 1 and throws before
changing state for invalid inputs. Playback level is `masterVolume × master.gain
× (volume × gain of the channel and every ancestor) × SoundHandle.volume ×
SoundHandle.gain`. Master volume affects this manager's playing and
future sounds, including channels created later. It preserves channel and
sound volumes, active fades, and mute/pause state. It does not control external
audio contexts or playback outside this manager.

`getChannelNames(): readonly string[]` returns a fresh snapshot of configured
and subsequently created channels in creation order, including silent channels.
Playing a sound or setting a channel's volume, mute or pause state creates an
unknown channel. `getChannelVolume(name)` returns 1 for an unknown channel
without creating it.

`SoundHandle.volume` is the 0–1 value before channel and master gains. Writes
replace future automation from the supplied `at` onward. Setting the current
value cancels a ramp. `crossfade` fades the incoming sound from 0 to its target,
fades and stops the outgoing sound, and returns the incoming handle immediately.
It inherits the outgoing channel unless a channel is supplied.

Fades run on audio time, independent of scene pause and game time scale.
Context suspension freezes time. Handle/channel pause holds playback position
and automation until resume. Invalid numeric inputs throw before state changes.

`play`, `playOnce`, `requestOnce`, and `playRandom` throw naming the alias when no sound is registered under it — a typo, or playback before the asset finished preloading. Preload it with `sound(path)` or register it with `registerSound(alias, buffer)`.

`hasSound(ref)` reports whether an alias is registered, which is the check those throws make. It takes an alias or a `sound()` handle, so a game that assembles an alias at runtime — one variant per surface, per weapon, per language — can choose a fallback rather than risk the throw. It reports nothing about whether audio is audible: the browser's autoplay unlock is `isUnlocked()`, and mute is `muteChannel` / `muteAll`.

`playOnce` and `requestOnce` share one playback for each alias and channel.
`playOnce` holds one implicit owner; repeated calls return the same
`SoundHandle` without adding owners. Each `requestOnce` call returns an
independent `SoundRequestHandle`. Releasing a request stops the shared sound
only when no requests or `playOnce` owner remain. Natural completion makes all
request handles inactive and calls `onEnd` for each request that was still
active. A released request receives no callback. Stopping the shared
`SoundHandle`, its channel, or all audio makes every request inactive.

`request.release({ fadeOut: seconds })` accepts `SoundRequestReleaseOptions`.
`fadeOut` must be finite and non-negative; omitting it or passing zero stops
immediately when the final owner releases. Other requests and `playOnce` owners keep the recording playing
at its current volume. Only the final request's fade applies.

The final request remains `active` through its fade, then becomes inactive when
the sound stops or ends. A released request receives no `onEnd` callback,
including if the recording ends during its fade. A new `requestOnce` or
`playOnce` call during the fade starts a fresh recording. Channel controls still
apply to both recordings.

## Mix levels: gain beside volume

`volume` (0–1) is the player's setting: a Music slider. `gain` (linear 0–16,
that is up to +24 dB; default 1) is the authored level the game's mix gives a
sound, a channel or the master output. The two multiply; a mix change never takes the player's slider
away from where they left it.

```ts yage-context="engine,scene-enter"
import {
  AudioManagerKey,
  AudioPlugin,
  dbToGain,
  gainToDb,
} from "@yagejs/audio";

engine.use(
  new AudioPlugin({
    master: { gain: dbToGain(-3) }, // MasterConfig
    channels: {
      voice: { volume: 1, gain: dbToGain(6) }, // ChannelConfig.gain: 0–16
    },
  }),
);

const audio = this.use(AudioManagerKey);
audio.setChannelGain("music", dbToGain(-6), { duration: 1 }); // automation options
audio.getChannelGain("music"); // number; unknown channels report 1
gainToDb(audio.getChannelGain("voice")); // ≈ 6
audio.outputLatency; // seconds from audio clock to speakers; 0 offline
```

- `setChannelGain(name, gain, automation?)`: same timing, curve and pause rules
  as `setChannelVolume`; creates an unknown channel. Throws
  `AudioManager.setChannelGain: gain must be a finite number from 0 to 16, got <x>.`
  before any change, as does an exponential ramp from or to 0.
  `createChannel(name, { gain })`, configured channels
  and `master.gain` validate the same range.
- `play(ref, { gain })` (`AudioPlayOptions.gain`, also `playOnce`,
  `requestOnce`, `playRandom`, `crossfade`): the sound's own gain, multiplied
  with its `volume`. Use it to raise one quiet recording; `volume` stays 0–1.
  Fixed for the sound's life: `SoundHandle.gain` is readonly, and `setVolume`,
  `fadeTo` and `release` move only the volume. `playOnce` and `requestOnce`
  check the options of every call as `play` does and throw before adding an
  owner; a call that joins a sound already playing keeps that sound's gain,
  volume and other options. Throws
  `AudioManager.play.gain: gain must be a finite number from 0 to 16, got <x>.`
  before a sound is created.
- `MAX_GAIN`: 16, the largest gain of a sound, a channel or the master output.
- `getDiagnostics().channels[i].gain`: current gain.
- `dbToGain(db)`: `10 ** (db / 20)`; `-Infinity` → 0; throws for `NaN`,
  `Infinity` and values whose gain is not finite (above about 6000 dB). `gainToDb(gain)`: `20 * log10(gain)`; 0 → `-Infinity`; throws for
  a negative or non-finite gain.
- `outputLatency`: `AudioContext.outputLatency`, else `baseLatency`, else 0
  (offline renders report 0). Add it to `currentTime` to time a visual to what
  the player hears.
- Master gain is fixed at construction; `masterVolume` stays the runtime master
  control.

## Inserts: filters and compressors

A channel's signal path: voices and child channels → `inserts` in order →
volume × gain → mute → parent channel (or master). Master: channels →
`master.inserts` → `masterVolume × master.gain` → output. `master.gain` above
1 comes after a master limiter, so it can push the output past the limiter's
threshold and clip. A channel without
inserts builds no extra nodes. The chain is fixed when the channel is created;
`setInsert` changes settings.

```ts yage-context="engine,scene-enter"
import { AudioManagerKey, AudioPlugin } from "@yagejs/audio";

engine.use(
  new AudioPlugin({
    channels: {
      music: {
        volume: 0.7,
        inserts: [
          // FilterInsert: kind lowpass|highpass|bandpass|peaking|lowshelf|highshelf|notch
          { id: "muffle", type: "filter", kind: "lowpass", frequency: 20000 },
          // CompressorInsert
          { id: "glue", type: "compressor", threshold: -18, ratio: 3 },
        ],
      },
    },
    master: {
      inserts: [
        {
          id: "limiter",
          type: "compressor",
          threshold: -1,
          ratio: 20,
          knee: 0,
          attack: 0.001,
          release: 0.1,
        },
      ],
    },
  }),
);

const audio = this.use(AudioManagerKey);
audio.setInsert("music", "muffle", { frequency: 600 }, { duration: 0.4 }); // ramps
audio.setInsert(
  "music",
  "muffle",
  { frequency: 20000 },
  {
    duration: 0.4,
    curve: "exponential",
  },
);
audio.setInsert("music", "glue", { threshold: -24, makeupDb: 2 }); // steps
audio.setMasterInsert("limiter", { threshold: -2 });
```

- `FilterInsert`: `frequency` Hz, 0 to sampleRate/2 (required); `q`
  0.0001–1000 (default 1); `gainDb` −40–40 (default 0, peaking and shelves).
- `CompressorInsert`: `threshold` dBFS −100–0 and `ratio` 1–20 (required);
  `knee` dB 0–40 (default 30); `attack` / `release` s 0–1 (defaults 0.003 /
  0.25); `makeupDb` −24–24 (default 0). The browser's compressor adds its own
  makeup gain; YAGE cancels it, so levels below the threshold pass at unity and
  `makeupDb` is the only makeup. A limiter is a compressor with ratio 20, knee
  0 and a fast attack; it is not a brick-wall true-peak limiter.
- `setInsert(channel, id, values, automation?)`: filter `frequency`, `q`,
  `gainDb` ramp with the automation's `at`, `duration`, `curve`. Compressor
  settings step at `at`; a non-zero `duration` throws. A paused channel holds
  the change until it resumes. `setMasterInsert(id, values, automation?)` is
  the same for master inserts.
- Authored errors before anything changes: duplicate or empty insert id,
  unknown type or kind, missing required setting, a setting the insert type
  does not have, out of range or non-finite (`AudioManager.setInsert: filter
insert "muffle": frequency must be a finite number from 0 to 22050, got
30000.`), unknown channel (`setInsert` never creates one) or insert id.
- `getDiagnostics()`: `channels[i].inserts` and `master.inserts` list
  `{ id, type, reduction? }`; `reduction` is a compressor's current gain
  reduction in dB (≤ 0). `master` also reports `volume` and `gain`.

## Sends and convolution reverb

A send copies a channel's output, after its volume, gain and mute, into another
channel at a linear level from 0 to 4 (+12 dB). A `convolver` insert outputs
only the reverberated sound, so it goes on a channel the others send to.

```ts yage-context="engine,scene-enter"
import { AudioManagerKey, AudioPlugin, sound } from "@yagejs/audio";

// Impulse responses at the context's sample rate; a scene preloads them.
const Hall = sound("assets/ir/hall.wav");
const Cave = sound("assets/ir/cave.wav");

engine.use(
  new AudioPlugin({
    channels: {
      // Sends may name channels configured after them.
      sfx: { sends: { reverb: 0.3 } }, // ChannelConfig.sends: target → 0–4
      reverb: {
        inserts: [{ id: "room", type: "convolver" }], // ConvolverInsert; silent until it has an impulse
      },
    },
  }),
);

// In the scene, once Hall and Cave are preloaded:
const audio = this.use(AudioManagerKey);
audio.setInsert("reverb", "room", { impulse: Hall });
audio.setChannelSend("music", "reverb", 0.15, { duration: 1 }); // automation options
audio.getChannelSend("music", "reverb"); // number; 0 for no send
audio.setInsert("reverb", "room", { impulse: Cave }, { duration: 0.8 }); // crossfade
```

- `setChannelSend(name, target, level, automation?)`: same timing and pause
  rules as `setChannelVolume`; creates an unknown source channel. Throws for an
  unknown target (`AudioManager.setChannelSend: unknown target channel "x".`),
  a level outside 0–4, or a send that would feed the source back into itself
  through parent and send edges, before anything changes. A level of 0 on a
  send that does not exist does nothing (no channel, no send).
- `ChannelConfig.sends` targets must be configured or already exist; a
  configured cycle throws `AudioManager: channel sends form a cycle: a -> b ->
a.` before anything changes.
- Removing a channel removes its sends and every send into it.
- `ConvolverInsert.impulse?: SoundRef`: a registered buffer with 1, 2 or 4
  channels whose sample rate equals the context's (`audio.sampleRate`), else an
  authored error before anything changes; without
  one the insert is silent. `AudioPlugin` builds the graph at install, before
  any scene preloads, so a configured `impulse` must be added with
  `registerSound` first; a preloaded impulse is set with `setInsert`. `setInsert(channel, id, { impulse }, automation?)`
  crossfades linearly from the current reverb to the new one over `duration`
  (a zero duration switches at once and can click). The old reverb keeps
  sounding until its fade ends, and changes booked for different times each
  play their own impulse. Booking the impulse already booked last does
  nothing.
- `getDiagnostics().channels[i].sends`: `{ [target]: level }`; a convolver's
  insert entry carries `impulse`, the alias most recently booked (its fade may
  not have started yet).

## Ducking

`AudioConfig.ducks: DuckRule[]` lowers target channels while the source
channel's sounds (including its child channels') play. Web Audio has no
sidechain: the duck is computed from each sound's booked start and expected
end (duration, offset, speed automation, `stopAt`, `release`), so it starts
exactly with booked sounds and renders offline. To duck on big hits only,
route them to a child channel and name it as the source.

```ts yage-context="engine,scene-enter"
import { AudioManagerKey, AudioPlugin } from "@yagejs/audio";

engine.use(
  new AudioPlugin({
    channels: {
      voice: {},
      "sfx/impact": { parent: "sfx" },
    },
    ducks: [
      {
        id: "dialogue", // unique
        source: "voice", // channel and its child channels
        target: ["music", "sfx"], // string | string[]; not the source, under it, or above it
        amountDb: -9, // −60–0
        attack: 0.08, // s
        release: 0.6, // s
        hold: 0.25, // s after the last sound ends; default 0
        lead: 0.05, // s before a booked start; default 0
      },
      {
        id: "impact",
        source: "sfx/impact",
        target: "music",
        amountDb: -6,
        attack: 0.005,
        release: 0.4,
        window: 0.3, // "sound" (default) | seconds from each start
      },
    ],
  }),
);

const audio = this.use(AudioManagerKey);
audio.play("sfx/boom", { channel: "sfx/impact" }); // ducks music
audio.duck("music", { amountDb: -12, hold: 1.5 }); // AudioDuckOptions
const release = audio.holdDuck("dialogue"); // () => void
release(); // then hold and release follow
```

- Overlapping sounds merge into one duck. Ducks of different rules on one
  channel multiply.
- `stop()`, `release()`, `setSpeed()`, a booked stop and pausing a source
  sound or channel recompute the duck; pausing counts as the sound ending
  (hold, then release); resuming counts as a new start. Pausing a target
  leaves its duck running on the audio clock.
- `duck(target, { amountDb, at?, attack? = 0.05, hold, release? = 0.3 })`: an
  explicit duck on an existing channel; a later call on the same target
  replaces the rest of an earlier one from its own `at`.
- `holdDuck(ruleId)`: holds a rule down until the returned function runs (for
  a trigger with no sound, such as text dialogue); the function is idempotent.
- Authored errors before anything changes: empty or duplicate rule id, unknown source
  or target, a missing or non-string `target`, a target under its source or
  a source under one of its targets (it would duck its own trigger), `amountDb` outside −60–0, negative or
  non-finite times, `window` not `"sound"` or > 0; `duck` on an unknown channel;
  `holdDuck` for an unknown rule; `createChannel` of a rule's target under that
  rule's source, or of a rule's source under one of its targets. Rule errors in
  `AudioConfig.ducks` throw when the engine starts (`AudioPlugin` builds the
  manager at install). A numeric `window` counts from the booked start moved by any
  pause.
- `getDiagnostics().channels[i].ducks`: `{ rule: string | null; gain }[]`
  (`null` for `duck()`).
- Bookings, not output level: a muted or zero-volume source sound still ducks
  its targets.
- `lead` applies to sounds booked ahead with `at`; a duck never starts before
  the call that booked, resumed or held its sound, so a sound that plays now,
  `holdDuck()` and a resumed sound ramp down over `attack` from the call.

## Runtime sounds

**`registerSound(alias, buffer)` / `unregisterSound(alias)`** — register a runtime-generated `AudioBuffer` under an alias so it resolves and plays exactly like a preloaded sound, through the same `AudioManager` channels, mute, and automatic pause. Audio analogue of the renderer's `registerTexture(key, texture)`.

```ts yage-context="scene-enter"
import { registerSound, AudioManagerKey } from "@yagejs/audio";
import { synthBuffer, synthPresets } from "@yagejs-addons/synth";

// Any code that produces an AudioBuffer; here, @yagejs-addons/synth
const buffer = synthBuffer(synthPresets.shoot());
registerSound("shoot", buffer);

const audio = this.use(AudioManagerKey);
audio.play("shoot");
```

Semantics:

- Runtime buffers are not persisted by YAGE. If game-owned save data contains
  an alias, re-register the buffer under that alias before reconstructing
  playback.
- Callable at module scope, before `AudioPlugin` installs: the buffer is available once a manager is created.
- Registered aliases are engine-global and live until `unregisterSound(alias)`.
- `unregisterSound` is a no-op for aliases it never registered. An `AudioBuffer` has no destroy step, so unlike `unregisterTexture` there is nothing to release beyond the alias itself.
- Re-registering an alias replaces the entry.
- Registering an alias already used by a loaded sound asset throws. Unloading
  that asset removes its alias; already-playing voices retain their buffer.

## SoundComponent

Entity-bound audio. Auto-stops on entity destroy.

```ts yage-context="entity"
import { SoundComponent, sound } from "@yagejs/audio";

const CoinSfx = sound("assets/coin.wav");

entity.add(
  new SoundComponent({
    alias: CoinSfx.path,
    channel: "sfx",
    playOnAdd: true,
    loop: false,
    volume: 1,
  }),
);

// Control
const sc = entity.get(SoundComponent);
sc.play(); // returns SoundHandle
sc.stop();
sc.handle; // SoundHandle | null

// Read the config back (also what the Inspector reports for the component)
sc.alias;
sc.channel;
sc.loop;
sc.volume;
```

## Exact scheduling, layers and diagnostics

- `audio.currentTime`, `audio.sampleRate`: context seconds and samples/second.
- `play(ref, { at, offset, stopAt, loopStart, loopEnd, pan, ... })`: absolute start,
  buffer offset, absolute stop, loop region in seconds, stereo pan −1..1.
  Past starts begin now and increment `lateStarts`. `stop()` cancels booked starts.
- `audio.random`: the `RandomService` `playRandom` picks with (global live, the
  seeded one an offline render passes).
- `handle.started`: true once the sound has played past its booked start
  (paused time does not count), before the earliest of its booked stop
  (`stop(at)`, `release`, a `stopOnComplete` fade), its end and now. It keeps
  its value after the sound ends, so a sound stopped or released before its
  start stays `false`, even when its end is reported late.
- `handle.scheduled`: true while a live sound waits for a booked start that is
  still ahead, on the same pause-aware basis as `started`: a sound paused
  (itself or its channel) before its start stays scheduled until it is resumed
  and reaches the moved start. A sound played without `at`, or with a past
  `at`, is never scheduled. Never true together with `started`; at the start
  instant both are false. False once the sound ended or was stopped, and for a
  sound whose booked stop comes at or before its start.
  `getDiagnostics().scheduledVoices` counts these.
- `handle.playing` includes paused and booked voices. `handle.setVolume`, `setSpeed`, `setPan` accept automation
  options. Speed must remain finite and positive at Web Audio's 32-bit float
  precision. `release({ at?, duration? }?)` (`SoundReleaseOptions`; `at`
  defaults to now, `duration` to 0.05 s) fades to zero and stops; duration 0
  stops at `at`. `stop(at?)` can book a stop.
- `createChannel(name, { parent?, volume? })`: unique named channel; parent must
  already exist. `removeChannel(name)` stops and removes descendants.
- `channelVoiceCount(name): number`: sounds of the channel and its child
  channels that are playing, paused or booked; drops as each one finishes.
  After `stopChannel(name, at)` it drops once those sounds finish, not at
  `at` itself. A paused sound stays counted until it is resumed and
  finishes, or is stopped without a time. Read-only: an unknown channel
  reports 0 and is not created.
- Parent gain/mute changes affect booked voices. Parent pause/stop propagates.
  Configured channels augment defaults `sfx: 1`, `music: 0.7`.
- `setChannelVolume(name, volume, automation?)`: gain automation on all voices.
- `registerSound(alias, buffer, metadata?: SoundMetadata)`: `{ loopStart?,
loopEnd?, rootNote? }`. The loop pair is the default sustain region used when
  `play` sets `loop: true` (play options override it). `rootNote` is the MIDI
  pitch at the original rate; the music addon transposes against it.
- `getSoundMetadata(ref): SoundMetadata | undefined`: copy of the registered
  loop points and root note; `undefined` for an unregistered alias.
- `getSoundDuration(ref): number | undefined`: length in seconds of the
  registered sound; `undefined` for an unregistered alias.
- `addScheduler((now, horizon) => void): () => void`: independent of scene time.
  Defaults: `AudioConfig.lookahead = 0.12`, `tickInterval = 0.025` seconds;
  both positive finite, interval < lookahead. The plugin owns timer cleanup.
- `updateSchedule(now?, horizon?)`: explicitly book work, including offline plans.
- `getDiagnostics()`: state/time, active/scheduled voices, schedulerCount,
  lateStarts, channels and recent callback failures. Inspector extension `audio`
  exposes `getDiagnostics`. Unlock, scheduler, channel-pause and `onEnd`
  callbacks run through the engine's ErrorBoundary.
- `dispose()` stops voices and releases nodes, subscribers and pending unlocks.

## Offline graph rendering

```ts
import { renderAudio, measureAudio } from "@yagejs/audio";
const buffer = await renderAudio(
  { duration: 3, sampleRate: 44100, channels: 2 },
  (audio) => {
    const voice = audio.play("loop", { loop: true, volume: 0.2 });
    voice.setSpeed(1.5, { at: 1, duration: 0.5 });
    voice.release({ at: 2.5, duration: 0.2 });
  },
);
const metrics = measureAudio(
  [buffer.getChannelData(0), buffer.getChannelData(1)],
  buffer.sampleRate,
);
```

`renderAudio(options, plan)` returns `Promise<AudioBuffer>`; optional `mix` is
`AudioConfig`. Preload/register sources first. Book every operation synchronously
in the plan. Native offline rendering uses the same graph, including configured
inserts, without a timer; nothing that is not configured renders (no implicit
compressor or limiter). `measureAudio` returns duration, samplePeak, rms,
clippedSamples (absolute value >= 1), nonFiniteSamples. These are sample metrics,
not true peak or standardized loudness. Only the supplied plan is reproduced.
Native rendering can differ by small floating-point amounts between runs or
browsers; compare measurements with a numerical tolerance.

`sampleRate` defaults to 44100. A convolver impulse must match the render's
rate, and a file decoded for the live context has the device's rate (often
48000): pass `sampleRate: audio.sampleRate` (the live manager's rate) or the
render throws the sample-rate error.

The plan runs at audio time 0, so a "now" call in it acts at 0: `stop()`,
`stopAll()`, `release()` without `at` or `duck()` without `at` in the plan
silence or change the render from its first sample. Book a time (`stop(at)`,
`release({ at })`, `stopAt`), or act at a checkpoint:

```ts
import { createRandomService } from "@yagejs/core";
import { renderAudio } from "@yagejs/audio";
import type { SoundHandle } from "@yagejs/audio";

let loop: SoundHandle | undefined;
const buffer = await renderAudio(
  {
    duration: 3,
    random: createRandomService(7), // RandomService for playRandom; default global
    checkpoints: [1, 2], // see the rules below
    onCheckpoint: (audio, time) => {
      // time: as listed; audio.currentTime: the next 128-sample block
      // boundary at or after it, where "now" calls act
      if (time === 1) audio.playRandom(["sfx/a", "sfx/b"]);
      if (time === 2) loop!.stop();
    },
  },
  (audio) => {
    loop = audio.play("loop", { loop: true });
  },
);
```

- `OfflineAudioOptions.random?: RandomService`: a seeded service renders the
  same `playRandom` picks every time.
- `checkpoints?: readonly number[]` with `onCheckpoint?(audio, time)`: the
  render pauses at each time, calls back, then continues. The render pauses
  only on 128-sample block boundaries, so each checkpoint runs at the first
  boundary at or after its time (at 44100 Hz, 0.2 runs at about 0.20027).
  Before rendering, these throw: a non-finite or negative time, two
  checkpoints that round up to the same boundary or out of order, one whose
  boundary is at or past the end of the render, and checkpoints without
  `onCheckpoint`. A throw in `onCheckpoint` rejects the render. Call
  `audio.updateSchedule()` there to advance schedulers.

## Custom automation and pause-aware sequencing

`onChannelPause(name, callback)` reports effective channel pause, including its
parents. It calls the callback immediately and on changes, and returns an
unsubscribe function. A sequencer can hold its transport while that channel is
paused. Callbacks use the audio error boundary.

`channelTime(name): number` is the audio clock with this channel's paused time
removed: `currentTime` minus every second paused by its own pause or an
ancestor's, including a pause in progress. It holds still while paused (and
while the audio clock is suspended). It is monotonic per name: a removed and
recreated channel, or an unknown one, has no paused time and reads
`currentTime`, so a start stored on the old channel still reads as past. Store
a start in it and compare later readings to space sounds across pauses; book
with `at: currentTime + (target - channelTime(name))`. Read-only: reading does
not create the channel.

`AudioTimeline` is the shared numeric automation planner used by audio controls
and the music addon. Construct it with an initial finite value. `set(value, at,
duration?, curve?)` replaces automation from `at`; `valueAt(time)`, `integral(from,
to)`, and `events(from)` query its value, area and detached future points.
`prune(time)` discards elapsed history; consume any required integral first.
`shift(from, delta)` holds the value at `from` and moves future points by `delta`.
`apply(param, now)` submits the timeline to an AudioParam. Queries require valid
finite times; results outside retained history are undefined. This planner does
not create an audio context or timer.

## Testing with fake audio

`@yagejs/audio/testing` (ESM only) runs a real `AudioManager` in Node, where
there is no Web Audio. `FakeAudioContext` records what the manager asks of its
nodes; it checks scheduling and wiring, not sound. Exports: `FakeAudioContext`,
`fakeBuffer(duration = 2)` (mono 44.1 kHz), `FakeAudioBuffer({ numberOfChannels?,
length, sampleRate })` (stub it as the global `AudioBuffer` for code that builds
buffers; `asBuffer()` types it), and the node doubles `FakeNode`, `FakeParam`,
`FakeSource`, `FakeBiquad`, `FakeCompressor`, `FakeConvolver`.

```ts yage-context="vitest"
import { AudioManager, registerSound } from "@yagejs/audio";
import { FakeAudioContext, fakeBuffer } from "@yagejs/audio/testing";

test("books a delayed start", () => {
  registerSound("blip", fakeBuffer(0.5));
  const context = new FakeAudioContext();
  const audio = new AudioManager(context.asContext());
  audio.play("blip", { at: 0.25 });
  expect(context.sources[0]!.startTime).toBe(0.25);
  context.currentTime = 1; // the test moves the clock
  context.sources[0]!.end(); // finish the source as the browser would
  audio.dispose();
});
```

`context.currentTime` is set by the test; sources record `startTime`, `offset`
and `stopTime`; `end()` fires a source's `onended`. `asContext()` returns the
fake typed as a `BaseAudioContext`.

## Recorded sound metadata and shared files

- `sound(path, metadata?: SoundMetadata): AssetHandle<AudioBuffer>` accepts
  paired `loopStart`/`loopEnd` in seconds and `rootNote` (MIDI 0–127). The
  metadata follows the handle through preloading into the registry.
- The sound loader and AssetManager own decoding, reference counting and
  unload. Handles for the same file must agree on their metadata.
- Engines on one page share a decoded file by path. Each engine's load adds
  one hold and plays the first decode. Each engine's unload or `AudioPlugin`
  destroy releases one, and the file is removed when none remain. A load of
  the same path with different metadata throws `Audio asset "<path>": another
engine loaded this file with metadata ...`.
