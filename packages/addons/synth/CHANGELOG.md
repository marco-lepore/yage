# @yagejs-addons/synth

## 0.4.0

### Minor Changes

- [#540](https://github.com/marco-lepore/yage/pull/540) [`2d08b8a`](https://github.com/marco-lepore/yage/commit/2d08b8a666adcc766579b250d0a841b76b87ed0a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Play sounds by cue with a policy per cue.
  - `SynthPlugin` takes `cues` and registers a `SynthCuePlayer` under `SynthCuePlayerKey`. A cue can play any registered sound, synthesized or loaded from a file.
  - Per cue: `variants` (never the same take twice in a row), `voices` (a play over the limit stops the oldest), `minInterval`, `stagger`, `pitchJitter`, `gainJitter`, `gain`, `channel`, a pitch `ladder` (`semitones`, `base`, `wrap`, `gains`) and `musical`.
  - `play(id, { step, pitch, gain, pan, family })` returns the voice, or `undefined` when the interval or stagger drops the play. `keyShift` transposes musical cues; connect it to a music player's key in one line.
  - Random draws come from the audio manager's random service, so a seeded offline render repeats them.
  - The interval and stagger count on the cue channel's `channelTime`, so they hold still while the channel is paused, also after the spacing voice has ended. A play over the voice limit fades the oldest voice out from the new voice's start, so a staggered burst sounds whole; a paused voice, or one booked no earlier than the new one, stops at once. A booked voice stopped before its start spaces nothing.
  - `stop(id, fade?)` reaches every voice still alive, including stolen voices still fading and booked ones; a paused voice stops at once. `getVoices(id)` lists the voices that count toward the limit. A rejected or dropped play changes no cue state.
  - A cue whose channel does not exist throws when the player is built, before the plugin registers any sound.
  - A ladder's `semitones` and `gains` are checked at every index, so a hole in a sparse array throws naming it.
  - Cues and play options are checked at the entry and throw an error naming the cue and the field before any voice changes. A throwing `keyShift` or `sound` function is recorded through the `ErrorBoundary`.

- [#552](https://github.com/marco-lepore/yage/pull/552) [`970f6cb`](https://github.com/marco-lepore/yage/commit/970f6cb0d0cd75d078c999a8522bfe4182aabe70) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add ten acoustic instruments to the built-in catalogue in `@yagejs-addons/synth/instruments`.
  - Sustained, with a sustain loop: `accordion`, `fiddle`, `lowString` (a low bowed string with no vibrato), `mutedTrumpet`, `theatreOrgan` and `whistle`.
  - Struck, ringing out: `piano` (over `renderPiano`), `glockenspiel`, `musicBox` and `toyPiano`.
  - Each is a `defineInstrument` definition, so it takes the same `frequency`, `seed` and `volume` options with the same checks, works in `SynthPlugin`, a worker and music tracks, and renders the same samples for a seed on the main thread and in the worker.
  - The accordion's reeds and the theatre organ's ranks beat a whole number of times per loop at every pitch, so a held note joins its loop in phase.
  - An ESM bundle keeps only the instruments it imports by name.

  `renderAdditive` takes `vibratoCents` and `scoopCents` for its breath voices, each -1200 to 1200, and throws when the fundamental's highest pitch with them and its 0.9-cent pitch wander reaches 0.45 × the sample rate. Its sustain loop now holds six whole vibrato cycles, so the `flute`, `clarinet` and `organ` loops end a little earlier, and the flute and clarinet no longer jump in vibrato phase at the loop. A harmonic the vibrato would carry to 0.45 × the sample rate is now left out.

- [#553](https://github.com/marco-lepore/yage/pull/553) [`c920cac`](https://github.com/marco-lepore/yage/commit/c920cac05819b206653393fc2db0f76ab9371093) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add 26 percussion and electronic instruments to the built-in catalogue in
  `@yagejs-addons/synth/instruments`:
  - Percussion: `snare`, `breakSnare`, `hatClosed`, `hatOpen`, `hatPedal`,
    `crash`, `concertBassDrum`, `woodblock`, `anvil`, `gong`, `heartbeat`,
    `clockTick` and `clockTock`. The woodblock and the anvil sound at fixed
    pitches and report `rootNote` 81 and 84.
  - Electronic kit: `punchKick`, `synthTom` (`rootNote` 45, on pitch within
    30 ms of the hit), `scratch`, `riser` and `downlifter`.
  - Subtractive voices on `renderSynth`, which follow `frequency`: `sawBass`,
    `acid`, `acidAccent` and `stab`, and the sustained `reese`, `supersaw`,
    `sawPad` and `hoover`, which carry sustain loops that close in phase: the
    reese loop holds four beat cycles and a whole number of its sub's cycles,
    and the pad's and the hoover's pulse-width sweeps complete within the loop.

  Each one renders the same samples for a seed on the main thread and in the
  worker, and an ESM bundle that imports one keeps only that instrument.

- [#544](https://github.com/marco-lepore/yage/pull/544) [`8e0c742`](https://github.com/marco-lepore/yage/commit/8e0c7420835df5816f6cf2be230aa97bbbd6ca53) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add loops whose sound follows one 0–1 value.
  - `defineLoop({ channel, gain, filters, voices, smoothing, fadeIn, fadeOut, tick })` checks a loop at the entry. Gain, filter settings, voice volume and voice speed each take a fixed number or a `[at 0, at 1]` pair; frequency and speed follow a log scale.
  - `new SynthLoop(audio, definition, { value })` plays it on a private child channel with filter inserts and looping voices: noise beds, and `seamless` tones pitched by speed. `randomStart` draws a start offset from the audio manager's random service. `set(value, duration?)` ramps every setting; `stop(fade?)` fades out, then removes the channel, its inserts and everything played on it.
  - `new SynthLoop` checks, before creating anything, that each `randomStart` is shorter than its sound and that every filter frequency is at most half the audio sample rate.
  - The `tick` hook runs on every audio scheduler tick through `ErrorBoundary.wrapCallback`, and not while the loop's parent channel is paused. Pausing the parent channel also pauses the voices; stopping a loop while its channel is paused removes it at once, and a voice paused on its own stops at once when the loop stops. Filter ids may be any string, including `__proto__`.
  - A loop whose voices all end some other way (`stopAll`), or whose parent channel is removed, removes what is left and counts as stopped; later `set` calls do nothing. `set` to the current value without a duration changes nothing.
  - The `LoopSound` component owns one loop per entity: it starts on enable and stops on disable and destroy, keeping its value.
  - `mapSynthLoop(definition, value)` returns the settings at a value, without audio. Every mapped setting stays between its two ends and is exact at 0 and 1.
  - `defineLoop` rejects a speed that rounds to 0 at Web Audio precision, naming the field.

- [#542](https://github.com/marco-lepore/yage/pull/542) [`629cc09`](https://github.com/marco-lepore/yage/commit/629cc0978fc1433266f6803f8e2cd14c2fc83391) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add recipes, rendering control, keymaps and reverb impulses.
  - `defineRecipe(name, ({ sampleRate, seed, step, family, random }) => samples)`
    on `/render` makes free-form sound effects. Recipe descriptors are part of
    `SynthSound`; `SynthPlugin({ recipes })`, `serveSynthWorker(instruments,
recipes)`, `renderSynthRecipe` and a new last argument of
    `renderSynthSample`, `renderSynthSound`, `synthBuffer` and `parseSynthSound`
    take the recipe set. A throwing recipe is recorded on the error boundary as
    `"Synth recipe renderer"`.
  - Plugin entries `{ sound, ... }` gain `steps` and `families` (recipes only),
    `sampleRate` and `priority`; `variants` is now optional. `synthAlias` names
    a take.
  - `startup: "background"` lets engine startup continue while sounds render in
    priority order, each alias registering as it finishes;
    `plugin.whenReady(aliases?)` resolves once they are playable. Background
    failures are reported through the error boundary.
  - Keymap entries `{ sound, roots, variants }` render a pitched instrument per
    MIDI root; `synthKeymap(alias, roots, variants)` returns the music addon's
    instrument `samples`.
  - `renderReverbImpulse(spec, sampleRate, seed)` and `impulseBuffer`, plus a
    plugin entry `{ impulse, seed }` rendered at the audio context's sample rate.
    Default bands are lowered to 0.45 × the sample rate when they would not
    fit, so the default room renders at every rate; bands the game sets must
    be below half the rate.

  Behaviour changes: the `SynthPlugin` constructor now checks the whole
  config: alias collisions, entry options (options that don't apply throw
  instead of being ignored), instrument and recipe names, and every take's
  descriptor against `parseSynthSound`'s limits and, for instruments, the
  entry's sample rate. These used to fail at `install` or during rendering.
  The plugin `sampleRate` must be 8000–96000. A plugin installs once: a
  failed install is final (`getDiagnostics().state` stays `"failed"`), it
  rejects pending `whenReady` calls, and a second `install()` throws. A
  renderer that destroys the plugin stops rendering and nothing more is
  registered. When a worker fails part-way,
  the samples it already returned are kept and only the rest render on the
  main thread. An instrument render function that returns something other
  than a `Float32Array` or loop object throws an authored error.

- [#546](https://github.com/marco-lepore/yage/pull/546) [`d5b3de2`](https://github.com/marco-lepore/yage/commit/d5b3de216cb3b0b116e6d4453abdee7f8d24fb7a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add rendering building blocks on `/render`.
  - `renderPiano`, `renderBowed` (with a phase-matched sustain loop) and
    `renderSynth` (subtractive: oscillators with unison and pulse width, a sub,
    a pitch envelope, an enveloped resonant low-pass, drive).
  - Effect blocks that mix into a recipe's buffer from a start time: `addTone`,
    `addThump`, `addNoise`, `addClick`, `addPing` with `synthMaterials` and
    `ringPartials`, `addGrains`, `addTear` and `addChirp`.
  - `loudestWindowRms` and `normalizeLoudness`.
  - `timeStretch`, which changes a sound's length without changing its pitch.
  - A `whiteNoise` instrument: a loopable white noise bed beside `pinkNoise`
    and `brownNoise`.

  The kick and brush tap now render their thump with `addThump`; their samples
  are unchanged.

  Every block validates at the entry: pitches stay below half the sample rate
  (vibrato, trills and the subtractive pitch envelope included),
  `renderSynth` durations and `renderBowed` loop ends are at most 60 seconds,
  `timeStretch` requires a `Float32Array` with bounded frame and search
  lengths, and `normalizeLoudness` requires finite samples.
  `synthMaterials` is frozen.

### Patch Changes

- [#418](https://github.com/marco-lepore/yage/pull/418) [`4f91952`](https://github.com/marco-lepore/yage/commit/4f9195241f58ac412c0c35b2ba5a55bab03de2de) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Render synth instruments in the game: 25 built-ins or the game's own.
  - Add 25 seeded instruments and noise sources: plucked strings, mallets, bells, electric piano, pad, flute, clarinet, organ, drums and percussion. Import them by name from `@yagejs-addons/synth/instruments`; an ESM bundle keeps only the instruments it imports. A `require()` of `@yagejs-addons/synth/instruments` loads all 25 instruments, because CommonJS cannot drop unused exports. Each definition has `sound(options)` for a portable descriptor and `render(options, sampleRate)` for samples with sustain loop points. A pitched instrument's sample reports `rootNote`, the MIDI pitch of its frequency; drums and noise have `pitched: false`, and the tuned tom reports the fixed pitch it sounds at.
  - `SynthPlugin` takes the definitions its sounds use through `instruments` and registers each alias with its sustain loop and root note. Installation awaits rendering. An optional module `worker` renders the sounds off the main thread, with a timeout, a main-thread fallback and `getDiagnostics()`.
  - `@yagejs-addons/synth/render` renders sounds without importing the engine, for Node tools and previews. `parseSynthSound` validates portable sound data. `@yagejs-addons/synth/worker` serves render requests inside a worker.
  - `defineInstrument(name, render, { pitched, rootNote })` on `@yagejs-addons/synth/render` makes a game's own instrument, usable in `SynthPlugin`, a worker and music tracks. The same entry exports the DSP building blocks: `renderString`, `renderModal`, `renderAdditive`, `renderMetal`, `renderNoise`, `biquad`, `svf`, `normalize`, `limit`, `saturate`, `dcBlock`, `fadeIn`, `fadeOut`, `prepareTonalLoop` and `seededRandom`. Each throws, naming the input, on a number that is not finite, before it changes any sample.
  - Instrument names are type parameters: `harp.sound()` is a `SynthInstrument<"harp">`, and with an inline `instruments` set, `SynthPlugin` and the render and parse functions reject a descriptor naming another instrument at compile time. A set resolves descriptors by each definition's `name`.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`67d3962`](https://github.com/marco-lepore/yage/commit/67d3962e4c1851459c4052d4ec9ce032b3540b0b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Describe the audio pause the engine applies in the terms `@yagejs/audio` uses.
  - The plugin's documentation comment, which ships in the package's type declarations, calls the pause a registered sound follows "automatic pause", the name of the `autoPause` option that controls it.

- [#549](https://github.com/marco-lepore/yage/pull/549) [`679ce82`](https://github.com/marco-lepore/yage/commit/679ce820cf75a079320eb448fc79158ae8942e53) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A stopped loop removes its channel only once nothing on it sounds any more, as the audio manager counts it. A one-shot played on `loop.channel` now finishes its fade, even when every loop voice was paused and stopped at once, or when the loop's voices were stopped from outside. The channel is removed at the latest when the stop's fade ends, so a sound paused on its own or played on the channel after the stop no longer holds it. `stop()` and `LoopSound` disable and destroy also work after the loop's voices were stopped from outside, fading out what still sounds on the channel. A `stop()` during a fade-out no longer restarts it: a shorter fade moves the end earlier and any other call is ignored, so a game that calls `stop()` every frame still ends the loop on time.

- Updated dependencies [[`3f8cfec`](https://github.com/marco-lepore/yage/commit/3f8cfeceb883f41fc3a19afc4865d2af16d23229), [`53fb802`](https://github.com/marco-lepore/yage/commit/53fb802a2183950c5765c97a1c11b0c8442318de), [`345fa2a`](https://github.com/marco-lepore/yage/commit/345fa2aeb68b990bd6af26ef3a99353f29f13f46), [`679ce82`](https://github.com/marco-lepore/yage/commit/679ce820cf75a079320eb448fc79158ae8942e53), [`7e6b07a`](https://github.com/marco-lepore/yage/commit/7e6b07a62e536216949d8afb97adff967176c35b), [`7067630`](https://github.com/marco-lepore/yage/commit/70676306090fbad5f5db4956d33532b84a4038a3), [`1dc1c3a`](https://github.com/marco-lepore/yage/commit/1dc1c3ab5df919f6d484fd361b398e2685561d0c), [`693fe3b`](https://github.com/marco-lepore/yage/commit/693fe3b380a303a83ac4129baccf5d84b4dc3300), [`0485e06`](https://github.com/marco-lepore/yage/commit/0485e063565e5843ae331580481c06e1c651ff6f), [`f1402c7`](https://github.com/marco-lepore/yage/commit/f1402c790a6a22d4c8a959e5dcbf602d42ec0d0f), [`95aa26e`](https://github.com/marco-lepore/yage/commit/95aa26ebc6d5301a19007623ddbc6318e737ec20), [`a87e2c9`](https://github.com/marco-lepore/yage/commit/a87e2c9fff481bccb473eb49efdc291d222e6e97), [`8d6aaf4`](https://github.com/marco-lepore/yage/commit/8d6aaf48d1729efb4a196aaa65063f9686c128f0), [`f1fd135`](https://github.com/marco-lepore/yage/commit/f1fd135688ad66a23b7ed49caebc8574c8fc877f), [`a3f9820`](https://github.com/marco-lepore/yage/commit/a3f98209aa06572323ff7f4f6b3e94b418d2dc0a), [`04603a7`](https://github.com/marco-lepore/yage/commit/04603a7a620a14876336c6054471f6dbd2d8a117), [`4e9028d`](https://github.com/marco-lepore/yage/commit/4e9028d589e43a157600b157a7605493fd63972b), [`3ad2ead`](https://github.com/marco-lepore/yage/commit/3ad2eadc2426245c50422328e1ec02472d827dbd), [`462d172`](https://github.com/marco-lepore/yage/commit/462d172b1b52b0ca9d50cd07607dd020be3f3079), [`3bd9fec`](https://github.com/marco-lepore/yage/commit/3bd9fec2ea419bc21a423c3802451e0ca80d2599), [`5317ff3`](https://github.com/marco-lepore/yage/commit/5317ff39cc3046753bc8284cac461cb58b25568d), [`8b3b135`](https://github.com/marco-lepore/yage/commit/8b3b1358e8592d82447927fecf9b842520f90007), [`77859c8`](https://github.com/marco-lepore/yage/commit/77859c8b19ce7bb86d74e318912fa48da7cfa75e), [`d9f1119`](https://github.com/marco-lepore/yage/commit/d9f1119186459f25786af0e78509f9fb4b21bdc3), [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`da918bb`](https://github.com/marco-lepore/yage/commit/da918bbb3042779088e082875dfb93ba45380a6a), [`73d6c1c`](https://github.com/marco-lepore/yage/commit/73d6c1c0104a8feec4dc4609ba444e8e3dd0863a), [`54dda37`](https://github.com/marco-lepore/yage/commit/54dda3729915eceed989fa031a19a55190aa5afb), [`1a0500d`](https://github.com/marco-lepore/yage/commit/1a0500d0b9e7d48d0e0d1c494e17d733b08c4bc8), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`05bdeb6`](https://github.com/marco-lepore/yage/commit/05bdeb644ef30f539a6bb89086bacdb8f22223da), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`45e268e`](https://github.com/marco-lepore/yage/commit/45e268e7bd934980173f18ea1de02a08f01684de), [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282), [`c6b3fe2`](https://github.com/marco-lepore/yage/commit/c6b3fe22637c5ecaa659818977f54bc6d29f3d74), [`351cb63`](https://github.com/marco-lepore/yage/commit/351cb63eb280860fc903237c33d9b1d37d4b9751), [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf), [`400d631`](https://github.com/marco-lepore/yage/commit/400d631250a7139da20b6e8235d83cce01f03355), [`baf2d43`](https://github.com/marco-lepore/yage/commit/baf2d4317e36f284787de78422ecf20b9bdb3d75), [`0d13328`](https://github.com/marco-lepore/yage/commit/0d13328ede51c248a2826c703e1363c9e3c0c98b), [`4f91952`](https://github.com/marco-lepore/yage/commit/4f9195241f58ac412c0c35b2ba5a55bab03de2de), [`d20459f`](https://github.com/marco-lepore/yage/commit/d20459f155720c165d1a58fbea95245d3ae34a56), [`1bdcdc6`](https://github.com/marco-lepore/yage/commit/1bdcdc629ca5d6219baa95c4cc75e217f377fa07), [`1d233ff`](https://github.com/marco-lepore/yage/commit/1d233ff1530c9bab8ae32d4ad5423318835397b0), [`285deae`](https://github.com/marco-lepore/yage/commit/285deaef0802d99db4344212becb5159cf953330), [`6b50108`](https://github.com/marco-lepore/yage/commit/6b50108c3fac00459f14d60c4f4079708fb905e3), [`b4b7da5`](https://github.com/marco-lepore/yage/commit/b4b7da5aacb69e700f56efd7383fc6a2ed9caf41), [`66f812e`](https://github.com/marco-lepore/yage/commit/66f812e4ec6b3a25a6ec08b4d6ac027d94d9c98b)]:
  - @yagejs/core@0.13.0
  - @yagejs/audio@0.13.0

## 0.3.0

### Patch Changes

- [#391](https://github.com/marco-lepore/yage/pull/391) [`c156b12`](https://github.com/marco-lepore/yage/commit/c156b127ceaa5d0c3ee625f83f3bbe7ff49cc530) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The `SynthJingleOverrides` documentation lists `duration` among the fields a jingle rejects, and points to `noteDuration` for note length.

- Updated dependencies [[`e34a1bb`](https://github.com/marco-lepore/yage/commit/e34a1bbcd6b07aeb517145eb170135179ee28020), [`a1d07ae`](https://github.com/marco-lepore/yage/commit/a1d07ae42d858cf8e94f4bb8414096bdd4a09c16), [`0c90d77`](https://github.com/marco-lepore/yage/commit/0c90d774bdbda47f5a95c92ab7aef11d7a19e7b9), [`6888d06`](https://github.com/marco-lepore/yage/commit/6888d06c6fdf2361f41c5521ebdda83dc833b6c4), [`15a7758`](https://github.com/marco-lepore/yage/commit/15a7758a96257cb49aae0110ee75c06ae396c71b), [`ba12b2f`](https://github.com/marco-lepore/yage/commit/ba12b2f0f851c2472abed23878b9598e57024d5f), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`8e2ea03`](https://github.com/marco-lepore/yage/commit/8e2ea031ab3dd93c2ae09177eb833e8ccd9a2681), [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642), [`04d3c6b`](https://github.com/marco-lepore/yage/commit/04d3c6b5ce20857ecebcbc8f6d3236d83bd9578b), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`847ce80`](https://github.com/marco-lepore/yage/commit/847ce80baad0ed2a18569db9f28f185c61ab7c35), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`5efe5f6`](https://github.com/marco-lepore/yage/commit/5efe5f6de138b71048e6f4752ed74647a9fc3e76), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`7ac9d9d`](https://github.com/marco-lepore/yage/commit/7ac9d9d0fd806e5ebd552b92ef9df7eb9b897210), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b)]:
  - @yagejs/audio@0.12.0
  - @yagejs/core@0.12.0

## 0.2.0

### Patch Changes

- Updated dependencies [[`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`19c794e`](https://github.com/marco-lepore/yage/commit/19c794e7afa941539efcb4d23d8a9ec49a5233b6), [`b73bc32`](https://github.com/marco-lepore/yage/commit/b73bc32e433f234871bec29ba4a9916194019200), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`c105024`](https://github.com/marco-lepore/yage/commit/c105024b5402c11dc36da52b08f6ab39354da8a5), [`c8ad215`](https://github.com/marco-lepore/yage/commit/c8ad215530681caeb63484cc07b118cd977a5ba5), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`7275620`](https://github.com/marco-lepore/yage/commit/7275620756183b22de3df1009e1e07615db9b40e), [`4bab66f`](https://github.com/marco-lepore/yage/commit/4bab66f0e34a387155bbc7168b048dcac167525f), [`cfde97d`](https://github.com/marco-lepore/yage/commit/cfde97de2c94416cb5bbab26a12f9c290e6b66cf), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`d557809`](https://github.com/marco-lepore/yage/commit/d557809b68735d1acb639dd9c56e00dec16920d0), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aed53f7`](https://github.com/marco-lepore/yage/commit/aed53f7f5679f824846dee3c55c0342f7f07cf98), [`ba57361`](https://github.com/marco-lepore/yage/commit/ba5736175e8b3e06157e680b4b66d10eb8d06823), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aaf1279`](https://github.com/marco-lepore/yage/commit/aaf1279455bc655681cf15c8edc64b1407b2a823), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8f11936`](https://github.com/marco-lepore/yage/commit/8f119362281bf31ab59b8b907816886922aaf18f), [`b087462`](https://github.com/marco-lepore/yage/commit/b087462ab2ae27bebb7ce274402c9e278f6d472a), [`8bb9e0b`](https://github.com/marco-lepore/yage/commit/8bb9e0b905017ac724f70fc8fe55014605563e88), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`ff52a8a`](https://github.com/marco-lepore/yage/commit/ff52a8a4816b18f7de5309ab08606183db67e071)]:
  - @yagejs/core@0.11.0
  - @yagejs/audio@0.11.0

## 0.1.0

### Minor Changes

- [#224](https://github.com/marco-lepore/yage/pull/224) [`290c989`](https://github.com/marco-lepore/yage/commit/290c98964233223be4ea238a99c6160a56dc67b6) Thanks [@marco-lepore](https://github.com/marco-lepore)! - New addon: `@yagejs-addons/synth` — procedural sound effects with no audio files.

  A sound is a plain parameter object (oscillator, pitch glide, noise mix, filter, attack + exponential release). `renderPatch` turns it into samples with plain math — no WebAudio, no unseeded randomness — so a sound is unit-testable, and `SynthPlugin` renders every entry in its config into an `AudioBuffer` and registers it with `@yagejs/audio`, giving it the engine's channels, volumes, mute, and blur auto-pause.

  Includes presets for the usual game cues (shoot, hit, explosion, hurt, pickup, coin, jump, land, dash, powerup, footstep, ui-click, ui-blip, alarm, victory, defeat, room tone), layered voices, note-sequence jingles, per-play pitch variation through `variants` + `playRandom`, and seamless ambient loops. Requires `@yagejs/core` and `@yagejs/audio` as peers.

### Patch Changes

- Updated dependencies [[`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da), [`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`f1048ab`](https://github.com/marco-lepore/yage/commit/f1048ab756feee84e593609521c3a58fcfc1c1a7), [`4a5b3b6`](https://github.com/marco-lepore/yage/commit/4a5b3b639ddcbb285b6a4733b89d27bcee14c50c), [`d459026`](https://github.com/marco-lepore/yage/commit/d4590265b9aa5297fb99d20b92bb5a2f19cac0c5), [`bfe6878`](https://github.com/marco-lepore/yage/commit/bfe687825124e8dce5f382b992021e08f6fc759f)]:
  - @yagejs/audio@0.10.0
  - @yagejs/core@0.10.0
