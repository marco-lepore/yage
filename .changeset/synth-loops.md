---
"@yagejs-addons/synth": minor
---

Add loops whose sound follows one 0–1 value.

- `defineLoop({ channel, gain, filters, voices, smoothing, fadeIn, fadeOut, tick })` checks a loop at the entry. Gain, filter settings, voice volume and voice speed each take a fixed number or a `[at 0, at 1]` pair; frequency and speed follow a log scale.
- `new SynthLoop(audio, definition, { value })` plays it on a private child channel with filter inserts and looping voices: noise beds, and `seamless` tones pitched by speed. `randomStart` draws a start offset from the audio manager's random service. `set(value, duration?)` ramps every setting; `stop(fade?)` fades out, then removes the channel, its inserts and everything played on it.
- The `tick` hook runs on every audio scheduler tick through `ErrorBoundary.wrapCallback`, and not while the loop's parent channel is paused. Pausing the parent channel also pauses the voices and holds the fade-out.
- The `LoopSound` component owns one loop per entity: it starts on enable and stops on disable and destroy, keeping its value.
- `mapSynthLoop(definition, value)` returns the settings at a value, without audio.
