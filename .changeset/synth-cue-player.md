---
"@yagejs-addons/synth": minor
---

Play sounds by cue with a policy per cue.

- `SynthPlugin` takes `cues` and registers a `SynthCuePlayer` under `SynthCuePlayerKey`. A cue can play any registered sound, synthesized or loaded from a file.
- Per cue: `variants` (never the same take twice in a row), `voices` (a play over the limit stops the oldest), `minInterval`, `stagger`, `pitchJitter`, `gainJitter`, `gain`, `channel`, a pitch `ladder` (`semitones`, `base`, `wrap`, `gains`) and `musical`.
- `play(id, { step, pitch, gain, pan, family })` returns the voice, or `undefined` when the interval or stagger drops the play. `keyShift` transposes musical cues; connect it to a music player's key in one line.
- Random draws come from the audio manager's random service, so a seeded offline render repeats them.
- The interval and stagger count on the cue channel's `channelTime`, so they hold still while the channel is paused, also after the spacing voice has ended. A play over the voice limit fades the oldest voice out from the new voice's start, so a staggered burst sounds whole; a paused voice, or one booked no earlier than the new one, stops at once. A booked voice stopped before its start spaces nothing.
- `stop(id, fade?)` reaches every voice still alive, including stolen voices still fading and booked ones; a paused voice stops at once. `getVoices(id)` lists the voices that count toward the limit. A rejected or dropped play changes no cue state.
- A cue whose channel does not exist throws when the player is built, before the plugin registers any sound.
- A ladder's `semitones` and `gains` are checked at every index, so a hole in a sparse array throws naming it.
- Cues and play options are checked at the entry and throw an error naming the cue and the field before any voice changes. A throwing `keyShift` or `sound` function is recorded through the `ErrorBoundary`.
