---
"@yagejs-addons/synth": minor
---

Add loops whose sound follows one 0–1 value.

- `defineLoop({ channel, gain, filters, voices, smoothing, fadeIn, fadeOut, tick })` checks a loop at the entry. Gain, filter settings, voice volume and voice speed each take a fixed number or a `[at 0, at 1]` pair; frequency and speed follow a log scale.
- `new SynthLoop(audio, definition, { value })` plays it on a private child channel with filter inserts and looping voices: noise beds, and `seamless` tones pitched by speed. `randomStart` draws a start offset from the audio manager's random service. `set(value, duration?)` ramps every setting; `stop(fade?)` fades out, then removes the channel, its inserts and everything played on it.
- `new SynthLoop` checks, before creating anything, that each `randomStart` is shorter than its sound and that every filter frequency is at most half the audio sample rate.
- The `tick` hook runs on every audio scheduler tick through `ErrorBoundary.wrapCallback`, and not while the loop's parent channel is paused. Pausing the parent channel also pauses the voices; stopping a loop while its channel is paused removes it at once, and a voice paused on its own stops at once when the loop stops. Filter ids may be any string, including `__proto__`.
- A loop whose voices all end some other way (`stopAll`), or whose parent channel is removed, removes what is left and counts as stopped; later `set` calls do nothing. `set` to the current value without a duration changes nothing.
- The `LoopSound` component owns one loop per entity: it starts on enable and stops on disable and destroy, keeping its value.
- `mapSynthLoop(definition, value)` returns the settings at a value, without audio. Every mapped setting stays between its two ends and is exact at 0 and 1.
- `defineLoop` rejects a speed that rounds to 0 at Web Audio precision, naming the field.
