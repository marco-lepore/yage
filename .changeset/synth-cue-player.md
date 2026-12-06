---
"@yagejs-addons/synth": minor
---

Play sounds by cue with a policy per cue.

- `SynthPlugin` takes `cues` and registers a `SynthCuePlayer` under `SynthCuePlayerKey`. A cue can play any registered sound, synthesized or loaded from a file.
- Per cue: `variants` (never the same take twice in a row), `voices` (a play over the limit stops the oldest), `minInterval`, `stagger`, `pitchJitter`, `gainJitter`, `gain`, `channel`, a pitch `ladder` (`semitones`, `base`, `wrap`, `gains`) and `musical`.
- `play(id, { step, pitch, gain, pan, family })` returns the voice, or `undefined` when the interval or stagger drops the play. `keyShift` transposes musical cues; connect it to a music player's key in one line.
- Random draws come from the audio manager's random service, so a seeded offline render repeats them. The interval and stagger follow channel pauses.
- Cues and play options are checked at the entry and throw an error naming the cue and the field before any voice changes. A throwing `keyShift` or `sound` function is recorded through the `ErrorBoundary`.
