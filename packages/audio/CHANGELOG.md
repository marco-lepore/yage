# @yagejs/audio

## 0.13.0

### Minor Changes

- [#525](https://github.com/marco-lepore/yage/pull/525) [`53fb802`](https://github.com/marco-lepore/yage/commit/53fb802a2183950c5765c97a1c11b0c8442318de) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add an authored gain beside the player's volume.
  - `ChannelConfig.gain` and `AudioConfig.master.gain` take a linear gain from 0 to 16 (+24 dB), default 1, multiplied with the 0–1 `volume` and `masterVolume`. A channel without a gain builds the same nodes as before.
  - `setChannelGain(name, gain, automation?)` ramps it on the audio clock with the same timing and pause rules as `setChannelVolume`; `getChannelGain(name)` reads it, and `getDiagnostics().channels[i].gain` reports it.
  - `dbToGain` and `gainToDb` convert between decibels and linear gain.
  - `AudioManager.outputLatency` reports the seconds between the audio clock and the speakers (0 offline).

- [#540](https://github.com/marco-lepore/yage/pull/540) [`345fa2a`](https://github.com/marco-lepore/yage/commit/345fa2aeb68b990bd6af26ef3a99353f29f13f46) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `AudioManager.channelTime`, `SoundHandle.started`, `AudioManager.random` and the `@yagejs/audio/testing` entry.
  - `channelTime(name)` is the audio clock with the channel's paused time removed: every second it was paused by its own pause or a parent's, including a pause in progress. Spacing stored in it follows pauses, even after the sounds that set it have ended. It never goes backwards for a name: a removed and recreated channel, or an unknown one, reads `currentTime`. Reading does not create the channel.
  - `SoundHandle.started` is true once a sound has played past its booked start, before its booked stop, its end and now; paused time does not count. It keeps its value after the sound ends, so a sound stopped or released before its start stays `false`, even when its end is reported late.
  - `random` returns the random service `playRandom` picks with, so addons that vary playback draw from the same seeded service in an offline render.
  - `@yagejs/audio/testing` exports `FakeAudioContext`, `fakeBuffer` and fake nodes, for running a real `AudioManager` in Node tests.

- [#549](https://github.com/marco-lepore/yage/pull/549) [`679ce82`](https://github.com/marco-lepore/yage/commit/679ce820cf75a079320eb448fc79158ae8942e53) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `AudioManager.channelVoiceCount(name)`: how many sounds of a channel and its child channels are playing, paused or booked. Reading an unknown channel returns 0 and does not create it.

- [#529](https://github.com/marco-lepore/yage/pull/529) [`7e6b07a`](https://github.com/marco-lepore/yage/commit/7e6b07a62e536216949d8afb97adff967176c35b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add ducking: lower channels while another channel's sounds play.
  - `AudioConfig.ducks` takes rules with a `source` channel (its child channels included), one or more `target` channels, `amountDb`, `attack`, `release`, and optional `hold`, `lead` and `window`.
  - The duck is computed from each sound's booked start and expected end, so it lines up with booked sounds and renders offline. Stopping, releasing, changing speed and pausing a source sound or channel recompute it; pausing counts as the sound ending. Pausing a target leaves its duck on the audio clock.
  - `duck(target, { amountDb, at?, attack?, hold, release? })` ducks a channel for a fixed time, and `holdDuck(ruleId)` holds a rule down until the returned function is called.
  - `getDiagnostics().channels[i].ducks` reports each duck's current gain. Invalid rules, including one whose target plays through its source or whose source plays through a target, throw an authored error when the engine starts, before any node is created.

- [#526](https://github.com/marco-lepore/yage/pull/526) [`7067630`](https://github.com/marco-lepore/yage/commit/70676306090fbad5f5db4956d33532b84a4038a3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add insert chains of filters and compressors to channels and the master output.
  - `ChannelConfig.inserts` and `AudioConfig.master.inserts` take `filter` inserts (lowpass, highpass, bandpass, peaking, lowshelf, highshelf, notch) and `compressor` inserts, in signal order before the volume. A channel without inserts builds the same nodes as before.
  - A compressor cancels the browser's automatic makeup gain, so sound below the threshold passes at unity; `makeupDb` adds explicit makeup. A limiter is a compressor with a high ratio, no knee and a fast attack.
  - `setInsert(channel, id, values, automation?)` and `setMasterInsert(id, values, automation?)` ramp filter settings on the audio clock and step compressor settings. A paused channel holds the change until it resumes.
  - Every insert setting is validated when the channel is created or changed, with an authored error before anything changes.
  - `getDiagnostics()` lists each channel's inserts and a new `master` entry (volume, gain, inserts), with a compressor's current gain reduction.
  - `renderAudio` renders configured inserts like live audio.

- [#527](https://github.com/marco-lepore/yage/pull/527) [`1dc1c3a`](https://github.com/marco-lepore/yage/commit/1dc1c3ab5df919f6d484fd361b398e2685561d0c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add channel sends and a convolution reverb insert.
  - `ChannelConfig.sends` and `setChannelSend(name, target, level, automation?)` copy a channel's output, after its volume, gain and mute, into another channel at a linear level from 0 to 4. `getChannelSend` reads a level and `getDiagnostics().channels[i].sends` lists them. Configured sends may name channels configured later.
  - A send to an unknown channel, a level out of range, or a send that would feed a channel back into itself through parents and sends throws before anything changes. Removing a channel removes its sends and every send into it.
  - The `convolver` insert renders a registered impulse response. `setInsert(channel, id, { impulse }, { duration })` crossfades from the current reverb to the new one, so changing rooms does not click; the old reverb keeps sounding until its fade ends. An impulse that is not registered, whose sample rate differs from the context's, or that does not have 1, 2 or 4 channels throws before anything changes.

- [#530](https://github.com/marco-lepore/yage/pull/530) [`693fe3b`](https://github.com/marco-lepore/yage/commit/693fe3b380a303a83ac4129baccf5d84b4dc3300) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add seeded picks and checkpoints to `renderAudio`.
  - `OfflineAudioOptions.random` sets the random service `playRandom` uses in the render, so a seeded service renders the same picks every time.
  - `checkpoints` and `onCheckpoint(audio, time)` pause the render at the listed audio times and call back, so `stop()`, `release()` and other calls that act now take effect there. A render pauses only on 128-sample block boundaries, so each checkpoint runs at the first boundary at or after its time, which `currentTime` reports. Checkpoints out of order, on the same boundary, or past the end of the render throw before rendering; a throw in `onCheckpoint` rejects the render.

- [#544](https://github.com/marco-lepore/yage/pull/544) [`f1402c7`](https://github.com/marco-lepore/yage/commit/f1402c790a6a22d4c8a959e5dcbf602d42ec0d0f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `AudioManager.getSoundDuration(ref)`: the length in seconds of a registered sound, or `undefined` when nothing is registered under the alias.

- [#562](https://github.com/marco-lepore/yage/pull/562) [`95aa26e`](https://github.com/marco-lepore/yage/commit/95aa26ebc6d5301a19007623ddbc6318e737ec20) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a gain to a single sound.
  - `AudioPlayOptions.gain` takes a linear gain from 0 to 16 (+24 dB), default 1, multiplied with the sound's 0–1 `volume`. It raises one quiet recording without a channel of its own. `play`, `playOnce`, `requestOnce`, `playRandom` and `crossfade` take it; a value outside the range or not finite throws before a sound is created.
  - The gain is fixed for the sound's life. `SoundHandle.gain` reads it, and `setVolume`, `fadeTo` and `release` move only the volume. A sound at gain 1 builds the same nodes as before.
  - `playOnce` and `requestOnce` check their options on every call, as `play` does, and throw before adding an owner. A call that joined a sound already playing skipped the checks, so an out-of-range option passed silently. A valid call that joins keeps the playing sound's gain, volume and other options.
  - `MAX_GAIN` (16) is exported: the largest gain of a sound, a channel or the master output.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Follow one host state for application activity, visibility and focus.
  - `Breaking:` the `autoMuteOnBlur` config option and `AudioManager.autoMuteOnBlur` are `autoPause`.
  - `autoPause` holds all audio while `Host.active` is `false`: the app is in the background, the page is hidden, or the window is unfocused. Playback continues from where it stopped, and channel and handle volume, mute and pause are left as the player set them.
  - `isUnlocked()` documents what it returns: `false` before the first gesture, while audio is held for an inactive host, and until the context has resumed after the return.
  - `onUnlock` runs a pending callback when the `AudioContext` next starts running, so a callback registered while audio is held runs when the hold ends.

- [#418](https://github.com/marco-lepore/yage/pull/418) [`4f91952`](https://github.com/marco-lepore/yage/commit/4f9195241f58ac412c0c35b2ba5a55bab03de2de) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Schedule sounds and music on the audio clock, and render audio offline through the same graph.
  - **Breaking:** playback uses native Web Audio, without `@pixi/sound`. A loaded sound asset holds an `AudioBuffer`, and constructing an `AudioManager` directly takes a `BaseAudioContext`.
  - **Breaking:** fades run on the audio clock. `ProcessSystem.timeScale` does not scale them, and scene pause and scene time scale leave them running as before. `fadeTo` returns `void`: cancel a fade with a new volume write or `stop()`. A volume write that replaces a `stopOnComplete` fade also cancels its stop. Replace the `easing` option of `fadeTo` with `curve: "linear" | "exponential"`. `crossfade` takes no `easing` option and fades linearly. Pausing a handle or its channel holds its position and its remaining fade.
  - Add start times (`at`), sample offsets, scheduled stops (`stopAt`), stereo `pan`, loop regions, and `setVolume`, `setSpeed`, `setPan` and `setChannelVolume` automation with linear or exponential ramps. `SoundHandle.release({ at, duration })` fades a sound out and stops it.
  - Add child channels (`createChannel(name, { parent })`, `removeChannel`), `onChannelPause`, `addScheduler` and `AudioTimeline` for sequencers that book sounds ahead of playback.
  - `AudioPlugin` resumes the context on the first gesture, holds it while `Host` reports the game inactive (with `autoPause` on), and runs the scheduler timer. `getDiagnostics()` and the Inspector `audio` extension report context state, voices, late starts, channels and callback failures.
  - `renderAudio` renders a booked plan through the same voices and channels in an `OfflineAudioContext`. `measureAudio` reports sample peak, RMS, clipped samples and non-finite samples.
  - `sound(path, metadata)` and `registerSound(alias, buffer, metadata)` take a `SoundMetadata`: the sustain loop that `loop: true` plays and `rootNote`, the MIDI pitch of the recording. `AudioManager.getSoundMetadata(ref)` reads it back.
  - Engines in one page share a decoded sound file. Each engine's load holds it, and the file is released when the last engine that loaded it unloads it or is destroyed. Another engine loading the same file with different metadata throws an error that names the file.

### Patch Changes

- [#561](https://github.com/marco-lepore/yage/pull/561) [`0485e06`](https://github.com/marco-lepore/yage/commit/0485e063565e5843ae331580481c06e1c651ff6f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `SoundHandle.scheduled` follows pauses, like `SoundHandle.started`.
  - A sound booked for a later start and paused before it (by its channel or by `handle.paused`) stays `scheduled` for as long as the pause lasts, and until it reaches its moved start after the resume. It used to read `false` as soon as the audio clock passed the original start, while the sound had not played.
  - `scheduled` and `started` are never both true. At the start instant itself both are false, as before. A sound played without `at`, or with an `at` in the past, is never `scheduled`.
  - A sound whose booked stop (`stop(at)`, `release`, a `stopOnComplete` fade) comes at or before its start never plays, so it reads `scheduled: false` from the moment the stop is booked.
  - `getDiagnostics().scheduledVoices` counts by the same rule, so it now includes sounds paused before their start.

- Updated dependencies [[`3f8cfec`](https://github.com/marco-lepore/yage/commit/3f8cfeceb883f41fc3a19afc4865d2af16d23229), [`a87e2c9`](https://github.com/marco-lepore/yage/commit/a87e2c9fff481bccb473eb49efdc291d222e6e97), [`8d6aaf4`](https://github.com/marco-lepore/yage/commit/8d6aaf48d1729efb4a196aaa65063f9686c128f0), [`f1fd135`](https://github.com/marco-lepore/yage/commit/f1fd135688ad66a23b7ed49caebc8574c8fc877f), [`a3f9820`](https://github.com/marco-lepore/yage/commit/a3f98209aa06572323ff7f4f6b3e94b418d2dc0a), [`04603a7`](https://github.com/marco-lepore/yage/commit/04603a7a620a14876336c6054471f6dbd2d8a117), [`4e9028d`](https://github.com/marco-lepore/yage/commit/4e9028d589e43a157600b157a7605493fd63972b), [`3ad2ead`](https://github.com/marco-lepore/yage/commit/3ad2eadc2426245c50422328e1ec02472d827dbd), [`462d172`](https://github.com/marco-lepore/yage/commit/462d172b1b52b0ca9d50cd07607dd020be3f3079), [`3bd9fec`](https://github.com/marco-lepore/yage/commit/3bd9fec2ea419bc21a423c3802451e0ca80d2599), [`5317ff3`](https://github.com/marco-lepore/yage/commit/5317ff39cc3046753bc8284cac461cb58b25568d), [`8b3b135`](https://github.com/marco-lepore/yage/commit/8b3b1358e8592d82447927fecf9b842520f90007), [`77859c8`](https://github.com/marco-lepore/yage/commit/77859c8b19ce7bb86d74e318912fa48da7cfa75e), [`d9f1119`](https://github.com/marco-lepore/yage/commit/d9f1119186459f25786af0e78509f9fb4b21bdc3), [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`da918bb`](https://github.com/marco-lepore/yage/commit/da918bbb3042779088e082875dfb93ba45380a6a), [`73d6c1c`](https://github.com/marco-lepore/yage/commit/73d6c1c0104a8feec4dc4609ba444e8e3dd0863a), [`54dda37`](https://github.com/marco-lepore/yage/commit/54dda3729915eceed989fa031a19a55190aa5afb), [`1a0500d`](https://github.com/marco-lepore/yage/commit/1a0500d0b9e7d48d0e0d1c494e17d733b08c4bc8), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`05bdeb6`](https://github.com/marco-lepore/yage/commit/05bdeb644ef30f539a6bb89086bacdb8f22223da), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`45e268e`](https://github.com/marco-lepore/yage/commit/45e268e7bd934980173f18ea1de02a08f01684de), [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282), [`c6b3fe2`](https://github.com/marco-lepore/yage/commit/c6b3fe22637c5ecaa659818977f54bc6d29f3d74), [`351cb63`](https://github.com/marco-lepore/yage/commit/351cb63eb280860fc903237c33d9b1d37d4b9751), [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf), [`400d631`](https://github.com/marco-lepore/yage/commit/400d631250a7139da20b6e8235d83cce01f03355), [`baf2d43`](https://github.com/marco-lepore/yage/commit/baf2d4317e36f284787de78422ecf20b9bdb3d75), [`0d13328`](https://github.com/marco-lepore/yage/commit/0d13328ede51c248a2826c703e1363c9e3c0c98b), [`d20459f`](https://github.com/marco-lepore/yage/commit/d20459f155720c165d1a58fbea95245d3ae34a56), [`1bdcdc6`](https://github.com/marco-lepore/yage/commit/1bdcdc629ca5d6219baa95c4cc75e217f377fa07), [`1d233ff`](https://github.com/marco-lepore/yage/commit/1d233ff1530c9bab8ae32d4ad5423318835397b0), [`285deae`](https://github.com/marco-lepore/yage/commit/285deaef0802d99db4344212becb5159cf953330), [`6b50108`](https://github.com/marco-lepore/yage/commit/6b50108c3fac00459f14d60c4f4079708fb905e3), [`b4b7da5`](https://github.com/marco-lepore/yage/commit/b4b7da5aacb69e700f56efd7383fc6a2ed9caf41), [`66f812e`](https://github.com/marco-lepore/yage/commit/66f812e4ec6b3a25a6ec08b4d6ac027d94d9c98b)]:
  - @yagejs/core@0.13.0

## 0.12.0

### Minor Changes

- [#378](https://github.com/marco-lepore/yage/pull/378) [`e34a1bb`](https://github.com/marco-lepore/yage/commit/e34a1bbcd6b07aeb517145eb170135179ee28020) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add mixer-aware fades and crossfades.
  - Treat `SoundHandle.volume` as the per-sound volume before the channel multiplier, so channel changes preserve handle adjustments and active fades.
  - Add `SoundHandle.fadeTo()` with duration, easing and optional stop-on-completion behavior.
  - Add `AudioManager.crossfade()` to fade between two sounds and return the incoming handle.

- [#402](https://github.com/marco-lepore/yage/pull/402) [`15a7758`](https://github.com/marco-lepore/yage/commit/15a7758a96257cb49aae0110ee75c06ae396c71b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Control sound lifetimes and stopping fades.
  - Add `SoundRequestHandle.release({ fadeOut })` for fading the final owner's shared recording to silence. Other requests and `playOnce` owners keep their recording playing.
  - Keep the final request active through its fade. New requests during that fade start a fresh recording, and released requests receive no completion callback.
  - Complete paused sounds when stopped, including release fades, so shared requests finish and the audio backend releases its playback instance.

- [#404](https://github.com/marco-lepore/yage/pull/404) [`04d3c6b`](https://github.com/marco-lepore/yage/commit/04d3c6b5ce20857ecebcbc8f6d3236d83bd9578b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add master volume and channel listing to AudioManager.
  - Configure `masterVolume` in `AudioConfig` or change it at runtime without overwriting channel balance, sound volume, or fades. Master volume applies to playing and future sounds owned by the manager.
  - List configured and subsequently created channels with `getChannelNames()`, which returns a read-only snapshot in creation order.
  - Return the default volume of 1 from `getChannelVolume` for unknown channels without creating them.

### Patch Changes

- [#374](https://github.com/marco-lepore/yage/pull/374) [`ba12b2f`](https://github.com/marco-lepore/yage/commit/ba12b2f0f851c2472abed23878b9598e57024d5f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Ask whether a sound is registered with `audio.hasSound(ref)`.

  It takes an alias or a `sound()` handle and returns a boolean. The check is the one `play`, `playOnce`, `requestOnce` and `playRandom` make before they throw, so a game that builds an alias at runtime — one variant per surface, per weapon, per language — can choose a fallback rather than risk the throw.

  The predicate answers registration alone. Whether audio can be heard is a separate question: `isUnlocked()` reports the browser's autoplay gate, and `muteChannel` / `muteAll` own mute.

- Updated dependencies [[`a1d07ae`](https://github.com/marco-lepore/yage/commit/a1d07ae42d858cf8e94f4bb8414096bdd4a09c16), [`0c90d77`](https://github.com/marco-lepore/yage/commit/0c90d774bdbda47f5a95c92ab7aef11d7a19e7b9), [`6888d06`](https://github.com/marco-lepore/yage/commit/6888d06c6fdf2361f41c5521ebdda83dc833b6c4), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`8e2ea03`](https://github.com/marco-lepore/yage/commit/8e2ea031ab3dd93c2ae09177eb833e8ccd9a2681), [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`847ce80`](https://github.com/marco-lepore/yage/commit/847ce80baad0ed2a18569db9f28f185c61ab7c35), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`5efe5f6`](https://github.com/marco-lepore/yage/commit/5efe5f6de138b71048e6f4752ed74647a9fc3e76), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`7ac9d9d`](https://github.com/marco-lepore/yage/commit/7ac9d9d0fd806e5ebd552b92ef9df7eb9b897210), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b)]:
  - @yagejs/core@0.12.0

## 0.11.0

### Minor Changes

- [#304](https://github.com/marco-lepore/yage/pull/304) [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Remove automatic `SoundComponent` snapshot support and its serialized data
  type. Reconstruct playback from game-owned save state and registered asset
  aliases.

  Add `SoundComponent.alias` / `.channel` / `.loop` / `.volume` for reading the
  component's playback config back — also what the Inspector now reports for it.

- [#321](https://github.com/marco-lepore/yage/pull/321) [`d557809`](https://github.com/marco-lepore/yage/commit/d557809b68735d1acb639dd9c56e00dec16920d0) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Let independent callers share and release one-shot audio safely.
  - Add `AudioManager.requestOnce()` and `SoundRequestHandle` for one releasable
    request on playback shared by alias and channel.
  - Keep `playOnce()` idempotent while request callbacks and force-stop cleanup
    follow the shared playback lifetime.

### Patch Changes

- [#319](https://github.com/marco-lepore/yage/pull/319) [`19c794e`](https://github.com/marco-lepore/yage/commit/19c794e7afa941539efcb4d23d8a9ec49a5233b6) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Playback names an unknown alias, attributes a throwing `onEnd`, and accepts `sound()` handles.
  - `play`, `playOnce` and `playRandom` check the alias before playing and throw
    `AudioManager.play: no sound registered as "<alias>"`. The common failure —
    a typo, or playing before the asset preloaded — used to surface as
    `TypeError: Cannot read properties of undefined (reading 'play')`, with the
    alias nowhere in the message.
  - A throwing `onEnd` callback is recorded on
    `Inspector.getErrors().callbackErrors` as `"Audio onEnd callback"` and
    rethrown, instead of escaping unattributed into `@pixi/sound`'s emitter.
  - The three playback methods take the handle `sound()` returns as well as the
    alias string it registers: `audio.play(CoinSfx)` alongside
    `audio.play(CoinSfx.path)`. The `SoundRef` type is exported.

- [#338](https://github.com/marco-lepore/yage/pull/338) [`b73bc32`](https://github.com/marco-lepore/yage/commit/b73bc32e433f234871bec29ba4a9916194019200) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Import `@yagejs/audio` outside a browser. `AudioPlugin` loads `@pixi/sound` when it installs, so nothing in the package reaches `document` while it is being imported — a level check or a test run in Node can import a module that uses `sound()` or `SoundComponent`.

  `registerSound` and `unregisterSound` keep their signatures. A registration made before the plugin installs is applied when it does, so a call at module scope still works.

- Updated dependencies [[`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`c105024`](https://github.com/marco-lepore/yage/commit/c105024b5402c11dc36da52b08f6ab39354da8a5), [`c8ad215`](https://github.com/marco-lepore/yage/commit/c8ad215530681caeb63484cc07b118cd977a5ba5), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`7275620`](https://github.com/marco-lepore/yage/commit/7275620756183b22de3df1009e1e07615db9b40e), [`4bab66f`](https://github.com/marco-lepore/yage/commit/4bab66f0e34a387155bbc7168b048dcac167525f), [`cfde97d`](https://github.com/marco-lepore/yage/commit/cfde97de2c94416cb5bbab26a12f9c290e6b66cf), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aed53f7`](https://github.com/marco-lepore/yage/commit/aed53f7f5679f824846dee3c55c0342f7f07cf98), [`ba57361`](https://github.com/marco-lepore/yage/commit/ba5736175e8b3e06157e680b4b66d10eb8d06823), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aaf1279`](https://github.com/marco-lepore/yage/commit/aaf1279455bc655681cf15c8edc64b1407b2a823), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8f11936`](https://github.com/marco-lepore/yage/commit/8f119362281bf31ab59b8b907816886922aaf18f), [`b087462`](https://github.com/marco-lepore/yage/commit/b087462ab2ae27bebb7ce274402c9e278f6d472a), [`8bb9e0b`](https://github.com/marco-lepore/yage/commit/8bb9e0b905017ac724f70fc8fe55014605563e88), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`ff52a8a`](https://github.com/marco-lepore/yage/commit/ff52a8a4816b18f7de5309ab08606183db67e071)]:
  - @yagejs/core@0.11.0

## 0.10.4

### Patch Changes

- Updated dependencies [[`7a0d56e`](https://github.com/marco-lepore/yage/commit/7a0d56e3540e246673353b7b6facfeebedb2a51f), [`753050b`](https://github.com/marco-lepore/yage/commit/753050b08270af8a73f694e27ca886613c1b57fa)]:
  - @yagejs/core@0.10.4

## 0.10.3

### Patch Changes

- Updated dependencies [[`3cb9d19`](https://github.com/marco-lepore/yage/commit/3cb9d190e4720816c7ba83a1e6fafd4b05d2684e), [`d337ce3`](https://github.com/marco-lepore/yage/commit/d337ce3a0a8eddce46117d7ff17eabbb6f2d03b3), [`f106e5d`](https://github.com/marco-lepore/yage/commit/f106e5d3bcc0f8a6a8aa449fee9a0f9c187b4d35), [`6eaad69`](https://github.com/marco-lepore/yage/commit/6eaad6992b0923ec194e3d5e5c3f1eb812afbee8), [`83c9993`](https://github.com/marco-lepore/yage/commit/83c999385c645f158dc3ef7a8cdd995fd9f2b37c), [`31d6435`](https://github.com/marco-lepore/yage/commit/31d6435fd4260363988603fdc2e292478247e314)]:
  - @yagejs/core@0.10.3

## 0.10.2

### Patch Changes

- Updated dependencies [[`ef27ea3`](https://github.com/marco-lepore/yage/commit/ef27ea3d1ff31faea4fa77fd6538bd8cadabe606), [`7f0b764`](https://github.com/marco-lepore/yage/commit/7f0b76494d72bd94866436ee46a5669c08d60372)]:
  - @yagejs/core@0.10.2

## 0.10.1

### Patch Changes

- Updated dependencies [[`d3a730b`](https://github.com/marco-lepore/yage/commit/d3a730b1dfae45338a53ddcc1267ae3e4102a34a), [`ccc0d71`](https://github.com/marco-lepore/yage/commit/ccc0d71c7f1ae4197b56a5469f61ae4145045391), [`50cc882`](https://github.com/marco-lepore/yage/commit/50cc8825c4365165a5ebfafbb6353c26660daa23)]:
  - @yagejs/core@0.10.1

## 0.10.0

### Minor Changes

- [#214](https://github.com/marco-lepore/yage/pull/214) [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Entities can now be turned off and reused instead of destroyed and respawned: `entity.setActive(false)` puts an entity and its whole subtree to sleep, and components get `onEnable` / `onDisable` to release and reacquire live resources.
  - `SoundComponent` stops playback when the entity goes dormant. It does not restart on its own — call `play()` again if the sound should resume.
  - `SoundComponent`'s `playOnAdd` starts the sound once the entity is active. Adding the component to a dormant entity leaves it silent until the entity is activated; later deactivate/reactivate cycles do not replay it.

- [#223](https://github.com/marco-lepore/yage/pull/223) [`bfe6878`](https://github.com/marco-lepore/yage/commit/bfe687825124e8dce5f382b992021e08f6fc759f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `registerSound(alias, buffer)` and `unregisterSound(alias)` register a runtime-generated `AudioBuffer` under an alias, so it plays through the existing `AudioManager` channels, mute, and blur auto-pause exactly like a preloaded sound. This is the audio counterpart to `@yagejs/renderer`'s `registerTexture`, and lets code that synthesizes audio at runtime (procedural sound effects, generated jingles) register its output without going through a file asset.

### Patch Changes

- [#212](https://github.com/marco-lepore/yage/pull/212) [`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da) Thanks [@marco-lepore](https://github.com/marco-lepore)! - An `AudioManager.onUnlock` callback that throws is now reported instead of being discarded silently.

  The callback is one-shot, so there's nothing to unsubscribe. It's logged with a full stack trace naming it and rethrown — see the `@yagejs/core` changeset — and recorded, readable via `engine.inspector.getErrors().callbackErrors`.

- Updated dependencies [[`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`f1048ab`](https://github.com/marco-lepore/yage/commit/f1048ab756feee84e593609521c3a58fcfc1c1a7), [`4a5b3b6`](https://github.com/marco-lepore/yage/commit/4a5b3b639ddcbb285b6a4733b89d27bcee14c50c), [`d459026`](https://github.com/marco-lepore/yage/commit/d4590265b9aa5297fb99d20b92bb5a2f19cac0c5)]:
  - @yagejs/core@0.10.0

## 0.9.0

### Patch Changes

- [#192](https://github.com/marco-lepore/yage/pull/192) [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Snapshot restore order is now driven by a `restorePriority` static on each component class.
  - `SoundComponent` declares priority 50, keeping it inside the engine band so it restores before undeclared game components.

- Updated dependencies [[`0574e44`](https://github.com/marco-lepore/yage/commit/0574e44d68df2568c57d0275aff139bddebb06da), [`3f7a367`](https://github.com/marco-lepore/yage/commit/3f7a367edc5af8d0d78e6e95bcc709bd8b77d783), [`a5d7d53`](https://github.com/marco-lepore/yage/commit/a5d7d5370fb8db567f4ceb39934574ab5c37a174), [`22f8534`](https://github.com/marco-lepore/yage/commit/22f8534e8dbc9ef054c23a570ab851f8710db68f), [`da97f10`](https://github.com/marco-lepore/yage/commit/da97f10ba7cb7627f48efccf3bfe1836bfac3dbc), [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45), [`10d3ac5`](https://github.com/marco-lepore/yage/commit/10d3ac5ec3f3dca593f35728b175df3bfd073bb6), [`8a933db`](https://github.com/marco-lepore/yage/commit/8a933db95eedb908ad98e95631d5022fe1e0ef28), [`9b637bc`](https://github.com/marco-lepore/yage/commit/9b637bcd832476a6c47eb4dacb8cf33e9c5139b0), [`9b02d02`](https://github.com/marco-lepore/yage/commit/9b02d024fe54ea30efef01a109387b839266b791), [`8156b6d`](https://github.com/marco-lepore/yage/commit/8156b6dcc8429b738c3efeb949fafd1cce245330), [`8d061c5`](https://github.com/marco-lepore/yage/commit/8d061c54eb0bbf3aed75b2b943fef1affdce7667)]:
  - @yagejs/core@0.9.0

## 0.8.0

### Minor Changes

- [#122](https://github.com/marco-lepore/yage/pull/122) [`664748f`](https://github.com/marco-lepore/yage/commit/664748fdf3c6a9527981746d0c5bd2528db4402d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add an `onEnd` callback to `AudioPlayOptions`. `audio.play(alias, { onEnd })` fires it once when the sound finishes on its own (its `end` event) — not on `stop()`, and never for a `loop`ing sound. The "tell me when this clip is done" seam, e.g. gating dialogue auto-advance on a voice clip without polling `SoundHandle.playing`.

### Patch Changes

- Updated dependencies [[`62da81f`](https://github.com/marco-lepore/yage/commit/62da81f67076fccaff3a8af6c805dd919c6a687f), [`8e2ab0b`](https://github.com/marco-lepore/yage/commit/8e2ab0b301748c2ac5f3d90224d3a2cc92393865), [`face78b`](https://github.com/marco-lepore/yage/commit/face78ba63f9ef6eb52d8a677fc1d8b1457212e6), [`555a868`](https://github.com/marco-lepore/yage/commit/555a86888ec3aedca42587fab7eb3ec5f0c6eeb8), [`4627c80`](https://github.com/marco-lepore/yage/commit/4627c80e409226ff58c2214c2e1bb76e9e1d769f), [`3991288`](https://github.com/marco-lepore/yage/commit/39912883cf191cd065ef0b5779f1b65b53bcbea8), [`23e357f`](https://github.com/marco-lepore/yage/commit/23e357f605957cc24e58ec2e504a82d4ebdcc9a0)]:
  - @yagejs/core@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [[`069d41e`](https://github.com/marco-lepore/yage/commit/069d41e711aeb6218c1438f52a2b098ff8946526), [`90e4d30`](https://github.com/marco-lepore/yage/commit/90e4d3064d9c2804549d62844067cf487d592f0a), [`57a6441`](https://github.com/marco-lepore/yage/commit/57a6441f9ef8b5f7140959d6393930c2326d70e0), [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`7ca5050`](https://github.com/marco-lepore/yage/commit/7ca5050d91479121039af5e4898fc0c220e8d7c3)]:
  - @yagejs/core@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [[`1126143`](https://github.com/marco-lepore/yage/commit/11261436719fed28472cec3143281632f082add5), [`fe4aabc`](https://github.com/marco-lepore/yage/commit/fe4aabcf25525d078e584ab96e69dd907d96bc7c)]:
  - @yagejs/core@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [[`cf617fe`](https://github.com/marco-lepore/yage/commit/cf617fe0f28db6ea1a5af7992b76dc19eec8cd0c), [`bc3790d`](https://github.com/marco-lepore/yage/commit/bc3790dc4c31c42c4821cd275a9376a0830bb0db), [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b), [`114d246`](https://github.com/marco-lepore/yage/commit/114d246820a88e68841a4f9cec2167c188269970)]:
  - @yagejs/core@0.5.0

## 0.4.0

### Minor Changes

- [#45](https://github.com/marco-lepore/yage/pull/45) [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Inspector deterministic test mode and per-package serialization plumbing for `Inspector.snapshot()`.
  - `AudioManager` accepts a `RandomService` so `playRandom(...)` is reproducible under inspector-driven seeds; `AudioPlugin` wires `globalRandom` by default.

### Patch Changes

- Updated dependencies [[`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805)]:
  - @yagejs/core@0.4.0

## 0.3.0

### Minor Changes

- [#35](https://github.com/marco-lepore/yage/pull/35) [`69f8449`](https://github.com/marco-lepore/yage/commit/69f844942d1596228a6ed50a37ec8e6f1d821353) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Audio unlock polish: expose browser-capability state and mute-on-blur behavior.
  - Add `AudioManager.isUnlocked()` / `onUnlock(cb)` / `offUnlock(cb)` for detecting when the `AudioContext` becomes running. `onUnlock` fires synchronously when already unlocked; otherwise once on the first user gesture that resumes the context. Returns a disposer.
  - Add `AudioManager.autoMuteOnBlur` (default `true`) — master-mutes via `IMediaContext.muted` when the tab hides and restores the prior state on return. Per-channel mutes and volumes are untouched. Runtime-mutable on `AudioManager` and on `AudioConfig` at plugin construction. Toggling to `false` while hidden unmutes immediately.
  - `AudioPlugin` installs the `visibilitychange` + gesture listeners and tears them down on `onDestroy`. Guarded for non-browser environments.
  - Pausing scenes on tab blur has moved to `SceneManager.autoPauseOnBlur` (see `@yagejs/core`) — audio no longer depends on the scene stack.

### Patch Changes

- [#38](https://github.com/marco-lepore/yage/pull/38) [`786d3c7`](https://github.com/marco-lepore/yage/commit/786d3c71b95fc17d3262a44100a77893b487c835) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix `autoMuteOnBlur` so it actually controls pause-on-blur behavior.

  The flag was a no-op in practice: `@pixi/sound`'s `WebAudioContext.autoPause` (default `true`) was suspending the entire `AudioContext` on `window.blur` independently, and our own `IMediaContext.muted` toggle never broadcast a `refresh()` to live sound instances. Result: audio paused regardless of the flag, and turning the flag off didn't keep audio playing.

  `AudioManager` now delegates pause-on-blur to pixi-sound's built-in `autoPause`, propagating the initial value at construction and writing through on the setter. When the flag is toggled while the window is currently unfocused, `paused` is reconciled immediately so the change takes effect now rather than waiting for the next blur event. The custom `visibilitychange` listener and snapshot/restore machinery are gone.

- Updated dependencies [[`69f8449`](https://github.com/marco-lepore/yage/commit/69f844942d1596228a6ed50a37ec8e6f1d821353), [`60d2067`](https://github.com/marco-lepore/yage/commit/60d20671e31230f5fcef127203efb127bdfedf92), [`b3ed554`](https://github.com/marco-lepore/yage/commit/b3ed554e7cc60c1583a5379311fbf9e47ec373cb)]:
  - @yagejs/core@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [[`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df), [`fc717ba`](https://github.com/marco-lepore/yage/commit/fc717bac2bc530a2c396da604d614f762d272232), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c)]:
  - @yagejs/core@0.2.0
